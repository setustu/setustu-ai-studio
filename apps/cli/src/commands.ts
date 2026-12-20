// CLI komutları. Bağımlılıklar (ayar dosyası, fetch, çıktılar, soru sorma) dışarıdan verilir; testler sahtelerini kullanır.
import { hostname } from 'node:os'
import { join } from 'node:path'
import { createClient, type Job, type JobEvent, type JobMode, type Permission, type Tier, type Workspace } from '../../../packages/shared/src/index.ts'
import { WorkBridge, type BridgeStatus } from '../../desktop/src/work-bridge.ts'
import { WorkspaceStore, type WorkspaceInfo } from '../../desktop/src/workspaces.ts'
import { Ollama } from '../../desktop/src/ollama.ts'
import { authedFetch, normApi, type Config, type ConfigFile } from './config.ts'
import { exitCodeOf, palette, readEvents, Renderer, TERMINAL, type Out } from './stream.ts'

export interface Ctx {
  config: ConfigFile
  /** Ağ (testte sahte). Oturum anahtarı komutlar içinde eklenir. */
  fetch: typeof fetch
  out: Out
  err: Out
  color: boolean
  /** Etkileşimli terminal mi (onay sorulabilir mi). */
  interactive: boolean
  ask: (question: string) => Promise<string>
  openUrl: (url: string) => void
  sleep: (ms: number) => Promise<void>
  /** Ayar klasörü (çalışma alanı listesi burada tutulur). */
  dir: string
  /** Ctrl+C: verilen işlev bir kez çağrılır; dönen işlev dinlemeyi bırakır. */
  onInterrupt: (fn: () => void) => () => void
}

export class CliError extends Error {
  readonly code: number
  constructor(message: string, code = 1) { super(message); this.code = code }
}

async function session(ctx: Ctx): Promise<{ cfg: Config; f: typeof fetch; client: ReturnType<typeof createClient> }> {
  const cfg = await ctx.config.read()
  if (!cfg.token) throw new CliError('Giriş yapılmamış. Önce: setustu giris', 2)
  const f = authedFetch(cfg.token, ctx.fetch)
  // 401: anahtar süresi dolmuş ya da iptal edilmiş.
  const guarded = (async (input: string | URL | Request, init?: RequestInit) => {
    const r = await f(input, init)
    if (r.status === 401) throw new CliError('Oturum geçersiz ya da süresi dolmuş. Yeniden: setustu giris', 2)
    return r
  }) as typeof fetch
  return { cfg, f: guarded, client: createClient(cfg.api, guarded) }
}

// --- giriş / çıkış -------------------------------------------------------

export async function login(ctx: Ctx, opts: { api?: string | undefined }): Promise<number> {
  if (opts.api) await ctx.config.write({ api: normApi(opts.api) })
  const cfg = await ctx.config.read()
  const { dim, bold, green } = palette(ctx.color)
  const r = await ctx.fetch(`${cfg.api}/api/auth/device`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'setustu-cli' },
    body: JSON.stringify({ name: hostname().replace(/\.local$/, '') }),
  }).catch((e: Error) => { throw new CliError(`Sunucuya ulaşılamıyor (${cfg.api}): ${e.message}`) })
  const start = (await r.json().catch(() => null)) as { deviceCode?: string; userCode?: string; url?: string; interval?: number; error?: string } | null
  if (!r.ok || !start?.deviceCode || !start.url) throw new CliError(start?.error ?? `Giriş başlatılamadı (HTTP ${r.status})`)
  ctx.err.write(`Tarayıcıda şu sayfayı aç ve kodu onayla:\n\n  ${bold(start.url)}\n\n  Kod: ${bold(start.userCode ?? '')}\n\n${dim('Onay bekleniyor… (iptal: Ctrl+C)')}\n`)
  ctx.openUrl(start.url)
  const every = Math.max(2, start.interval ?? 3) * 1000
  for (;;) {
    await ctx.sleep(every)
    const p = await ctx.fetch(`${cfg.api}/api/auth/device/token`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'setustu-cli' },
      body: JSON.stringify({ deviceCode: start.deviceCode }),
    }).catch(() => null)
    if (!p) continue
    const d = (await p.json().catch(() => null)) as { status?: string; token?: string; email?: string } | null
    if (d?.status === 'pending' || !d) continue
    if (d.status === 'approved' && d.token) {
      await ctx.config.write({ token: d.token, email: d.email ?? null })
      ctx.err.write(`${green('Giriş yapıldı')}: ${d.email ?? ''} · ${cfg.api}\n`)
      return 0
    }
    throw new CliError(d.status === 'denied' ? 'Giriş reddedildi.' : 'Kodun süresi doldu. Yeniden dene: setustu giris')
  }
}

