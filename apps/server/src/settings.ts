// Sunucu ayarları: ortam değişkenlerinden başlar, arayüzden değiştirilenler ayar dosyasına yazılır.
// Anahtar yalnız sunucuda kalır; istemciye yalnız "kayıtlı mı" bilgisi gider.
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { ConnectionTest, MailSettings, MailUpdate, OpenrouterModel, Settings, SettingsUpdate, Tier, TierModels } from '@setustu/shared'
import { gatewayClient, type ImageGenerator, type ModelClient } from '@setustu/agent'
import type { SmtpSettings } from './mail/mailer.ts'

export const DEFAULT_IMAGE_MODEL = 'chatgpt'
/** Çalıştırma başına varsayılan token tavanı: uzun bir ajan işine yeter, kontrolden çıkan döngüyü durdurur. */
export const DEFAULT_TOKEN_BUDGET = 2_000_000

export interface ServerSettings {
  gatewayUrl: string
  gatewayKey: string
  models: TierModels
  budgetUsd: number
  /** Yoksa DEFAULT_TOKEN_BUDGET. */
  tokenBudget?: number
  maxSteps: number
  /** Yoksa DEFAULT_IMAGE_MODEL. */
  imageModel?: string
  /** OpenRouter anahtarı; yalnız sunucuda kalır. */
  openrouterKey?: string
  openrouterModels?: string[]
  /** E-posta hesabı; yalnız yöneticiye ve şifresiz gösterilir. */
  smtp?: SmtpSettings
  /** Gözcünün sorun bildirdiği adres; yalnız yöneticiye gösterilir. */
  alertTo?: string
}

export const OPENROUTER_PREFIX = 'openrouter/'
export const OPENROUTER_API = 'https://openrouter.ai/api/v1'
/** İstemi saklayan veya eğitimde kullanan sağlayıcılara gönderilmez. */
const OPENROUTER_EXTRA = { provider: { data_collection: 'deny' } }

export class SettingsStore {
  private current: ServerSettings
  private readonly file: string | undefined
  private writes: Promise<void> = Promise.resolve()

  constructor(initial: ServerSettings, file?: string) {
    this.current = initial
    this.file = file
  }

  /** Ayar dosyası varsa ortam değerlerinin üstüne yazar. Bozuk dosya yok sayılmaz: hata fırlatır. */
  static async load(defaults: ServerSettings, file?: string): Promise<SettingsStore> {
    const store = new SettingsStore(defaults, file)
    if (!file) return store
    let raw: string
    try { raw = await readFile(file, 'utf8') } catch { return store }
    const saved = JSON.parse(raw) as Partial<ServerSettings>
    store.current = merge(defaults, saved)
    return store
  }

  get(): ServerSettings { return this.current }

  /** İstemciye giden hali: anahtar yok. */
  public(): Settings {
    const { gatewayKey, openrouterKey, openrouterModels, smtp: _smtp, alertTo: _alertTo, ...rest } = this.current
    return {
      ...rest, models: { ...rest.models }, imageModel: rest.imageModel || DEFAULT_IMAGE_MODEL, hasKey: gatewayKey.length > 0,
      tokenBudget: rest.tokenBudget ?? DEFAULT_TOKEN_BUDGET,
      hasOpenrouterKey: !!openrouterKey, openrouterModels: [...(openrouterModels ?? [])],
    }
  }

  /** Değişikliği uygular ve dosyaya yazar (yalnız sahibi okuyabilir). */
  async update(u: SettingsUpdate): Promise<Settings> {
    this.current = merge(this.current, u)
    await this.persist()
    return this.public()
  }

  mail(): Omit<MailSettings, 'alertError'> {
    const { pass, ...rest } = this.current.smtp ?? { host: '', port: 465, user: '', pass: '', fromName: 'Setüstü AI Studio', fromAddress: '' }
    return { ...rest, hasPass: !!pass, alertTo: this.current.alertTo ?? '' }
  }
  async updateAlerts(to: string): Promise<void> {
    this.current = merge(this.current, { alertTo: to })
    await this.persist()
  }
  /** Sorun varsa metnini döner. Kayıtlı şifre yalnız kaydedildiği sunucuya ve kullanıcıya gider. */
  async updateMail(u: MailUpdate): Promise<string | null> {
    const old = this.current.smtp
    const same = !!old && old.host === u.host && old.user === u.user
    const pass = u.pass || (same ? old.pass : '')
    if (u.user && !pass) return old && !same ? 'Sunucu ya da kullanıcı adı değişti; şifreyi yeniden yazın.' : 'Şifreyi yazın.'
    this.current = merge(this.current, { smtp: { ...u, pass } })
    await this.persist()
    return null
  }

