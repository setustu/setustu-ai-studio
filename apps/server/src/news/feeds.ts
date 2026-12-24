// Kaynak tarayıcı: RSS/Atom akışlarını ve duyuru sayfalarını okur. Model kullanmaz.
// robots.txt'ye uyar; yapay zekâ botlarına kapalı sitelerden yalnız akıştaki başlık ve bağlantı alınır, sayfaları açılmaz.
import { downloadFile } from '@setustu/agent'
import type { NewsSource } from './sources.ts'

export interface FeedItem { key: string; title: string; url: string; summary: string; /** ISO; akışta yoksa null */ date: string | null; source: string; topic: NewsSource['topic'] }
export type Download = (url: string) => Promise<Uint8Array>

const MAX_FEED = 8_000_000
export const download: Download = (url) => downloadFile(url, { maxBytes: MAX_FEED, timeoutMs: 20_000 })

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', mdash: '—', ndash: '–' }
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
})
const clean = (s: string) => decode(decode(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
const tag = (xml: string, name: string) => new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml)?.[1] ?? ''

const host = (u: URL) => u.hostname.replace(/^www\./, '').toLowerCase()
/** Sitedeki sourceKey ile aynı kural: izleme parametresi, www ve sondaki / farkı tek anahtara iner. */
export function newsKey(raw: string): string {
  const u = new URL(raw)
  const q = new URLSearchParams([...u.searchParams].filter(([k]) => !/^(utm_|fbclid|gclid|ref$|ref_|source$|mc_)/i.test(k)).sort(([a], [b]) => a.localeCompare(b))).toString()
  return `${host(u)}${u.pathname.replace(/\/+$/, '')}${q ? `?${q}` : ''}`.slice(0, 1000)
}

export function parseFeed(xml: string, s: NewsSource): FeedItem[] {
  const out: FeedItem[] = []
  for (const [, , body] of xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)) {
    const links = [...body!.matchAll(/<link\b([^>]*)\/?>/gi)].map((m) => m[1]!)
    const atom = links.find((a) => /rel=["']alternate["']/i.test(a)) ?? links.find((a) => /href=/i.test(a) && !/rel=/i.test(a))
    const href = clean(tag(body!, 'link')) || decode(/href=["']([^"']+)["']/i.exec(atom ?? '')?.[1] ?? '') || clean(tag(body!, 'guid'))
    const title = clean(tag(body!, 'title')).slice(0, 300)
    let url: URL
    try { url = new URL(href, s.url) } catch { continue }
    if (!title || !/^https?:$/.test(url.protocol)) continue
    const at = Date.parse(clean(tag(body!, 'pubDate') || tag(body!, 'published') || tag(body!, 'updated') || tag(body!, 'dc:date')))
    out.push({
      key: newsKey(url.href), title, url: url.href, source: s.name, topic: s.topic, date: Number.isFinite(at) ? new Date(at).toISOString() : null,
      summary: clean(tag(body!, 'description') || tag(body!, 'summary')).slice(0, 300),
    })
  }
  return out
}

/** Akışı olmayan duyuru sayfası: aynı bölümün altındaki bağlantılar. Tarih yoktur; yenilik önceki taramayla karşılaştırılarak anlaşılır. */
export function parsePage(html: string, s: NewsSource): FeedItem[] {
  const base = new URL(s.url)
  const section = base.pathname.split('/').filter(Boolean).pop()!
  const out = new Map<string, FeedItem>()
  for (const [, href, text] of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let u: URL
    try { u = new URL(decode(href!), base) } catch { continue }
    const parts = u.pathname.split('/').filter(Boolean)
    if (host(u) !== host(base) || parts.at(-2) !== section) continue
    const key = newsKey(u.href)
    const title = clean(text!).slice(0, 200) || parts.at(-1)!.replaceAll('-', ' ')
    if ((out.get(key)?.title.length ?? 0) < title.length) out.set(key, { key, title, url: u.href, summary: '', date: null, source: s.name, topic: s.topic })
  }
  return [...out.values()]
}

const AI = /\b(A\.?I\.?|artificial intelligence|machine learning|LLMs?|chatbots?|GPT|ChatGPT|OpenAI|Anthropic|Claude|Gemini|DeepMind|Copilot|Llama|Mistral|DeepSeek|Qwen|Kimi|Grok|xAI|Midjourney|Sora|Nvidia|deepfakes?|generative|AGI|neural)\b/i

export interface Harvest { items: FeedItem[]; errors: Record<string, string>; /** Sayfa kaynaklarında ilk taramada görülenler: haber sayılmaz. */ baseline: string[] }

/**
 * Bütün kaynakları okur. seen: daha önce işlenen anahtarlar; known: sayfa kaynağı daha önce tarandı mı.
 * maxAge: akıştaki kaydın en büyük yaşı.
 */
export async function harvest(sources: readonly NewsSource[], o: { get?: Download; now: number; maxAgeMs: number; seen: (key: string) => boolean; known: (source: string) => boolean }): Promise<Harvest> {
  const get = o.get ?? download
  const errors: Record<string, string> = {}
  const baseline: string[] = []
  const byKey = new Map<string, FeedItem>()
  await Promise.all(sources.map(async (s) => {
    try {
      const body = new TextDecoder().decode(await get(s.url))
      const found = s.kind === 'rss' ? parseFeed(body, s) : parsePage(body, s)
      if (!found.length) throw new Error('Kayıt bulunamadı; adres ya da biçim değişmiş olabilir')
      if (s.kind === 'page' && !o.known(s.name)) { baseline.push(...found.map((f) => f.key)); return }
      for (const f of found) {
        if (o.seen(f.key) || byKey.has(f.key)) continue
        if (s.kind === 'rss' && !f.date) continue
        if (f.date && (o.now - Date.parse(f.date) > o.maxAgeMs || Date.parse(f.date) > o.now + 86_400_000)) continue
        if (s.filter && !AI.test(`${f.title} ${f.summary}`)) continue
        byKey.set(f.key, f)
      }
    } catch (e) { errors[s.name] = (e as Error).message.slice(0, 200) }
  }))
  return { items: [...byKey.values()].sort((a, b) => (b.date ?? '9').localeCompare(a.date ?? '9')), errors, baseline }
}

// ——— robots.txt ———
interface Rule { allow: boolean; path: string }
/** Botun kuralları; kendine ait grup yoksa * grubu geçerlidir. */
export function robotsRules(txt: string, agent: string): Rule[] {
  const groups = new Map<string, Rule[]>()
  let agents: string[] = []
  let open = false
  for (const raw of txt.split(/\r?\n/)) {
    const m = /^\s*([a-z-]+)\s*:\s*(.*?)\s*(?:#.*)?$/i.exec(raw)
    if (!m) continue
    const k = m[1]!.toLowerCase()
    const v = m[2]!
    if (k === 'user-agent') {
      if (!open) agents = []
      open = true
      agents.push(v.toLowerCase())
      if (!groups.has(v.toLowerCase())) groups.set(v.toLowerCase(), [])
    } else if (k === 'allow' || k === 'disallow') {
      open = false
      if (v) for (const a of agents) groups.get(a)!.push({ allow: k === 'allow', path: v })
    }
  }
  return groups.get(agent.toLowerCase()) ?? groups.get('*') ?? []
}
export function robotsAllow(rules: Rule[], path: string): boolean {
  let best: Rule | undefined
  for (const r of rules) {
    const re = new RegExp('^' + r.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'))
    if (re.test(path) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r
  }
  return best?.allow ?? true
}

/** Metni bir modele verildiği için bizim adımızın yanında bilinen yapay zekâ botlarının kuralı da sayılır. */
const BOTS = ['SetustuStudio', 'ClaudeBot', 'GPTBot']
export class Robots {
  private readonly cache = new Map<string, Promise<string | null>>()
  private readonly get: Download
  constructor(get: Download = download) { this.get = get }
  async allowed(raw: string): Promise<boolean> {
    const u = new URL(raw)
    let txt = this.cache.get(u.origin)
    if (!txt) {
      // Dosya yoksa (4xx) her yer açıktır; siteye ulaşılamıyorsa kapalı sayılır.
      txt = this.get(`${u.origin}/robots.txt`).then((b) => new TextDecoder().decode(b), (e: Error) => (/HTTP 4\d\d/.test(e.message) ? '' : null))
      this.cache.set(u.origin, txt)
    }
    const t = await txt
    return t !== null && BOTS.every((b) => robotsAllow(robotsRules(t, b), u.pathname + u.search))
  }
}