export async function logout(ctx: Ctx): Promise<number> {
  const cfg = await ctx.config.read()
  if (cfg.token) await authedFetch(cfg.token, ctx.fetch)(`${cfg.api}/api/auth/logout`, { method: 'POST' }).catch(() => null)
  await ctx.config.write({ token: null, email: null })
  ctx.err.write('Çıkış yapıldı; bu bilgisayardaki anahtar silindi.\n')
  return 0
}

export async function whoami(ctx: Ctx): Promise<number> {
  const { cfg, f } = await session(ctx)
  const r = await f(`${cfg.api}/api/auth/me`)
  const me = (await r.json()) as { email?: string | null; admin?: boolean }
  ctx.out.write(`${me.email ?? '?'}${me.admin ? ' (yönetici)' : ''} · ${cfg.api}\n`)
  return 0
}

// --- iş çalıştırma ve izleme ----------------------------------------------

export interface RunOptions {
  task: string
  mode: JobMode
  tier?: Tier | undefined
  model?: string | undefined
  skill?: string | undefined
  project?: string | undefined
  workspace?: string | undefined
  /** Geçerli klasörde çalış: köprü bu komut süresince açılır. */
  here?: boolean | undefined
  permission?: Permission | undefined
  detach?: boolean | undefined
  json?: boolean | undefined
  cwd: string
}

async function findWorkspace(ctx: Ctx, f: typeof fetch, api: string, key: string): Promise<Workspace> {
  const list = (await (await f(`${api}/api/workspaces`)).json()) as Workspace[]
  const k = key.toLowerCase()
  const hits = list.filter((w) => w.id === key || w.name.toLowerCase() === k)
  if (!hits.length) throw new CliError(`Çalışma alanı bulunamadı: ${key}. Liste: setustu alanlar`)
  if (hits.length > 1) throw new CliError(`"${key}" birden çok alana uyuyor; kimliğini yaz (setustu alanlar).`)
  if (!hits[0]!.online) throw new CliError(`"${hits[0]!.name}" şu an çevrimdışı (${hits[0]!.deviceName}). Uygulamayı ya da setustu bagla'yı aç.`)
  return hits[0]!
}

export async function run(ctx: Ctx, o: RunOptions): Promise<number> {
  const { cfg, f, client } = await session(ctx)
  let bridge: Bridge | null = null
  let workspaceId: string | undefined
  try {
    if (o.here) {
      bridge = await openBridge(ctx, cfg, { add: [o.cwd], ollama: true, quiet: true })
      const w = bridge.store.list().find((x) => x.path === bridge!.added[0])
      workspaceId = w?.id
      await bridge.ready()
    } else if (o.workspace) workspaceId = (await findWorkspace(ctx, f, cfg.api, o.workspace)).id
    const job = await client.createJob({
      task: o.task, mode: o.mode, tier: o.tier ?? 'd',
      ...(o.model ? { model: o.model } : {}), ...(o.skill ? { skill: o.skill } : {}),
      ...(o.project ? { projectId: o.project } : {}), ...(workspaceId ? { workspaceId } : {}),
      permission: o.permission ?? 'auto',
    })
    if (o.detach) {
      ctx.out.write(`${job.id}\n`)
      return 0
    }
    return await watch(ctx, job.id, { json: o.json, skipUser: true, session: { cfg, f, client } })
  } finally {
    bridge?.stop()
  }
}

