// Sunucu ↔ uygulama köprüsü: uygulama çalışma alanlarını sunucuya bildirir, sunucudan gelen ajan
// çağrılarını (listele, oku, yaz, komut) bu bilgisayarda yürütür ve sonucu geri yollar.
// Oturum çereziyle bağlanır; giriş yapılmamışsa (401) bir süre sonra yeniden dener.
import { existsSync } from 'node:fs'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { execIn, listTree, readText, within, writeText, type WorkspaceStore } from './workspaces.ts'
import type { Ollama } from './ollama.ts'
import type { Upscayl } from './upscayl.ts'

export interface AgentOutput { id: string; workspace: string; command: string; chunk?: string; done?: { exitCode: number; ms: number } }

export interface BridgeDeps {
  api: string
  fetch: typeof fetch
  store: WorkspaceStore
  device: string
  deviceName: string
  platform: string
  backupDir: (workspaceId: string) => string
  /** Yerel modeller (Ollama); yoksa model çağrıları reddedilir. */
  ollama?: Ollama
  /** Görsel büyütme (Upscayl); yoksa çağrılar reddedilir. */
  upscayl?: Pick<Upscayl, 'available' | 'run'>
  onAgentOutput?: (o: AgentOutput) => void
  onStatus?: (s: BridgeStatus) => void
  log?: (msg: string) => void
}

export type BridgeStatus = 'connecting' | 'online' | 'signed-out' | 'offline'

type Call = { type: 'call'; id: string; workspace: string; op: 'list' | 'read' | 'write' | 'exec' | 'model' | 'upscale'; input: Record<string, unknown> }
type Incoming = Call | { type: 'cancel'; id: string } | { type: 'ready' } | { type: 'ping' }

export class WorkBridge {
  private readonly d: BridgeDeps
  private stopped = false
  private abort: AbortController | null = null
  private readonly running = new Map<string, AbortController>()
  status: BridgeStatus = 'connecting'

  constructor(d: BridgeDeps) { this.d = d }

  private set(s: BridgeStatus) { if (s !== this.status) { this.status = s; this.d.onStatus?.(s) } }

