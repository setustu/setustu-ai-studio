// Yerel çalışma alanları: masaüstü uygulaması kullanıcının seçtiği klasörleri bildirir; ajanın dosya ve
// komut araçları bu klasörlerde, kullanıcının bilgisayarında çalışır. Sunucu yalnız çağrıyı iletir ve
// sonucu bekler; klasör içeriği sunucuda saklanmaz.
import { randomUUID } from 'node:crypto'
import type { Tool } from '@setustu/agent'
import type { RegisterWorkspaces, Workspace, WorkspaceInfo } from '@setustu/shared'

export type WorkOp = 'list' | 'read' | 'write' | 'exec' | 'model' | 'upscale'
/** Yerel model adlarının öneki: `yerel/qwen3:8b` → kullanıcının bilgisayarındaki Ollama'da `qwen3:8b`. */
export const LOCAL_PREFIX = 'yerel/'
const MODEL_TIMEOUT_MS = 10 * 60_000
export interface WorkCall { type: 'call'; id: string; workspace: string; op: WorkOp; input: Record<string, unknown> }
export type WorkEvent = WorkCall | { type: 'cancel'; id: string }

interface Device { owner: string; name: string; platform: string; workspaces: WorkspaceInfo[]; models: string[]; upscale: boolean; listeners: Set<(e: WorkEvent) => void> }
interface Pending { device: string; resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout; onChunk?: (data: string) => void; restart?: () => void; file?: Uint8Array; output?: Uint8Array }

export class LocalWorkspaces {
  private readonly devices = new Map<string, Device>()
  private readonly pending = new Map<string, Pending>()

  /** Cihaz ilk kaydedenin (giriş yapmış kullanıcının) olur; başkası aynı kimlikle kaydolamaz, dinleyemez, yanıtlayamaz. */
  private device(id: string, owner: string): Device | null {
    let d = this.devices.get(id)
    if (!d) { d = { owner, name: '', platform: '', workspaces: [], models: [], upscale: false, listeners: new Set() }; this.devices.set(id, d) }
    return d.owner === owner ? d : null
  }

  register(r: Omit<RegisterWorkspaces, 'models' | 'upscale'> & { models?: string[]; upscale?: boolean }, owner: string): boolean {
    const d = this.device(r.device, owner)
    if (!d) return false
    d.name = r.deviceName
    d.platform = r.platform
    d.workspaces = r.workspaces
    d.models = r.models ?? []
    d.upscale = r.upscale ?? false
    return true
  }

  /** Bu kullanıcının açık bilgisayarlarındaki yerel modeller (`yerel/<ad>`). */
  localModels(owner: string): string[] {
    const out = new Set<string>()
    for (const d of this.devices.values()) if (d.owner === owner && d.listeners.size) for (const m of d.models) out.add(LOCAL_PREFIX + m)
    return [...out].sort()
  }

  /**
   * Yerel modele istek: kullanıcının modeli yüklü, açık bilgisayarına iletilir; uygulama Ollama'nın yanıtını
   * parça parça yollar (onChunk). Süre her parçada yeniden başlar (yavaş modeller uzun düşünebilir).
   */
  callModel(owner: string, model: string, body: string, onChunk: (data: string) => void, signal?: AbortSignal): Promise<unknown> {
    const entry = [...this.devices.entries()].find(([, d]) => d.owner === owner && d.listeners.size && d.models.includes(model))
    if (!entry) {
      const known = [...this.devices.values()].some((d) => d.owner === owner && d.models.includes(model))
      return Promise.reject(new Error(known
        ? `"${model}" modelinin yüklü olduğu bilgisayarda Studio masaüstü uygulaması açık değil`
        : `"${model}" yerel modeli bağlı bir bilgisayarda bulunamadı`))
    }
    const [device, d] = entry
    const id = randomUUID()
    return new Promise((resolve, reject) => {
      const expire = () => {
        for (const l of d.listeners) l({ type: 'cancel', id })
        this.settle(id, new Error('Yerel model yanıt vermedi (süre doldu)'))
      }
      const p: Pending = { device, resolve, reject, timer: setTimeout(expire, MODEL_TIMEOUT_MS), onChunk }
      p.restart = () => { clearTimeout(p.timer); p.timer = setTimeout(expire, MODEL_TIMEOUT_MS) }
      this.pending.set(id, p)
      signal?.addEventListener('abort', () => {
        for (const l of d.listeners) l({ type: 'cancel', id })
        this.settle(id, new Error('İş durduruldu'))
      }, { once: true })
      for (const l of d.listeners) l({ type: 'call', id, workspace: '', op: 'model', input: { model, body } })
    })
  }