/** İşin olaylarını bitene kadar yazar. Bağlantı koparsa kaldığı yerden sürdürür. */
export async function watch(ctx: Ctx, jobId: string, o: { json?: boolean | undefined; skipUser?: boolean; session?: Awaited<ReturnType<typeof session>> } = {}): Promise<number> {
  const { cfg, f, client } = o.session ?? (await session(ctx))
  const render = new Renderer({ out: ctx.out, err: ctx.err, color: ctx.color, showUser: !o.skipUser, ...(o.json ? { json: true } : {}) })
  const { dim } = palette(ctx.color)
  const ctl = new AbortController()
  let detached = false
  const off = ctx.onInterrupt(() => {
    detached = true
    ctl.abort()
    ctx.err.write(`\n${dim(`İş sunucuda sürüyor. Dönmek için: setustu izle ${jobId} · durdurmak için: setustu durdur ${jobId}`)}\n`)
  })
  // Yeniden bağlanınca sunucu geçmişi baştan yollar: görülen (akış dışı) olaylar atlanır.
  let seen = 0
  let tries = 0
  try {
    while (!detached) {
      let res: Response
      try {
        res = await f(client.eventsUrl(jobId), { headers: { accept: 'text/event-stream' }, signal: ctl.signal })
      } catch (e) {
        if (detached || e instanceof CliError) throw e
        if (++tries > 5) throw new CliError(`Sunucu bağlantısı koptu: ${(e as Error).message}`)
        await ctx.sleep(1000 * tries)
        continue
      }
      if (res.status === 404) throw new CliError(`İş bulunamadı: ${jobId}`)
      if (!res.ok || !res.body) throw new CliError(`Olaylar okunamadı (HTTP ${res.status})`)
      let skip = seen
      let ended = false
      try {
        for await (const e of readEvents(res.body)) {
          if (e.type !== 'delta') {
            if (skip > 0) { skip--; continue }
            seen++
          } else if (skip > 0) continue
          tries = 0
          render.handle(e)
          if (e.type === 'approval' && !o.json) await decideApproval(ctx, client, e)
          if (e.type === 'status' && TERMINAL.has(e.status)) ended = true
        }
      } catch (e) {
        if (detached) break
        if (++tries > 5) throw new CliError(`Sunucu bağlantısı koptu: ${(e as Error).message}`)
      }
      if (detached) break
      if (ended || render.summary.status && TERMINAL.has(render.summary.status)) break
      // Akış bitti ama iş bitmedi: kısa bekleyip yeniden bağlan.
      const job = await client.job(jobId).catch(() => null)
      if (job && TERMINAL.has(job.status)) { render.summary.status = job.status; break }
      await ctx.sleep(1000)
    }
  } finally {
    off()
  }
  if (detached) return 130
  render.finish(jobId)
  return exitCodeOf(render.summary.status)
}

async function decideApproval(ctx: Ctx, client: ReturnType<typeof createClient>, e: Extract<JobEvent, { type: 'approval' }>): Promise<void> {
  if (!ctx.interactive) {
    ctx.err.write(`Onaylamak için: setustu onayla ${e.request.id} · reddetmek için: setustu reddet ${e.request.id}\n`)
    return
  }
  const a = (await ctx.ask('Onaylıyor musun? [e/H] ')).trim().toLowerCase()
  const approved = a === 'e' || a === 'evet' || a === 'y' || a === 'yes'
  await client.decide(e.request.id, { approved }).catch((err: Error) => ctx.err.write(`Karar iletilemedi: ${err.message}\n`))
}

export async function decide(ctx: Ctx, approvalId: string, approved: boolean): Promise<number> {
  const { client } = await session(ctx)
  await client.decide(approvalId, { approved })
  ctx.err.write(approved ? 'Onaylandı.\n' : 'Reddedildi.\n')
  return 0
}

export async function send(ctx: Ctx, jobId: string, content: string, o: { json?: boolean | undefined; detach?: boolean | undefined }): Promise<number> {
  const s = await session(ctx)
  const r = await s.client.send(jobId, { content })
  if (o.detach) { ctx.err.write(r.mode === 'steered' ? 'Mesaj çalışan işe iletildi.\n' : 'İş sürdürülüyor.\n'); return 0 }
  return watch(ctx, jobId, { json: o.json, skipUser: true, session: s })
}

