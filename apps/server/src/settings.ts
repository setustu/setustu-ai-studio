// Sunucu ayarları: ortam değişkenlerinden başlar, arayüzden değiştirilenler ayar dosyasına yazılır.
// Anahtar yalnız sunucuda kalır; istemciye yalnız "kayıtlı mı" bilgisi gider.
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { ConnectionTest, Settings, SettingsUpdate, Tier, TierModels } from '@setustu/shared'
import { gatewayClient, type ImageGenerator, type ModelClient } from '@setustu/agent'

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
}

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
    const { gatewayKey, ...rest } = this.current
    return {
      ...rest, models: { ...rest.models }, imageModel: rest.imageModel || DEFAULT_IMAGE_MODEL, hasKey: gatewayKey.length > 0,
      tokenBudget: rest.tokenBudget ?? DEFAULT_TOKEN_BUDGET,
    }
  }

  /** Değişikliği uygular ve dosyaya yazar (yalnız sahibi okuyabilir). */
  async update(u: SettingsUpdate): Promise<Settings> {
    this.current = merge(this.current, u)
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
    return this.public()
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

/** Her istekte güncel ayarlarla çalışan model istemcisi: ayar değişince yeniden başlatma gerekmez. */
export function settingsModel(store: SettingsStore, fetchImpl?: typeof fetch): ModelClient {
  return {
    chat(req) {
      const s = store.get()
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
