// Sunucudan gelen iş olaylarını arayüzün okuduğu duruma çevirir. Saf fonksiyon: aynı olaylar aynı görünümü verir.
import type { ApprovalRequest, JobEvent, JobStatus, PlanItem } from '@setustu/shared'

export type FeedItem =
  | { k: 'user'; id: number; text: string; at?: string; attachments?: AttachmentRef[] }
  | { k: 'say'; id: number; text: string; at?: string }
  | { k: 'tool'; id: number; tool: string; input: Record<string, unknown>; output?: string; hidden: boolean }
  | { k: 'file'; id: number; path: string; version: number; bytes: number }
  | { k: 'approval'; id: number; request: ApprovalRequest; decided?: 'approved' | 'rejected' }
  | { k: 'error'; id: number; message: string }
  | { k: 'ended'; id: number; status: 'failed' | 'cancelled' }
  | { k: 'memory'; id: number; added: string[]; removed: string[] }
  | { k: 'specialist'; id: number; name: string; state: 'started' | 'done' | 'failed'; text: string }
  | { k: 'compacted'; id: number; mode: 'clipped' | 'summarized'; before: number; after: number }

/** Mesaja eklenmiş dosya: iş klasöründeki yolu ve sürümü. */
export interface AttachmentRef { path: string; version: number }

export interface JobView {
  status: JobStatus | null
  feed: FeedItem[]
  plan: PlanItem[]
  /** Her çalıştırmanın maliyeti; null bilinmiyor demek. */
  runs: (number | null)[]
  /** Dosya olayı sayacı: çıktı listesini yenilemek için. */
  fileTick: number
  lastFile: { path: string; version: number } | null
  /** Ajanın açtığı sayfalar, açılış sırasıyla. */
  visits: BrowseVisit[]
  /** Ajanın terminalde çalıştırdığı komutlar. */
  commands: TerminalCommand[]
  /** Modelin şu an yazmakta olduğu yanıt; tam mesaj gelince boşalır. */
  draft: string
  /** ekler/ altındaki dosyaların son sürümü (mesajdaki ek etiketleri için). */
  attachVersions: Record<string, number>
  nextId: number
}

export type BrowseVisit = Omit<Extract<JobEvent, { type: 'browse' }>, 'type'> & { id: number }
export type TerminalCommand = Omit<Extract<JobEvent, { type: 'terminal' }>, 'type'> & { id: number }

export const EMPTY: JobView = { status: null, feed: [], plan: [], runs: [], fileTick: 0, lastFile: null, visits: [], commands: [], draft: '', attachVersions: {}, nextId: 0 }

const TERMINAL: JobStatus[] = ['done', 'failed', 'cancelled']
/** Akışta ayrıca gösterilen araçlar: plan kartı, dosya satırı, onay kartı ve uzman satırı bunları zaten anlatır. */
const HIDDEN_TOOLS = new Set(['update_plan', 'write_file', 'request_approval', 'ask_specialist'])

/** Akan taslağı bitiren olaylar: tam mesaj, araç çağrısı, durum, hata, onay. */
const ENDS_DRAFT = new Set<JobEvent['type']>(['message', 'tool_call', 'status', 'error', 'approval'])

export function reduce(prev: JobView, e: JobEvent): JobView {
  if (e.type === 'delta') return { ...prev, draft: prev.draft + e.text }
  const v = prev.draft && ENDS_DRAFT.has(e.type) ? { ...prev, draft: '' } : prev
  const id = v.nextId
  const add = (item: FeedItem): JobView => ({ ...v, feed: [...v.feed, item], nextId: id + 1 })
  switch (e.type) {
    case 'user_message': {
      const attachments = e.attachments?.map((path) => ({ path, version: v.attachVersions[path] ?? 1 }))
      return add({ k: 'user', id, text: e.content, ...(e.at ? { at: e.at } : {}), ...(attachments?.length ? { attachments } : {}) })
    }
    case 'message':
      if (e.role === 'assistant') return add({ k: 'say', id, text: e.content, ...(e.at ? { at: e.at } : {}) })
      return attachToolOutput(v, e.content)
    case 'tool_call': {
      const input = typeof e.input === 'object' && e.input !== null ? (e.input as Record<string, unknown>) : {}
      return add({ k: 'tool', id, tool: e.tool, input, hidden: HIDDEN_TOOLS.has(e.tool) })
    }
    case 'memory':
      return add({ k: 'memory', id, added: e.added, removed: e.removed })
    case 'compacted':
      return add({ k: 'compacted', id, mode: e.mode, before: e.before, after: e.after })
    case 'specialist':
      return add({ k: 'specialist', id, name: e.name, state: e.state, text: e.text })
    case 'plan':
      return { ...v, plan: e.items }
    case 'file':
      // Kullanıcının eklediği dosya akışta ayrı satır olmaz ve çıktı panelinde kendiliğinden açılmaz; mesajda etiket olarak görünür.
      if (e.path.startsWith('ekler/')) return { ...v, fileTick: v.fileTick + 1, attachVersions: { ...v.attachVersions, [e.path]: e.version } }
      return { ...add({ k: 'file', id, path: e.path, version: e.version, bytes: e.bytes }), fileTick: v.fileTick + 1, lastFile: { path: e.path, version: e.version } }
    case 'approval':
      return add({ k: 'approval', id, request: e.request })
    case 'usage': {
      const runs = v.runs.length ? [...v.runs] : [0]
      runs[runs.length - 1] = e.usage.costUsd
      return { ...v, runs }
    }
    case 'error':
      return add({ k: 'error', id, message: e.message })
    case 'browse': {
      const { type: _t, ...rest } = e
      return { ...v, visits: [...v.visits, { ...rest, id }], nextId: id + 1 }
    }
    case 'terminal': {
      const { type: _t, ...rest } = e
      return { ...v, commands: [...v.commands, { ...rest, id }], nextId: id + 1 }
    }
    case 'status': {
      // Onaydan dönüş (needs_approval → running) aynı çalıştırmadır; diğer her running yeni çalıştırma.
      const startsRun = e.status === 'running' && (v.status === null || v.status === 'queued' || TERMINAL.includes(v.status))
      let next: JobView = { ...v, status: e.status, runs: startsRun ? [...v.runs, 0] : v.runs }
      if (e.status === 'failed' || e.status === 'cancelled') {
        next = { ...next, feed: [...next.feed, { k: 'ended', id, status: e.status }], nextId: id + 1 }
        next = { ...next, plan: next.plan.map((p) => (p.status === 'in_progress' ? { ...p, status: 'pending' } : p)) }
      }
      return next
    }
  }
}