export async function stop(ctx: Ctx, jobId: string): Promise<number> {
  const { client } = await session(ctx)
  await client.stop(jobId)
  ctx.err.write('Durdurma isteği gönderildi.\n')
  return 0
}

const STATUS_TR: Record<Job['status'], string> = {
  queued: 'sırada', running: 'çalışıyor', needs_approval: 'onay bekliyor', done: 'bitti', failed: 'başarısız', cancelled: 'durduruldu',
}

export async function list(ctx: Ctx, o: { limit: number; search?: string | undefined; json?: boolean | undefined }): Promise<number> {
  const { client } = await session(ctx)
  const jobs = await client.jobs(o.limit, undefined, o.search)
  if (o.json) { ctx.out.write(`${JSON.stringify(jobs)}\n`); return 0 }
  if (!jobs.length) { ctx.err.write('İş yok.\n'); return 0 }
  const { dim, green, red, yellow } = palette(ctx.color)
  const paint = (s: Job['status']) => (s === 'done' ? green : s === 'failed' ? red : s === 'running' || s === 'needs_approval' ? yellow : dim)
  for (const j of jobs) {
    const when = new Date(j.createdAt).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    const title = (j.title || j.task).replace(/\s+/g, ' ').slice(0, 70)
    ctx.out.write(`${j.id}  ${paint(j.status)(STATUS_TR[j.status].padEnd(13))} ${dim(when)}  ${title}\n`)
  }
  return 0
}

export async function models(ctx: Ctx, o: { json?: boolean | undefined }): Promise<number> {
  const { client } = await session(ctx)
  const m = await client.models()
  if (o.json) { ctx.out.write(`${JSON.stringify(m)}\n`); return 0 }
  const { dim } = palette(ctx.color)
  ctx.out.write(`Katmanlar: e=${m.tiers.e || '-'}  d=${m.tiers.d || '-'}  g=${m.tiers.g || '-'}\n`)
  for (const x of m.models.filter((x) => !/^tier-[edg]$/.test(x))) ctx.out.write(`  ${x}${x.startsWith('yerel/') ? dim('  (bu bilgisayarlarda, Ollama)') : ''}\n`)
  if (m.message) ctx.err.write(`${m.message}\n`)
  return 0
}

// --- başsız köprü: bu bilgisayarın klasörleri ve Ollama modelleri -----------

export interface Bridge {
  store: WorkspaceStore
  added: string[]
  ready(): Promise<void>
  stop(): void
}

export async function openBridge(ctx: Ctx, cfg: Config, o: { add: string[]; ollama: boolean; quiet?: boolean }): Promise<Bridge> {
  const store = await new WorkspaceStore(join(ctx.dir, 'workspaces.json')).load()
  const added: string[] = []
  for (const p of o.add) {
    const w = await store.add(p).catch((e: Error) => { throw new CliError(`Klasör eklenemedi (${p}): ${e.message}`) })
    added.push(w.path)
  }
  const { dim, green, yellow } = palette(ctx.color)
  let status: BridgeStatus = 'connecting'
  const waiters: (() => void)[] = []
  let bridge: WorkBridge | null = null
  let announced = ''
  const ollama = o.ollama ? new Ollama({
    onChange: (st) => {
      const names = st.models.map((m) => m.name).join('\n')
      if (names !== announced) { announced = names; void bridge?.announce() }
    },
  }) : undefined
  if (ollama) await ollama.refresh()
  bridge = new WorkBridge({
    api: cfg.api, fetch: authedFetch(cfg.token, ctx.fetch), store,
    device: cfg.device, deviceName: `${hostname().replace(/\.local$/, '')} (CLI)`.slice(0, 200), platform: process.platform,
    backupDir: (id) => join(ctx.dir, 'yedekler', id),
    ...(ollama ? { ollama } : {}),
    onStatus: (s) => {
      status = s
      if (s === 'online') for (const w of waiters.splice(0)) w()
      if (o.quiet) return
      if (s === 'online') ctx.err.write(`${green('Bağlandı')} · ${store.list().length} klasör${ollama?.names().length ? ` · ${ollama.names().length} yerel model` : ''}\n`)
      else if (s === 'signed-out') ctx.err.write(`${yellow('Oturum geçersiz')}: setustu giris\n`)
      else if (s === 'offline') ctx.err.write(dim('Bağlantı koptu, yeniden deneniyor…\n'))
    },
    ...(o.quiet ? {} : { log: (m: string) => ctx.err.write(dim(`${m}\n`)) }),
    onAgentOutput: o.quiet ? undefined : (a) => { if (a.done) ctx.err.write(dim(`$ ${a.command}  (çıkış ${a.done.exitCode})\n`)) },
  } as ConstructorParameters<typeof WorkBridge>[0])
  bridge.start()
  const timer = ollama ? setInterval(() => void ollama.refresh(), 60_000) : null
  timer?.unref?.()
  return {
    store, added,
    ready: () => new Promise<void>((resolve, reject) => {
      if (status === 'online') return resolve()
      const t = setTimeout(() => reject(new CliError(status === 'signed-out' ? 'Oturum geçersiz. Yeniden: setustu giris' : 'Sunucuya bağlanılamadı (köprü).')), 20_000)
      waiters.push(() => { clearTimeout(t); resolve() })
    }),
    stop: () => { bridge?.stop(); if (timer) clearInterval(timer) },
  }
}

