import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bilgeMessages, exportMarkdown, FeedbackStore, mask, splitSegments, translate } from './bilge.ts'

const conn = { gatewayUrl: 'http://127.0.0.1:18317/v1/', gatewayKey: 'k' }

function fakeGateway(reply: (body: { model: string; messages: Array<{ role: string; content: string }> }) => Response) {
  const calls: Array<{ url: string; auth: string | null; body: { model: string; messages: Array<{ role: string; content: string }> } }> = []
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body))
    calls.push({ url: String(url), auth: new Headers(init?.headers).get('authorization'), body })
    return reply(body)
  }) as typeof fetch
  return { f, calls }
}
const ok = (content: string) => Response.json({ choices: [{ message: { role: 'assistant', content } }] })

test('istem model kartındaki kalıptır', () => {
  const m = bilgeMessages('tr', 'The library is closed today.')
  assert.deepEqual(m, [
    { role: 'system', content: 'You are a helpful assistant.' },
    { role: 'user', content: 'Translate the following segment into Turkish, without additional explanation.\n\nThe library is closed today.' },
  ])
  assert.match(bilgeMessages('en', 'x')[1]!.content, /into English,/)
})

test('paragraflar korunur, uzun paragraf cümleden bölünür', () => {
  assert.deepEqual(splitSegments('Bir.\n\n\nİki.'), [['Bir.'], ['İki.']])
  const long = Array.from({ length: 10 }, (_, i) => `Cümle ${i} biraz uzun bir cümle olsun.`).join(' ')
  const segs = splitSegments(long, 100)
  assert.equal(segs.length, 1)
  assert.ok(segs[0]!.length > 1)
  assert.ok(segs[0]!.every((s) => s.length <= 100))
  assert.equal(segs[0]!.join(' '), long)
  // Noktasız çok uzun metin de sınırı aşmaz.
  assert.ok(splitSegments('a '.repeat(300), 100)[0]!.every((s) => s.length <= 100))
})

test('çeviri her parçayı sırayla Gateway\'e gönderir, paragrafları birleştirir', async () => {
  const g = fakeGateway((b) => ok(`[${b.messages[1]!.content.split('\n\n')[1]}]`))
  const out = await translate(conn, 'ollama/bilge-translate:latest', 'One.\n\nTwo.', 'tr', { fetchImpl: g.f })
  assert.equal(out, '[One.]\n\n[Two.]')
  assert.equal(g.calls.length, 2)
  assert.equal(g.calls[0]!.url, 'http://127.0.0.1:18317/v1/chat/completions')
  assert.equal(g.calls[0]!.auth, 'Bearer k')
  assert.equal(g.calls[0]!.body.model, 'ollama/bilge-translate:latest')
})

test('Gateway hataları anlaşılır mesaja çevrilir', async () => {
  const busy = fakeGateway(() => Response.json({ error: { message: 'One request at a time' } }, { status: 429 }))
  await assert.rejects(translate(conn, 'm', 'x', 'en', { fetchImpl: busy.f }), (e: Error & { status: number }) => e.status === 429 && /meşgul/.test(e.message))
  const missing = fakeGateway(() => Response.json({ error: { message: 'Ollama modeli kullanılamıyor' } }, { status: 503 }))
  await assert.rejects(translate(conn, 'm', 'x', 'en', { fetchImpl: missing.f }), (e: Error & { status: number }) => e.status === 503 && /hazır değil/.test(e.message))
  const down = (async () => { throw new TypeError('fetch failed') }) as typeof fetch
  await assert.rejects(translate(conn, 'm', 'x', 'en', { fetchImpl: down }), (e: Error & { status: number }) => e.status === 502)
})

test('maskeleme kişisel veriyi gizler, sıradan sayıları bırakır', () => {
  const s = mask('Yaz: ali.veli@ornek.com, tel 0532 123 45 67, IBAN TR12 0006 1005 1978 6457 8413 26, TC 12345678901, site https://x.com/a, yıl 2026.')
  assert.ok(!s.includes('ali.veli'))
  assert.ok(!s.includes('532'))
  assert.ok(!s.includes('12345678901'))
  assert.ok(!s.includes('x.com'))
  assert.ok(!/TR12/.test(s))
  assert.match(s, /\[e-posta\].*\[telefon\].*\[IBAN\].*\[kimlik no\].*\[adres\].*2026/)
})

test('değerlendirmeler dosyada kalır, yeniden yüklenir; rapor maskeli ve yalnız hatalılar', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bilge-'))
  const file = join(dir, 'sub', 'fb.jsonl')
  const s = await FeedbackStore.load(file)
  await s.add({ model: 'ollama/bilge-translate:latest', target: 'tr', source: 'Mail me at a@b.co', output: 'Bana a@b.co adresinden yaz', rating: 'bad', correction: 'Bana a@b.co adresine yaz' })
  await s.add({ model: 'ollama/bilge-translate:latest', target: 'en', source: 'Merhaba', output: 'Hello', rating: 'good' })
  assert.equal((await stat(file)).mode & 0o777, 0o600)
  const again = await FeedbackStore.load(file)
  assert.equal(again.list().length, 2)
  assert.equal(again.list()[0]!.source, 'Merhaba')
  const md = exportMarkdown(again.list().reverse())
  assert.match(md, /Kayıt sayısı: 1/)
  assert.match(md, /EN → TR · hatalı/)
  assert.match(md, /Built with Bilge/)
  assert.ok(!md.includes('a@b.co'))
  assert.ok(!md.includes('Merhaba'))
  assert.match(exportMarkdown(again.list(), false), /Kayıt sayısı: 2/)
  assert.ok((await readFile(file, 'utf8')).trim().split('\n').length === 2)
})