function attachToolOutput(v: JobView, output: string): JobView {
  const feed = [...v.feed]
  for (let i = feed.length - 1; i >= 0; i--) {
    const it = feed[i]!
    if (it.k === 'tool' && it.output === undefined) {
      feed[i] = { ...it, output }
      if (it.tool === 'request_approval') decideLastApproval(feed, output.startsWith('ONAYLANDI') ? 'approved' : 'rejected')
      return { ...v, feed }
    }
  }
  // tool_call olayı olmadan gelen çıktı (ör. geçersiz girdi): ayrı satır olarak göster.
  return { ...v, feed: [...feed, { k: 'tool', id: v.nextId, tool: 'araç', input: {}, output, hidden: false }], nextId: v.nextId + 1 }
}

function decideLastApproval(feed: FeedItem[], decided: 'approved' | 'rejected') {
  for (let i = feed.length - 1; i >= 0; i--) {
    const it = feed[i]!
    if (it.k === 'approval' && !it.decided) { feed[i] = { ...it, decided }; return }
  }
}

export function totalCost(runs: (number | null)[]): number | null {
  if (runs.some((r) => r === null)) return null
  return (runs as number[]).reduce((a, b) => a + b, 0)
}

export function pendingApproval(v: JobView): ApprovalRequest | null {
  if (v.status !== 'needs_approval') return null
  for (let i = v.feed.length - 1; i >= 0; i--) {
    const it = v.feed[i]!
    if (it.k === 'approval') return it.decided ? null : it.request
  }
  return null
}

/** Araç çağrısı için okunur başlık ve sonuç tonu. */
export function describeTool(it: Extract<FeedItem, { k: 'tool' }>): { title: string; tone: 'ok' | 'warn' | 'error' | null } {
  const s = (k: string) => (typeof it.input[k] === 'string' ? (it.input[k] as string) : '')
  const out = it.output
  const failed = out?.startsWith('HATA') ?? false
  switch (it.tool) {
    case 'load_skill':
      return { title: failed ? `${s('name')} skill'i yüklenemedi` : `${s('name')} skill'i yüklendi`, tone: failed ? 'error' : null }
    case 'read_file':
      return { title: `${s('path')} okundu`, tone: failed ? 'error' : null }
    case 'open_url': {
      let host = s('url')
      try { host = new URL(host).host } catch { /* ham adres */ }
      return { title: failed ? `${host} açılamadı` : `${host} sayfası açıldı`, tone: failed ? 'error' : null }
    }
    case 'run_command': {
      const code = out?.match(/^çıkış kodu: (-?\d+)/)?.[1]
      const cmd = s('command').split('\n')[0]!.slice(0, 60)
      const tone = failed ? 'error' : code === undefined ? null : code === '0' ? 'ok' : 'warn'
      return { title: `$ ${cmd}${code !== undefined && code !== '0' ? ` (çıkış ${code})` : ''}`, tone }
    }
    case 'run_script': {
      const code = out?.match(/^çıkış kodu: (-?\d+)/)?.[1]
      const tone = failed ? 'error' : code === undefined ? null : code === '0' ? 'ok' : 'warn'
      return { title: `${s('script') || 'betik'} çalıştı${code !== undefined && code !== '0' ? ` (çıkış ${code})` : ''}`, tone }
    }
    default:
      return { title: it.tool, tone: failed ? 'error' : null }
  }
}

/** Son betik sonucu: çıktı panelinde denetim rozeti için. */
export function lastScript(v: JobView): { script: string; ok: boolean; summary: string } | null {
  for (let i = v.feed.length - 1; i >= 0; i--) {
    const it = v.feed[i]!
    if (it.k === 'tool' && it.tool === 'run_script' && it.output) {
      const code = it.output.match(/^çıkış kodu: (-?\d+)/)?.[1]
      const stdout = it.output.split('--- stdout ---\n')[1]?.split('\n--- stderr ---')[0]?.trim() ?? ''
      return {
        script: typeof it.input.script === 'string' ? it.input.script : 'betik',
        ok: code === '0',
        summary: stdout.split('\n').find((l) => l.trim()) ?? (it.output.startsWith('HATA') ? it.output : ''),
      }
    }
  }
  return null
}
