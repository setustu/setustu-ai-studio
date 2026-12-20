import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ModelClient, Sandbox } from '../../../packages/agent/src/index.ts'
import type { Registry } from '../../../packages/skills/src/index.ts'
import { createApp } from '../../server/src/app.ts'
import { AuthStore, COOKIE } from '../../server/src/auth.ts'
import { LocalWorkspaces } from '../../server/src/workspaces.ts'
import { ConfigFile } from './config.ts'
import type { Ctx } from './commands.ts'
import { HELP, main } from './main.ts'
import { readEvents, Renderer } from './stream.ts'

const registry: Registry = { list: () => [], get: () => undefined, body: async () => '' }
const sandbox: Sandbox = { run: async () => ({ exitCode: 0, stdout: '', stderr: '' }) }

/** Sırayla araç çağıran, en sonda "Rapor" diyen sahte model. */
function model(steps: { name: string; args: object }[]): ModelClient {
  let i = 0
  return {
    async chat() {
      const s = steps[i++]
      return s
        ? { content: null, toolCalls: [{ id: String(i), name: s.name, arguments: JSON.stringify(s.args) }], promptTokens: 3, completionTokens: 2, costUsd: null }
        : { content: 'Rapor hazır.', toolCalls: [], promptTokens: 3, completionTokens: 2, costUsd: null }
    },
  }
}

const sink = () => { const parts: string[] = []; return { write: (s: string) => { parts.push(s); return true }, text: () => parts.join('') } }

/** Gerçek sunucu uygulaması (bellekte, girişli) ve ona bağlı CLI bağlamı. */
async function world(m: ModelClient, answers: string[] = []) {
  const store = AuthStore.memory()
  await store.setUser('k@ornek.com', 'uzun-parola-123')
  const { app } = await createApp({
    registry, model: m, sandbox, jobsDir: await mkdtemp(join(tmpdir(), 'cli-jobs-')), allowedOrigins: [],
    auth: { store, publicUrl: 'http://studio.test' }, workspaces: new LocalWorkspaces(),
  })
  // Bellekte istek: iptal sinyali akışa ulaşmaz, gövde elle kapatılır (gerçek ağda bağlantı kopar).
  // Sunucunun köprü akışı bellekte kapanmadığı için test komutu --test-force-exit ile çalışır.
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const r = await app.request(input instanceof Request ? input : String(input), init)
    init?.signal?.addEventListener('abort', () => { r.body?.cancel().catch(() => {}) }, { once: true })
    return r
  }) as typeof fetch
  const dir = await mkdtemp(join(tmpdir(), 'cli-cfg-'))
  const out = sink(), err = sink()
  const interrupts = new Set<() => void>()
  const ctx: Ctx = {
    config: new ConfigFile(dir, { SETUSTU_API: 'http://studio.test' }), fetch: f, out, err, color: false, interactive: answers.length > 0,
    ask: async () => answers.shift() ?? '',
    // Tarayıcıyı "açınca" girişli kullanıcı kodu onaylar.
    openUrl: (url) => {
      void (async () => {
        const code = new URL(url).searchParams.get('kod')!
        const t = (await store.login('k@ornek.com', 'uzun-parola-123'))!
        await app.request(`/api/auth/device/${code}`, { method: 'POST', headers: { cookie: `${COOKIE}=${t}`, 'content-type': 'application/json', origin: 'http://studio.test' }, body: '{"approve":true}' })
      })()
    },
    sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 5))), dir,
    onInterrupt: (fn) => { interrupts.add(fn); return () => { interrupts.delete(fn) } },
  }
  const cli = (...argv: string[]) => main(argv, ctx, async () => '', true)
  return { ctx, out, err, cli, dir, interrupt: () => { for (const fn of [...interrupts]) fn() } }
}

test('giriş yokken açık hata ve 2 çıkış kodu; yardım ve sürüm', async () => {
  const w = await world(model([]))
  await assert.rejects(w.cli('isler'), (e: Error & { code?: number }) => /setustu giris/.test(e.message) && e.code === 2)
  assert.equal(await w.cli(), 0)
  assert.equal(w.out.text(), HELP)
  await assert.rejects(w.cli('x', '--katman', 'z'), /--katman/)
})

