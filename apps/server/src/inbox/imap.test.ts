import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fakeImap } from './fake-imap.ts'
import { byUid, LoginRejected, position, saveSent, settled, since } from './imap.ts'

const raw = (n: number) => `From: Ada Uydurma <ada@ornek.test>\r\nTo: set@ornek.test\r\nSubject: Deneme ${n}\r\nMessage-ID: <${n}@ornek.test>\r\n\r\nMetin ${n}\r\n`

test('kutu salt okunur açılır: okuma sırasında hiçbir değiştiren komut gitmez', async () => {
  const s = await fakeImap()
  const l = { host: '127.0.0.1', port: s.port, user: 'set@ornek.test', pass: 'uydurma' }
  try {
    s.state.mails.push({ uid: 5, raw: raw(5) })
    const at = await position(l)
    assert.deepEqual(at, { validity: '1', uid: 5 })
    assert.deepEqual(await since(l, at, 10), [])
    s.state.mails.push({ uid: 6, raw: raw(6) }, { uid: 9, raw: raw(9), flags: '\\Answered' })
    assert.deepEqual((await since(l, at, 10))!.map((m) => [m.uid, m.subject, m.text.trim(), m.messageId]), [[6, 'Deneme 6', 'Metin 6', '<6@ornek.test>'], [9, 'Deneme 9', 'Metin 9', '<9@ornek.test>']])
    assert.deepEqual((await since(l, at, 1))!.map((m) => m.uid), [6])
    assert.equal((await byUid(l, '1', 6))!.subject, 'Deneme 6')
    assert.equal(await byUid(l, '1', 77), null)
    assert.deepEqual([...await settled(l, '1', [6, 9, 77])], [9, 77])
    s.state.validity = 2
    assert.equal(await since(l, at, 10), null)
    const names = new Set(s.state.log.map((x) => x.replace(/^UID /i, 'UID_').split(' ')[0]!.toUpperCase()))
    for (const bad of ['SELECT', 'STORE', 'UID_STORE', 'EXPUNGE', 'UID_EXPUNGE', 'COPY', 'UID_COPY', 'MOVE', 'UID_MOVE', 'APPEND', 'DELETE']) assert.ok(!names.has(bad), bad)
    // BODY[] maili okundu yapar, BODY.PEEK[] yapmaz.
    assert.ok(s.state.log.some((x) => /BODY\.PEEK\[/i.test(x)))
    assert.ok(!s.state.log.some((x) => /BODY\[/i.test(x)))
  } finally { s.close() }
})

test('gönderilen yanıt Gönderilmiş klasörüne konur; yanlış şifre ve kapalı sunucu ayrı anlatılır', async () => {
  const s = await fakeImap()
  const l = { host: '127.0.0.1', port: s.port, user: 'set@ornek.test', pass: 'uydurma' }
  await saveSent(l, Buffer.from(raw(1)))
  assert.match(s.state.sent[0]!, /Deneme 1/)
  await assert.rejects(position({ ...l, pass: 'yanlis' }), (e: Error) => e instanceof LoginRejected && !e.message.includes('yanlis'))
  s.close()
  await assert.rejects(position({ ...l, port: 1 }), /ulaşılamadı/)
})