/** Uygulama açık kalana kadar klasörleri ve Ollama'yı sunucuya bağlar (Ctrl+C ile kapanır). */
export async function connect(ctx: Ctx, o: { add: string[]; ollama: boolean }): Promise<number> {
  const { cfg } = await session(ctx)
  const b = await openBridge(ctx, cfg, { ...o, add: o.add })
  const { dim } = palette(ctx.color)
  if (!b.store.list().length && !o.ollama) throw new CliError('Bağlanacak klasör yok: setustu bagla <klasör>')
  for (const w of b.store.list()) ctx.err.write(dim(`  ${w.name}  ${w.path}\n`))
  ctx.err.write(dim('Studio bu klasörlerde ve yerel modellerde çalışabilir. Kapatmak için Ctrl+C.\n'))
  await new Promise<void>((resolve) => { const off = ctx.onInterrupt(() => { off(); resolve() }) })
  b.stop()
  return 0
}

export async function workspaces(ctx: Ctx, o: { remove?: string | undefined; json?: boolean | undefined }): Promise<number> {
  const store = await new WorkspaceStore(join(ctx.dir, 'workspaces.json')).load()
  if (o.remove) {
    const k = o.remove.toLowerCase()
    const w = store.list().find((x: WorkspaceInfo) => x.id === o.remove || x.name.toLowerCase() === k || x.path === o.remove)
    if (!w) throw new CliError(`Bu bilgisayarda böyle bir klasör yok: ${o.remove}`)
    await store.remove(w.id)
    ctx.err.write(`Kaldırıldı: ${w.name}\n`)
    return 0
  }
  // Sunucudaki tüm alanlar (masaüstü uygulamaları dahil); erişilemezse yalnız bu bilgisayardakiler.
  let remote: Workspace[] | null = null
  try {
    const { cfg, f } = await session(ctx)
    remote = (await (await f(`${cfg.api}/api/workspaces`)).json()) as Workspace[]
  } catch { /* giriş yok */ }
  if (o.json) { ctx.out.write(`${JSON.stringify(remote ?? store.list())}\n`); return 0 }
  const { dim, green } = palette(ctx.color)
  const rows = remote ?? store.list().map((w) => ({ ...w, deviceName: 'bu bilgisayar', online: false, device: '', platform: '' }))
  if (!rows.length) { ctx.err.write('Kayıtlı klasör yok. Eklemek için: setustu bagla <klasör>\n'); return 0 }
  for (const w of rows) ctx.out.write(`${w.id}  ${(w.online ? green('açık  ') : dim('kapalı'))}  ${w.name}  ${dim(`${w.deviceName} · ${w.path}`)}\n`)
  return 0
}