  /**
   * Görsel büyütme (Upscayl). file verilirse görsel cihaza yollanır ve sonuç bayt olarak döner; workspace verilirse
   * dosya o bilgisayarda kalır, yalnız sonuç notu döner.
   */
  async upscale(owner: string, input: Record<string, unknown>, o: { file?: Uint8Array; workspace?: string; signal?: AbortSignal }): Promise<{ note: string; bytes?: Uint8Array }> {
    const own = [...this.devices.entries()].filter(([, d]) => d.owner === owner && d.listeners.size && (!o.workspace || d.workspaces.some((w) => w.id === o.workspace)))
    const entry = own.find(([, d]) => d.upscale)
    if (!entry) {
      throw new Error(own.length
        ? 'Açık masaüstü uygulaması görsel büyütemiyor: o bilgisayarda Upscayl kurulu olmalı (upscayl.org) ve Studio uygulaması güncel olmalı'
        : 'Görsel büyütmek için Upscayl kurulu bilgisayarda Studio masaüstü uygulaması açık olmalı')
    }
    if (o.signal?.aborted) throw new Error('İş durduruldu')
    const [device, d] = entry
    const id = randomUUID()
    const cancel = (why: string) => { for (const l of d.listeners) l({ type: 'cancel', id }); this.settle(id, new Error(why)) }
    const abort = () => cancel('İş durduruldu')
    const p: Partial<Pending> = {}
    try {
      const note = await new Promise<unknown>((resolve, reject) => {
        Object.assign(p, { device, resolve, reject, timer: setTimeout(() => cancel('Görsel büyütme zamanında bitmedi'), MODEL_TIMEOUT_MS), ...(o.file ? { file: o.file } : {}) })
        this.pending.set(id, p as Pending)
        o.signal?.addEventListener('abort', abort, { once: true })
        for (const l of d.listeners) l({ type: 'call', id, workspace: o.workspace ?? '', op: 'upscale', input })
      })
      return { note: String(note ?? ''), ...(p.output ? { bytes: p.output } : {}) }
    } finally { o.signal?.removeEventListener('abort', abort) }
  }

  private fileCall(id: string, device: string, owner: string): Pending | null {
    const p = this.pending.get(id)
    return p?.file && p.device === device && this.devices.get(device)?.owner === owner ? p : null
  }
  /** Bekleyen büyütme çağrısının girdisi. Yalnız çağrının gönderildiği cihaz alabilir. */
  fileFor(id: string, device: string, owner: string): Uint8Array | null { return this.fileCall(id, device, owner)?.file ?? null }
  /** Büyütülen görsel; çağrının yanıtından önce yollanır. */
  putFile(id: string, device: string, owner: string, bytes: Uint8Array): boolean {
    const p = this.fileCall(id, device, owner)
    if (!p) return false
    p.output = bytes
    return true
  }

  /** Yerel model yanıtının bir parçası. Yalnız çağrının gönderildiği cihaz yollayabilir. */
  chunk(id: string, device: string, owner: string, data: string): boolean {
    const p = this.pending.get(id)
    if (!p?.onChunk || p.device !== device || this.devices.get(device)?.owner !== owner) return false
    p.restart?.()
    p.onChunk(data)
    return true
  }

  /** Uygulamanın çağrı akışı. Son dinleyici ayrılınca o cihazdaki bekleyen çağrılar düşer. */
  subscribe(device: string, owner: string, on: (e: WorkEvent) => void): (() => void) | null {
    const d = this.device(device, owner)
    if (!d) return null
    d.listeners.add(on)
    return () => {
      d.listeners.delete(on)
      if (d.listeners.size) return
      for (const [id, p] of this.pending) if (p.device === device) this.settle(id, new Error('Masaüstü uygulamasıyla bağlantı koptu'))
    }
  }