test('cihaz koduyla giriş, iş açma, akış, onay sorusu, iş listesi, çıkış', async () => {
  const w = await world(model([{ name: 'request_approval', args: { action: 'yayınla', reason: 'deneme' } }]), ['e'])
  assert.equal(await w.cli('giris'), 0)
  assert.match(w.err.text(), /Kod: [A-Z2-9]{4}-[A-Z2-9]{4}/)
  assert.match(w.err.text(), /Giriş yapıldı: k@ornek.com/)
  const saved = JSON.parse(await readFile(join(w.dir, 'cli.json'), 'utf8')) as { token: string; device: string }
  assert.ok(saved.token.length > 20)
  assert.match(saved.device, /^cli-/)

  assert.equal(await w.cli('kim'), 0)
  assert.match(w.out.text(), /k@ornek.com/)

  const code = await w.cli('bir', 'rapor', 'hazırla')
  assert.equal(code, 0)
  assert.match(w.out.text(), /Rapor hazır\./)
  assert.match(w.err.text(), /Onay gerekiyor: yayınla/)
  assert.match(w.err.text(), /Bitti · iş \S+ · 1[05] token/)

  w.out.write('|')
  assert.equal(await w.cli('isler'), 0)
  assert.match(w.out.text().split('|')[1]!, /bitti\s+.*bir rapor hazırla/)

  assert.equal(await w.cli('cikis'), 0)
  await assert.rejects(w.cli('isler'), /setustu giris/)
})

test('--burada: köprü komut süresince açılır, ajan geçerli klasöre yazar', async () => {
  const w = await world(model([{ name: 'write_file', args: { path: 'NOT.md', content: 'merhaba' } }]))
  await w.cli('giris')
  const proje = await mkdtemp(join(tmpdir(), 'cli-proje-'))
  await writeFile(join(proje, 'README.md'), '# deneme')
  const cwd = process.cwd()
  process.chdir(proje)
  try {
    assert.equal(await w.cli('NOT.md yaz', '--burada', '--json'), 0)
  } finally { process.chdir(cwd) }
  assert.equal(await readFile(join(proje, 'NOT.md'), 'utf8'), 'merhaba')
  // --json: her satır bir olay.
  const lines = w.out.text().trim().split('\n').map((l) => JSON.parse(l) as { type: string })
  assert.ok(lines.some((e) => e.type === 'tool_call'))
  assert.equal(lines.at(-1)?.type, 'status')
  // Klasör bu bilgisayarın listesinde kalır.
  w.out.write('|')
  await w.cli('alanlar')
  assert.match(w.out.text().split('|')[1]!, /cli-proje-/)
})

test('--arka iş kimliğini yazıp çıkar; izle bitene kadar akıtır; olmayan iş açık hata verir', async () => {
  const w = await world(model([]))
  await w.cli('giris')
  assert.equal(await w.cli('selam', '--sohbet', '--arka'), 0)
  const id = w.out.text().trim()
  assert.match(id, /^\S+$/)
  assert.equal(await w.cli('izle', id), 0)
  assert.match(w.out.text(), /Rapor hazır\./)
  assert.match(w.err.text(), /› selam/)
  await assert.rejects(w.cli('izle', 'yok-boyle-is'), /İş bulunamadı/)
})

test('olay okuyucu: parçalı SSE, ping ve bozuk satırlar; akan metin tekrar yazılmaz', async () => {
  const enc = new TextEncoder()
  const chunks = ['event: delta\ndata: {"type":"delta","text":"Mer', '"}\n\nevent: ping\ndata: {"type":"ping"}\n\ndata: bozuk\n\n',
    'data: {"type":"delta","text":"haba"}\n\ndata: {"type":"message","role":"assistant","content":"Merhaba"}\n\n',
    'data: {"type":"status","status":"done"}\n\n']
  const body = new ReadableStream<Uint8Array<ArrayBuffer>>({ start(c) { for (const x of chunks) c.enqueue(enc.encode(x) as Uint8Array<ArrayBuffer>); c.close() } })
  const out = sink(), err = sink()
  const r = new Renderer({ out, err, color: false })
  for await (const e of readEvents(body)) r.handle(e)
  assert.equal(out.text(), 'Merhaba\n')
  assert.equal(r.summary.status, 'done')
})