  /** Alan listesini sunucuya bildirir (değiştikçe çağrılır). */
  async announce(): Promise<boolean> {
    const r = await this.d.fetch(`${this.d.api}/api/desktop/workspaces`, {
      method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ device: this.d.device, deviceName: this.d.deviceName, platform: this.d.platform, workspaces: this.d.store.list(), models: this.d.ollama?.names() ?? [], upscale: this.d.upscayl?.available() ?? false }),
    }).catch(() => null)
    if (r?.status === 401) this.set('signed-out')
    return !!r?.ok
  }

  start(): void { void this.loop() }

  stop(): void {
    this.stopped = true
    this.abort?.abort()
    for (const c of this.running.values()) c.abort()
  }

  /** Oturum açılınca beklemeden yeniden bağlanmak için. */
  kick(): void { this.abort?.abort() }

  private async loop(): Promise<void> {
    let wait = 1000
    while (!this.stopped) {
      this.set(this.status === 'signed-out' ? 'signed-out' : 'connecting')
      try {
        if (!(await this.announce())) throw new Error(this.status === 'signed-out' ? 'oturum yok' : 'bildirilemedi')
        this.abort = new AbortController()
        const res = await this.d.fetch(`${this.d.api}/api/desktop/work?device=${encodeURIComponent(this.d.device)}`, {
          headers: { accept: 'text/event-stream' }, signal: this.abort.signal,
        })
        if (res.status === 401) { this.set('signed-out'); throw new Error('oturum yok') }
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
        this.set('online')
        wait = 1000
        await this.read(res.body)
      } catch (e) {
        if (this.stopped) return
        if (this.status !== 'signed-out') this.set('offline')
        // kick() ile kesilen bağlantı hata değildir.
        if ((e as Error).name !== 'AbortError') this.d.log?.(`çalışma alanı köprüsü: ${(e as Error).message}`)
      }
      if (this.stopped) return
      await new Promise((r) => setTimeout(r, this.status === 'signed-out' ? 10_000 : wait))
      wait = Math.min(wait * 2, 30_000)
    }
  }

  private async read(body: ReadableStream<Uint8Array>): Promise<void> {
    const reader = body.getReader()
    const dec = new TextDecoder()
    let buf = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
      buf += dec.decode(value, { stream: true })
      let i
      while ((i = buf.indexOf('\n\n')) !== -1) {
        const block = buf.slice(0, i)
        buf = buf.slice(i + 2)
        const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n')
        if (!data) continue
        let e: Incoming
        try { e = JSON.parse(data) as Incoming } catch { continue }
        if (e.type === 'call') void this.handle(e)
        else if (e.type === 'cancel') this.running.get(e.id)?.abort()
      }
    }
  }

  /** Çağrıyı yürütür ve sonucu yollar. */
  async handle(c: Call): Promise<void> {
    const ctl = new AbortController()
    this.running.set(c.id, ctl)
    let body: { ok: boolean; result?: unknown; error?: string }
    try {
      body = { ok: true, result: await this.exec(c, ctl.signal) }
    } catch (e) {
      body = { ok: false, error: (e as Error).message }
    } finally {
      this.running.delete(c.id)
    }
    await this.d.fetch(`${this.d.api}/api/desktop/work/${encodeURIComponent(c.id)}?device=${encodeURIComponent(this.d.device)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }).catch((e: Error) => this.d.log?.(`sonuç yollanamadı: ${e.message}`))
  }

  /** Yerel model: Ollama'nın yanıtı sırayla parça parça sunucuya yollanır; sonuç gövdesi boş kalır. */
  private async model(c: Call, signal: AbortSignal): Promise<null> {
    if (!this.d.ollama) throw new Error('Bu uygulamada yerel model desteği yok')
    const url = `${this.d.api}/api/desktop/work/${encodeURIComponent(c.id)}/chunk?device=${encodeURIComponent(this.d.device)}`
    await this.d.ollama.chat(String(c.input.body ?? ''), async (data) => {
      const r = await this.d.fetch(url, { method: 'POST', headers: { 'content-type': 'text/plain; charset=utf-8' }, body: data, signal })
      if (!r.ok) throw new Error(`Sunucu parçayı almadı (${r.status})`)
    }, signal)
    return null
  }

  /** İş klasöründeki görsel: sunucudan alınır, burada büyütülür, sonuç geri yollanır. */
  private async upscaleRemote(c: Call, signal: AbortSignal): Promise<string> {
    if (!this.d.upscayl) throw new Error('Bu uygulamada görsel büyütme desteği yok')
    const url = `${this.d.api}/api/desktop/work/${encodeURIComponent(c.id)}/file?device=${encodeURIComponent(this.d.device)}`
    const r = await this.d.fetch(url, { signal })
    if (!r.ok) throw new Error(`Görsel sunucudan alınamadı (${r.status})`)
    const bytes = await this.d.upscayl.run(new Uint8Array(await r.arrayBuffer()), { scale: c.input.scale, style: c.input.style, signal })
    const up = await this.d.fetch(url, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: new Uint8Array(bytes), signal })
    if (!up.ok) throw new Error(up.status === 413 ? 'Büyütülen görsel çok büyük; daha küçük oran dene' : `Sunucu görseli almadı (${up.status})`)
    return 'tamam'
  }

  private async exec(c: Call, signal: AbortSignal): Promise<unknown> {
    if (c.op === 'model') return this.model(c, signal)
    if (c.op === 'upscale' && !c.workspace) return this.upscaleRemote(c, signal)
    const w = this.d.store.get(c.workspace)
    if (!w) throw new Error('Bu çalışma alanı uygulamada artık yok')
    const s = (k: string) => (typeof c.input[k] === 'string' ? (c.input[k] as string) : '')
    switch (c.op) {
      case 'list': return listTree(w.path, s('path'), typeof c.input.depth === 'number' ? c.input.depth : 2)
      case 'read': return readText(w.path, s('path'))
      case 'write': return writeText(w.path, s('path'), typeof c.input.content === 'string' ? c.input.content : '', this.d.backupDir(w.id))
      case 'exec': {
        const command = s('command')
        if (!command) throw new Error('command gerekli')
        const out = this.d.onAgentOutput
        out?.({ id: c.id, workspace: w.id, command })
        const ms = typeof c.input.timeoutMs === 'number' ? Math.min(c.input.timeoutMs, 600_000) : 120_000
        const r = await execIn(w.path, command, { timeoutMs: ms, signal, ...(out ? { onData: (chunk: string) => out({ id: c.id, workspace: w.id, command, chunk }) } : {}) })
        out?.({ id: c.id, workspace: w.id, command, done: { exitCode: r.exitCode, ms: r.ms } })
        return r
      }
      case 'upscale': {
        if (!this.d.upscayl) throw new Error('Bu uygulamada görsel büyütme desteği yok')
        const src = await within(w.path, s('path'))
        const out = await within(w.path, s('output'))
        if (!(await stat(src).catch(() => null))?.isFile()) throw new Error(`Dosya bulunamadı: ${s('path')}`)
        if (existsSync(out)) throw new Error(`Bu dosya zaten var, başka ad ver: ${s('output')}`)
        const bytes = await this.d.upscayl.run(await readFile(src), { scale: c.input.scale, style: c.input.style, signal })
        await mkdir(dirname(out), { recursive: true })
        await writeFile(out, bytes, { flag: 'wx' })
        return `Görsel ${String(c.input.scale)} kat büyütüldü: ${s('output')} (${bytes.byteLength} bayt). Görsel sana gösterilmedi; raporda kullanıcıdan gözle kontrol etmesini iste.`
      }
      default: throw new Error('Bilinmeyen işlem')
    }
  }
}