  /** Yalnız bu kullanıcının cihazlarındaki alanlar. */
  list(owner: string): Workspace[] {
    const out: Workspace[] = []
    for (const [device, d] of this.devices) {
      if (d.owner !== owner) continue
      for (const w of d.workspaces) out.push({ ...w, device, deviceName: d.name, platform: d.platform, online: d.listeners.size > 0 })
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, 'tr'))
  }

  get(id: string, owner: string): Workspace | undefined { return this.list(owner).find((w) => w.id === id) }

  /** Alanın sahibi (çağrıyı iletmek için; iş oluşturulurken sahiplik ayrıca denetlenir). */
  private find(id: string): { w: WorkspaceInfo; device: string; d: Device } | undefined {
    for (const [device, d] of this.devices) {
      const w = d.workspaces.find((x) => x.id === id)
      if (w) return { w, device, d }
    }
    return undefined
  }

  ownerOf(id: string): string | undefined { return this.find(id)?.d.owner }

  call(workspace: string, op: WorkOp, input: Record<string, unknown>, timeoutMs = 60_000, signal?: AbortSignal): Promise<unknown> {
    const f = this.find(workspace)
    if (!f) return Promise.reject(new Error('Çalışma alanı bulunamadı'))
    const { w, d } = f
    if (!d.listeners.size) return Promise.reject(new Error(`"${w.name}" çalışma alanının bulunduğu bilgisayarda Studio masaüstü uygulaması açık değil`))
    const id = randomUUID()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        for (const l of d.listeners) l({ type: 'cancel', id })
        this.settle(id, new Error('Masaüstü uygulaması yanıt vermedi (süre doldu)'))
      }, timeoutMs)
      this.pending.set(id, { device: f.device, resolve, reject, timer })
      signal?.addEventListener('abort', () => {
        for (const l of d.listeners) l({ type: 'cancel', id })
        this.settle(id, new Error('İş durduruldu'))
      }, { once: true })
      for (const l of d.listeners) l({ type: 'call', id, workspace, op, input })
    })
  }

  /** Uygulamadan gelen sonuç. Yalnız çağrının gönderildiği cihaz yanıtlayabilir. */
  answer(id: string, device: string, owner: string, body: { ok: boolean; result?: unknown; error?: string }): boolean {
    const p = this.pending.get(id)
    if (!p || p.device !== device || this.devices.get(device)?.owner !== owner) return false
    this.settle(id, body.ok ? undefined : new Error(body.error || 'Masaüstü uygulaması hata döndü'), body.result)
    return true
  }

  private settle(id: string, err?: Error, result?: unknown): void {
    const p = this.pending.get(id)
    if (!p) return
    clearTimeout(p.timer)
    this.pending.delete(id)
    if (err) p.reject(err)
    else p.resolve(result)
  }
}

const str = (v: unknown, field: string): string => {
  if (typeof v !== 'string' || !v) throw new Error(`${field} gerekli`)
  return v
}

export interface CommandResult { exitCode: number; stdout: string; stderr: string; ms: number }

