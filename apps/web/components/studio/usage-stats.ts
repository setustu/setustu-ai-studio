// Kullanım özetleri: işler listesinden hesaplanır. Saf fonksiyonlar; maliyet bilerek yok (yalnız iç kullanım).
import type { Job, Tier } from '@setustu/shared'

export const tokens = (j: Job) => j.usage.promptTokens + j.usage.completionTokens

export interface UsageSummary {
  jobs: number
  chat: number
  work: number
  tokens: number
  promptTokens: number
  completionTokens: number
  /** Biten işlerden tamamlananların oranı (0–1); biten iş yoksa null. */
  successRate: number | null
  waiting: number
  /** Eskiden yeniye, her gün için iş sayısı. */
  days: { date: string; chat: number; work: number }[]
  byTier: Record<Tier, { jobs: number; tokens: number }>
  byProject: Map<string | null, { jobs: number; tokens: number }>
}

/** Yerel saate göre YYYY-AA-GG. */
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function summarize(list: Job[], now = new Date(), dayCount = 14): UsageSummary {
  const days = new Map<string, { chat: number; work: number }>()
  for (let i = dayCount - 1; i >= 0; i--) {
    const d = new Date(now); d.setDate(d.getDate() - i)
    days.set(dayKey(d), { chat: 0, work: 0 })
  }
  const byTier: UsageSummary['byTier'] = { e: { jobs: 0, tokens: 0 }, d: { jobs: 0, tokens: 0 }, g: { jobs: 0, tokens: 0 } }
  const byProject: UsageSummary['byProject'] = new Map()
  let chat = 0, promptTokens = 0, completionTokens = 0, done = 0, ended = 0, waiting = 0
  for (const j of list) {
    if (j.mode === 'chat') chat++
    promptTokens += j.usage.promptTokens
    completionTokens += j.usage.completionTokens
    if (j.status === 'done') done++
    if (j.status === 'done' || j.status === 'failed' || j.status === 'cancelled') ended++
    if (j.status === 'needs_approval') waiting++
    const day = days.get(dayKey(new Date(j.createdAt)))
    if (day) day[j.mode]++
    byTier[j.tier].jobs++
    byTier[j.tier].tokens += tokens(j)
    const p = byProject.get(j.projectId) ?? { jobs: 0, tokens: 0 }
    byProject.set(j.projectId, { jobs: p.jobs + 1, tokens: p.tokens + tokens(j) })
  }
  return {
    jobs: list.length, chat, work: list.length - chat,
    tokens: promptTokens + completionTokens, promptTokens, completionTokens,
    successRate: ended ? done / ended : null, waiting,
    days: [...days].map(([date, v]) => ({ date, ...v })),
    byTier, byProject,
  }
}

const nf = new Intl.NumberFormat('tr-TR')
/** 1.234 · 12,3 B · 4,5 Mn */
export function compact(n: number): string {
  if (n < 10_000) return nf.format(n)
  if (n < 1_000_000) return `${(n / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} B`
  return `${(n / 1_000_000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} Mn`
}