  private async persist(): Promise<void> {
    const file = this.file
    if (file) {
      const data = JSON.stringify(this.current, null, 2)
      this.writes = this.writes.then(async () => {
        await mkdir(dirname(file), { recursive: true })
        const tmp = `${file}.tmp`
        await writeFile(tmp, data, { mode: 0o600 })
        await chmod(tmp, 0o600)
        await rename(tmp, file)
      })
      await this.writes
    }
  }
}

type Patch = { [K in keyof Omit<ServerSettings, 'models'>]?: ServerSettings[K] | undefined } & { models?: { [T in keyof TierModels]?: string | undefined } | undefined }

/** Tanımsız alanlar mevcut değeri korur. */
export function merge(base: ServerSettings, u: Patch): ServerSettings {
  const m = u.models ?? {}
  return {
    gatewayUrl: u.gatewayUrl ?? base.gatewayUrl,
    gatewayKey: u.gatewayKey ?? base.gatewayKey,
    models: { e: m.e ?? base.models.e, d: m.d ?? base.models.d, g: m.g ?? base.models.g },
    budgetUsd: u.budgetUsd ?? base.budgetUsd,
    ...((u.tokenBudget ?? base.tokenBudget) ? { tokenBudget: (u.tokenBudget ?? base.tokenBudget)! } : {}),
    maxSteps: u.maxSteps ?? base.maxSteps,
    ...((u.imageModel ?? base.imageModel) ? { imageModel: (u.imageModel ?? base.imageModel)! } : {}),
    ...((u.openrouterKey ?? base.openrouterKey) ? { openrouterKey: (u.openrouterKey ?? base.openrouterKey)! } : {}),
    ...((u.openrouterModels ?? base.openrouterModels)?.length ? { openrouterModels: [...new Set(u.openrouterModels ?? base.openrouterModels)] } : {}),
    ...((u.smtp ?? base.smtp) ? { smtp: (u.smtp ?? base.smtp)! } : {}),
    ...((u.alertTo ?? base.alertTo) ? { alertTo: (u.alertTo ?? base.alertTo)! } : {}),
  }
}

