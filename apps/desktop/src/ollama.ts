// Bu bilgisayardaki Ollama: durum, yüklü modeller, indirme (ilerlemeli) ve silme. Studio, yerel model
// isteklerini köprüyle buraya iletir. Ollama kurulu değilse uygulama yalnız kurulum sayfasını gösterir.

export interface LocalModel { name: string; bytes: number; params: string | null; quant: string | null; modifiedAt: string | null }
export interface PullProgress { model: string; status: string; percent: number | null; error?: string; done?: boolean }
export interface OllamaState { running: boolean; version: string | null; host: string; models: LocalModel[]; pulls: PullProgress[]; message: string }

export interface OllamaDeps {
  host?: string
  fetch?: typeof fetch
  onChange: (s: OllamaState) => void
}

/** Model adı: Ollama kütüphanesindeki biçim (qwen3:8b, library/gemma3, hf.co/kullanici/depo:Q4_K_M). */
export const MODEL_NAME = /^[\w][\w.:/-]{0,199}$/

export const DOWNLOAD_URL = 'https://ollama.com/download'

export class Ollama {
  readonly host: string
  private readonly f: typeof fetch
  private readonly d: OllamaDeps
  private s: OllamaState
  private readonly aborts = new Map<string, AbortController>()

  constructor(d: OllamaDeps) {
    this.d = d
    this.host = (d.host ?? process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434').replace(/\/$/, '').replace(/^(?!https?:)/, 'http://')
    this.f = d.fetch ?? fetch
    this.s = { running: false, version: null, host: this.host, models: [], pulls: [], message: '' }
  }

  state(): OllamaState { return { ...this.s, models: [...this.s.models], pulls: [...this.s.pulls] } }

  /** Yüklü model adları (köprü sunucuya bildirir). */
  names(): string[] { return this.s.models.map((m) => m.name) }

  async refresh(): Promise<OllamaState> {
    try {
      const v = await this.f(`${this.host}/api/version`, { signal: AbortSignal.timeout(3000) })
      if (!v.ok) throw new Error(`HTTP ${v.status}`)
      const version = ((await v.json()) as { version?: string }).version ?? null
      const t = await this.f(`${this.host}/api/tags`, { signal: AbortSignal.timeout(5000) })
      const data = (await t.json()) as { models?: { name?: string; size?: number; modified_at?: string; remote_host?: string; details?: { parameter_size?: string; quantization_level?: string } }[] }
      // Ollama'nın bulut modelleri (remote_host, -cloud) bu bilgisayarda çalışmaz; listeye girmez.
      const models = (data.models ?? [])
        .filter((m) => m.name && !m.remote_host && !/-cloud$|:cloud$/.test(m.name))
        .map((m) => ({ name: m.name!, bytes: m.size ?? 0, params: m.details?.parameter_size ?? null, quant: m.details?.quantization_level ?? null, modifiedAt: m.modified_at ?? null }))
        .sort((a, b) => a.name.localeCompare(b.name))
      this.set({ running: true, version, models, message: models.length ? '' : 'Henüz model yok. Aşağıdan bir model indir.' })
    } catch {
      this.set({ running: false, version: null, models: [], message: 'Ollama çalışmıyor. Kurulu değilse indirip kur; kuruluysa uygulamayı aç.' })
    }
    return this.state()
  }

  /** Modeli indirir; ilerleme durum değişikliğiyle bildirilir. Aynı model zaten iniyorsa yeniden başlatmaz. */
  async pull(model: string): Promise<OllamaState> {
    if (!MODEL_NAME.test(model)) throw new Error('Geçersiz model adı')
    if (this.aborts.has(model)) return this.state()
    const ctl = new AbortController()
    this.aborts.set(model, ctl)
    this.progress({ model, status: 'Başlıyor…', percent: null })
    try {
      const r = await this.f(`${this.host}/api/pull`, { method: 'POST', body: JSON.stringify({ model, stream: true }), signal: ctl.signal })
      if (!r.ok || !r.body) throw new Error(r.status === 404 ? 'Model bulunamadı' : `Ollama HTTP ${r.status}`)
      let buf = ''
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buf += value
        let i
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim()
          buf = buf.slice(i + 1)
          if (!line) continue
          const e = JSON.parse(line) as { status?: string; total?: number; completed?: number; error?: string }
          if (e.error) throw new Error(e.error)
          this.progress({ model, status: statusText(e.status ?? ''), percent: e.total ? Math.floor(((e.completed ?? 0) / e.total) * 100) : null })
        }
      }
      this.progress({ model, status: 'İndirildi', percent: 100, done: true })
    } catch (e) {
      const msg = (e as Error).name === 'AbortError' ? 'Vazgeçildi' : (e as Error).message
      this.progress({ model, status: 'Başarısız', percent: null, error: msg, done: true })
    } finally {
      this.aborts.delete(model)
    }
    return this.refresh()
  }

  cancel(model: string): void { this.aborts.get(model)?.abort() }

  async remove(model: string): Promise<OllamaState> {
    if (!MODEL_NAME.test(model)) throw new Error('Geçersiz model adı')
    const r = await this.f(`${this.host}/api/delete`, { method: 'DELETE', body: JSON.stringify({ model }) })
    if (!r.ok && r.status !== 404) throw new Error(`Silinemedi (Ollama HTTP ${r.status})`)
    this.s.pulls = this.s.pulls.filter((p) => p.model !== model)
    return this.refresh()
  }

  /**
   * Sunucudan gelen model isteğini (OpenAI biçimi) yerel Ollama'ya iletir; yanıt geldikçe onChunk'a verir.
   * Yalnız bu bilgisayarda yüklü bir model istenebilir.
   */
  async chat(body: string, onChunk: (data: string) => Promise<void>, signal: AbortSignal): Promise<void> {
    const req = JSON.parse(body) as { model?: unknown }
    if (typeof req.model !== 'string' || !MODEL_NAME.test(req.model)) throw new Error('Geçersiz model adı')
    if (!this.names().includes(req.model)) await this.refresh()
    if (!this.names().includes(req.model)) throw new Error(`"${req.model}" bu bilgisayarda yüklü değil`)
    let r: Response
    try {
      r = await this.f(`${this.host}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal })
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e
      throw new Error('Ollama çalışmıyor; bilgisayarda Ollama uygulamasını aç.')
    }
    if (!r.ok || !r.body) {
      const text = await r.text().catch(() => '')
      throw new Error(`Yerel model hata verdi (${r.status}): ${errorText(text)}`)
    }
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
      if (value) await onChunk(value)
    }
  }

  private progress(p: PullProgress): void {
    this.set({ pulls: [...this.s.pulls.filter((x) => x.model !== p.model), p] })
  }

  private set(p: Partial<OllamaState>): void {
    this.s = { ...this.s, ...p }
    this.d.onChange(this.state())
  }
}

/** Ollama hata gövdesi: {"error":"…"} ya da {"error":{"message":"…"}}; değilse düz metin. */
function errorText(text: string): string {
  try {
    const e = (JSON.parse(text) as { error?: unknown }).error
    if (typeof e === 'string') return e.slice(0, 300)
    if (e && typeof e === 'object' && typeof (e as { message?: unknown }).message === 'string') return (e as { message: string }).message.slice(0, 300)
  } catch { /* düz metin */ }
  return text.slice(0, 300)
}

function statusText(s: string): string {
  if (s.startsWith('pulling manifest')) return 'Bilgi alınıyor…'
  if (s.startsWith('pulling')) return 'İndiriliyor…'
  if (s.startsWith('verifying')) return 'Doğrulanıyor…'
  if (s.startsWith('writing') || s.startsWith('removing')) return 'Kaydediliyor…'
  if (s === 'success') return 'İndirildi'
  return s || 'Bekleniyor…'
}