/** Yerel çalışma alanında çalışan dosya ve komut araçları. */
export function workspaceTools(ws: LocalWorkspaces, workspace: string, o: {
  signal?: AbortSignal
  onCommand?: (r: CommandResult & { command: string }) => void
}): Tool[] {
  const call = (op: WorkOp, input: Record<string, unknown>, ms?: number) => ws.call(workspace, op, input, ms, o.signal)
  return [
    {
      name: 'list_files',
      description: 'Çalışma alanındaki dosya ve klasörleri listeler. path verilmezse kök; .git, node_modules gibi klasörler atlanır.',
      parameters: { type: 'object', properties: { path: { type: 'string' }, depth: { type: 'number', description: '1-4, varsayılan 2' } } },
      run: async (i) => String(await call('list', { path: typeof i.path === 'string' ? i.path : '', depth: typeof i.depth === 'number' ? i.depth : 2 })),
    },
    {
      name: 'read_file',
      description: 'Çalışma alanındaki bir dosyayı okur (yol köke göre göreli).',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
      run: async (i) => String(await call('read', { path: str(i.path, 'path') })),
    },
    {
      name: 'write_file',
      description: 'Çalışma alanına dosya yazar ya da var olan dosyanın tamamını değiştirir. Önceki hâli uygulamada yedeklenir.',
      parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] },
      run: async (i) => {
        const content = typeof i.content === 'string' ? i.content : i.content != null && typeof i.content === 'object' ? JSON.stringify(i.content, null, 2) + '\n' : null
        if (content === null) throw new Error('content metin olmalı')
        return String(await call('write', { path: str(i.path, 'path'), content }))
      },
    },
    {
      name: 'run_command',
      description: 'Kullanıcının bilgisayarında, çalışma alanı klasöründe kabuk komutu çalıştırır (macOS/Linux: sh, Windows: PowerShell). '
        + 'Ağ açıktır ve gerçek dosyalar değişir: her komut kullanıcı onayından geçer. Uzun süren sunucu/izleyici başlatma; çıktısı biten komutlar kullan.',
      parameters: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] },
      needsApproval: true,
      run: async (i) => {
        const command = str(i.command, 'command')
        if (command.length > 4000) throw new Error('Komut çok uzun (en çok 4000 karakter)')
        const r = (await call('exec', { command, timeoutMs: 120_000 }, 130_000)) as CommandResult
        o.onCommand?.({ command, ...r })
        return `çıkış kodu: ${r.exitCode}\n--- stdout ---\n${r.stdout.slice(0, 20_000)}\n--- stderr ---\n${r.stderr.slice(0, 5_000)}`
      },
    },
  ]
}

export function workspacePrompt(w: Workspace): string {
  return `\n\n## Çalışma alanı\nBu iş kullanıcının bilgisayarındaki "${w.name}" klasöründe yürür (${w.path}, ${w.platform || 'bilinmeyen sistem'}). `
    + 'read_file, write_file ve list_files bu klasöre göre göreli yol alır; dosyalar doğrudan kullanıcının diskinde değişir. '
    + 'Önce list_files ile yapıyı gör, değiştireceğin dosyayı okumadan yazma. run_command her seferinde kullanıcıya sorulur. '
    + 'Skill betikleri run_script ile bu klasörde çalışır, yolları göreli ver. '
    + 'Mağazaya (App Store, Google Play) yükleyen komuttan önce sunucu store-compliance taramasını kendisi çalıştırır, engel varsa komutu durdurur. '
    + 'Silme, taşıma ve geri alınamaz komutlardan kaçın, gerekiyorsa nedenini açıkça yaz.'
}

/**
 * Ağ geçidi istemcisinin kullandığı fetch'in yerel model karşılığı: `yerel/<ad>` isteğini köprüyle kullanıcının
 * bilgisayarındaki Ollama'ya yollar ve yanıtı akış olarak döndürür (akış istenmediyse tek JSON).
 */
export function localModelFetch(ws: LocalWorkspaces, owner: string): typeof fetch {
  return (async (_url: string | URL | Request, init?: RequestInit) => {
    const raw = typeof init?.body === 'string' ? init.body : ''
    const req = JSON.parse(raw || '{}') as { model?: string; stream?: boolean }
    const model = String(req.model ?? '').slice(LOCAL_PREFIX.length)
    const body = JSON.stringify({ ...req, model })
    const enc = new TextEncoder()
    let ctl!: ReadableStreamDefaultController<Uint8Array>
    const stream = new ReadableStream<Uint8Array>({ start(c) { ctl = c } })
    const signal = init?.signal ?? undefined
    ws.callModel(owner, model, body, (data) => ctl.enqueue(enc.encode(data)), signal)
      .then(() => ctl.close(), (e: Error) => ctl.error(e))
    return new Response(stream, { status: 200, headers: { 'content-type': req.stream ? 'text/event-stream' : 'application/json' } })
  }) as typeof fetch
}