/** Görseli Gateway'in /images/generations adresinden üretir (her çağrıda güncel ayarlarla). */
export function settingsImages(store: SettingsStore, fetchImpl: typeof fetch = fetch): ImageGenerator {
  return async (job, signal) => {
    const s = store.get()
    const res = await fetchImpl(`${s.gatewayUrl.replace(/\/$/, '')}/images/generations`, {
      method: 'POST',
      signal: signal ?? AbortSignal.timeout(330_000),
      headers: { authorization: `Bearer ${s.gatewayKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: s.imageModel || DEFAULT_IMAGE_MODEL, prompt: job.prompt, background: job.background, output_format: job.format, size: job.size }),
    })
    const text = await res.text()
    if (!res.ok) throw new Error(`Görsel üretilemedi (HTTP ${res.status}): ${gatewayMessage(text) ?? text.slice(0, 200)}`)
    const data = JSON.parse(text) as { data?: Array<{ b64_json?: string }>; warning?: string }
    const b64 = data.data?.[0]?.b64_json
    if (!b64) throw new Error('Gateway görsel döndürmedi')
    return { bytes: Buffer.from(b64, 'base64'), ...(data.warning ? { warning: data.warning } : {}) }
  }
}

const tierModels = (m: TierModels): Partial<Record<Tier, string>> =>
  Object.fromEntries((Object.entries(m) as [Tier, string][]).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()]))

/** Her istekte güncel ayarlarla çalışan model istemcisi: ayar değişince yeniden başlatma gerekmez.
 *  openrouter/ ile başlayan model (iş modeli ya da katmana atanmış) ağ geçidine değil doğrudan OpenRouter'a gider. */
export function settingsModel(store: SettingsStore, fetchImpl?: typeof fetch): ModelClient {
  return {
    chat(req) {
      const s = store.get()
      const name = req.model || tierModels(s.models)[req.tier]
      if (name?.startsWith(OPENROUTER_PREFIX)) {
        if (!s.openrouterKey) return Promise.reject(new Error('OpenRouter anahtarı girilmedi: Ayarlar > OpenRouter'))
        return gatewayClient({ baseUrl: OPENROUTER_API, apiKey: s.openrouterKey, extra: OPENROUTER_EXTRA, ...(fetchImpl ? { fetchImpl } : {}) })
          .chat({ ...req, model: name.slice(OPENROUTER_PREFIX.length) })
      }
      return gatewayClient({ baseUrl: s.gatewayUrl, apiKey: s.gatewayKey, models: tierModels(s.models), ...(fetchImpl ? { fetchImpl } : {}) }).chat(req)
    },
  }
}

/**
 * Ağ geçidini dener: model listesi ve araç çağrısı desteği.
 * Araç denemesi kısa bir model isteği gönderir; listede model yoksa atlanır.
 */
export async function testConnection(s: ServerSettings, fetchImpl: typeof fetch = fetch): Promise<ConnectionTest> {
  const base = s.gatewayUrl.replace(/\/$/, '')
  const headers = { authorization: `Bearer ${s.gatewayKey}`, 'content-type': 'application/json' }
  const timeout = () => AbortSignal.timeout(20_000)
  let res: Response
  try {
    res = await fetchImpl(`${base}/models`, { headers, signal: timeout() })
  } catch (e) {
    return { ok: false, status: null, models: [], tools: 'unknown', message: `Ağ geçidine ulaşılamadı: ${(e as Error).message}` }
  }
  const text = await res.text()
  if (!res.ok) return { ok: false, status: res.status, models: [], tools: 'unknown', message: gatewayMessage(text) ?? `HTTP ${res.status}` }
  let models: string[] = []
  try { models = ((JSON.parse(text) as { data?: { id?: unknown }[] }).data ?? []).map((m) => String(m.id)).filter(Boolean) } catch { /* liste yok */ }

  const probe = s.models.d.trim() || models[0]
  if (!probe) return { ok: true, status: res.status, models, tools: 'unknown', message: 'Bağlantı kuruldu; araç desteği denenemedi (model yok).' }
  try {
    const r = await fetchImpl(`${base}/chat/completions`, {
      method: 'POST', headers, signal: timeout(),
      body: JSON.stringify({
        model: probe,
        max_tokens: 64,
        messages: [{ role: 'user', content: 'ping aracını çağır.' }],
        tools: [{ type: 'function', function: { name: 'ping', description: 'Bağlantı denemesi', parameters: { type: 'object', properties: {} } } }],
      }),
    })
    const body = await r.text()
    if (r.ok) return { ok: true, status: res.status, models, tools: 'supported', message: `Bağlantı kuruldu; ${probe} araç çağrısını kabul ediyor.` }
    if (r.status === 400) return { ok: true, status: res.status, models, tools: 'unsupported', message: `Bağlantı kuruldu, ama ağ geçidi araçlı isteği reddetti: ${gatewayMessage(body) ?? 'HTTP 400'}` }
    return { ok: true, status: res.status, models, tools: 'unknown', message: `Bağlantı kuruldu; araç denemesi HTTP ${r.status} döndü.` }
  } catch (e) {
    return { ok: true, status: res.status, models, tools: 'unknown', message: `Bağlantı kuruldu; araç denemesi yarıda kaldı: ${(e as Error).message}` }
  }
}

function gatewayMessage(body: string): string | null {
  try {
    const m = (JSON.parse(body) as { error?: { message?: unknown } }).error?.message
    return typeof m === 'string' ? m.slice(0, 300) : null
  } catch { return null }
}

/**
 * OpenRouter'ın herkese açık model kataloğu (anahtar gerekmez). Ücretsizler önce, sonra giriş+çıkış fiyatına göre
 * ucuzdan pahalıya sıralanır; fiyat arayüze gönderilmez. Yalnız metin girişi kabul eden sohbet modelleri listelenir.
 */
export async function openrouterCatalog(fetchImpl: typeof fetch = fetch): Promise<OpenrouterModel[]> {
  const res = await fetchImpl(`${OPENROUTER_API}/models`, { redirect: 'error', signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`OpenRouter model listesi alınamadı (HTTP ${res.status})`)
  const data = (await res.json()) as { data?: Array<Record<string, unknown>> }
  const rows = (data.data ?? []).flatMap((m) => {
    const id = typeof m.id === 'string' ? m.id : ''
    // :batch sürümleri yalnız toplu iş içindir; canlı sohbette çalışmaz.
    if (!/^[\w.:@-]+\/[\w.:@/-]+$/.test(id) || id.length > 180 || id.endsWith(':batch')) return []
    const arch = (m.architecture ?? {}) as { input_modalities?: unknown; output_modalities?: unknown }
    const ins = Array.isArray(arch.input_modalities) ? arch.input_modalities : ['text']
    const outs = Array.isArray(arch.output_modalities) ? arch.output_modalities : ['text']
    if (!ins.includes('text') || !outs.includes('text')) return []
    const p = (m.pricing ?? {}) as { prompt?: unknown; completion?: unknown }
    const price = Number(p.prompt) + Number(p.completion)
    if (!Number.isFinite(price) || price < 0) return []
    const params = Array.isArray(m.supported_parameters) ? m.supported_parameters : []
    return [{
      id: OPENROUTER_PREFIX + id,
      name: typeof m.name === 'string' ? m.name.slice(0, 120) : id,
      context: typeof m.context_length === 'number' ? m.context_length : null,
      tools: params.includes('tools'),
      free: price === 0,
      price,
    }]
  })
  rows.sort((a, b) => a.price - b.price || a.id.localeCompare(b.id))
  return rows.map(({ price: _p, ...m }) => m)
}
