// Mesajlaşma ekranının durumu: sunucudan gelen olaylar ve henüz ulaşmamış mesajlar tek yerde birleşir.
import { roomById, type MessengerEvent, type MessengerJob, type MessengerMeeting, type MessengerMessage, type MessengerOverview, type MessengerPage, type MessengerThread, type Specialist } from '@setustu/shared'

/** Gönderilen ama sunucunun henüz yazmadığı mesaj. */
export interface Outgoing { id: string; text: string; failed: boolean }

export interface MessengerState {
  threads: MessengerThread[] | null
  meetings: MessengerMeeting[]
  jobs: MessengerJob[]
  specialists: Specialist[]
  /** Açılmış sohbetlerin yüklenen mesajları. */
  chats: Record<string, { messages: MessengerMessage[]; more: boolean }>
  outgoing: Record<string, Outgoing[]>
  /** Şefin o an yazdığı yanıt. */
  streams: Record<string, string>
}

export const EMPTY: MessengerState = { threads: null, meetings: [], jobs: [], specialists: [], chats: {}, outgoing: {}, streams: {} }

export type Action =
  | { type: 'overview'; data: MessengerOverview }
  | { type: 'page'; chief: string; data: MessengerPage; older: boolean }
  | { type: 'sending'; chief: string; id: string; text: string }
  | { type: 'send_failed'; chief: string; id: string }
  | { type: 'event'; event: MessengerEvent }

function merge(a: MessengerMessage[], b: MessengerMessage[]): MessengerMessage[] {
  const byId = new Map(a.map((m) => [m.id, m]))
  for (const m of b) byId.set(m.id, m)
  return [...byId.values()].sort((x, y) => x.seq - y.seq)
}

const without = (list: Outgoing[] | undefined, ids: Set<string>) => (list ?? []).filter((o) => !ids.has(o.id))

export function reduce(s: MessengerState, a: Action): MessengerState {
  const thread = (chief: string, f: (t: MessengerThread) => MessengerThread) => s.threads?.map((t) => (t.chief === chief ? f(t) : t)) ?? null
  switch (a.type) {
    case 'overview': {
      const typing = new Set(a.data.threads.filter((t) => t.typing).map((t) => t.chief))
      return { ...s, threads: a.data.threads, meetings: a.data.meetings, jobs: a.data.jobs, specialists: a.data.specialists, streams: Object.fromEntries(Object.entries(s.streams).filter(([c]) => typing.has(c))) }
    }
    case 'page': {
      const old = s.chats[a.chief]
      // Yeni sayfa eldekiyle kesişmiyorsa arada boşluk kalır: eskiler atılır, yukarı kaydırınca yeniden gelir.
      const joins = !!old && (a.older || !a.data.messages.length || (old.messages.at(-1)?.seq ?? 0) >= a.data.messages[0]!.seq - 1)
      const messages = joins ? merge(old.messages, a.data.messages) : a.data.messages
      return {
        ...s,
        chats: { ...s.chats, [a.chief]: { messages, more: a.older || !joins ? a.data.more : old.more } },
        outgoing: { ...s.outgoing, [a.chief]: without(s.outgoing[a.chief], new Set(a.data.messages.map((m) => m.id))) },
      }
    }
    case 'sending':
      return { ...s, outgoing: { ...s.outgoing, [a.chief]: [...without(s.outgoing[a.chief], new Set([a.id])), { id: a.id, text: a.text, failed: false }] } }
    case 'send_failed':
      return { ...s, outgoing: { ...s.outgoing, [a.chief]: (s.outgoing[a.chief] ?? []).map((o) => (o.id === a.id ? { ...o, failed: true } : o)) } }
    case 'event': return onEvent(s, a.event, thread)
  }
}

function onEvent(s: MessengerState, e: MessengerEvent, thread: (chief: string, f: (t: MessengerThread) => MessengerThread) => MessengerThread[] | null): MessengerState {
  switch (e.type) {
    case 'message': {
      const m = e.message
      const chat = s.chats[e.chief]
      const fresh = (s.threads?.find((t) => t.chief === e.chief)?.last?.seq ?? 0) < m.seq
      return {
        ...s,
        threads: thread(e.chief, (t) => ({
          ...t,
          last: fresh || t.last?.id === m.id ? m : t.last,
          unread: fresh && m.from !== 'user' ? t.unread + 1 : t.unread,
        })),
        ...(chat ? { chats: { ...s.chats, [e.chief]: { ...chat, messages: merge(chat.messages, [m]) } } } : {}),
        outgoing: { ...s.outgoing, [e.chief]: without(s.outgoing[e.chief], new Set([m.id])) },
        ...(m.from !== 'user' && (!roomById(e.chief) || m.from === roomById(e.chief)?.chief.id) ? { streams: { ...s.streams, [e.chief]: '' } } : {}),
      }
    }
    case 'typing':
      return { ...s, threads: thread(e.chief, (t) => ({ ...t, typing: e.on, who: e.on ? e.who : undefined })), streams: { ...s.streams, [e.chief]: '' } }
    case 'delta':
      return { ...s, streams: { ...s.streams, [e.chief]: (s.streams[e.chief] ?? '') + e.text } }
    case 'read': {
      const last = s.threads?.find((t) => t.chief === e.chief)?.last?.seq ?? 0
      return e.seq >= last ? { ...s, threads: thread(e.chief, (t) => ({ ...t, unread: 0 })) } : s
    }
    case 'cleared':
      return { ...s, threads: thread(e.chief, (t) => ({ ...t, last: null, unread: 0 })), chats: { ...s.chats, [e.chief]: { messages: [], more: false } } }
    case 'meeting': {
      const known = s.meetings.some((x) => x.id === e.meeting.id)
      return {
        ...s,
        meetings: known ? s.meetings.map((x) => (x.id === e.meeting.id ? e.meeting : x)) : [...s.meetings, e.meeting],
        threads: !s.threads || s.threads.some((t) => t.chief === e.meeting.id) ? s.threads : [...s.threads, { chief: e.meeting.id, last: null, unread: 0, typing: false }],
      }
    }
    case 'meeting_removed':
      return { ...s, meetings: s.meetings.filter((x) => x.id !== e.id), threads: s.threads?.filter((t) => t.chief !== e.id) ?? null }
    case 'job': {
      const known = s.jobs.some((j) => j.id === e.job.id)
      return { ...s, jobs: known ? s.jobs.map((j) => (j.id === e.job.id ? e.job : j)) : [e.job, ...s.jobs] }
    }
    case 'job_removed':
      return { ...s, jobs: s.jobs.filter((j) => j.id !== e.id) }
  }
}

/** Listede görünen tek satırlık özet; biçim işaretleri çıkarılır. */
export function preview(m: MessengerMessage): string {
  const text = m.text.replace(/```[\s\S]*?```/g, ' ').replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim()
  switch (m.kind) {
    case 'proposal': return `İş önerisi: ${m.title ?? text}`
    case 'memory': return `Hafızaya kaydedilsin mi: ${text}`
    case 'mail': return `${m.mail?.type === 'alert' ? 'Mail' : 'Yanıt taslağı'}: ${m.mail?.from ?? ''}, ${m.mail?.subject ?? ''}`
    case 'approval': return `Onayın gerekiyor: ${m.approval?.action ?? m.title ?? ''}`
    case 'specialist': return m.jobStatus === 'done' ? text : `İşini bitiremedi: ${text}`
    case 'handoff': return `İletilen istek: ${text}`
    case 'job': return `${m.jobStatus === 'done' ? 'İş bitti' : m.jobStatus === 'cancelled' ? 'İş durduruldu' : 'İş yarıda kaldı'}: ${m.title ?? text}`
    default: return m.from === 'user' ? `Sen: ${text}` : text
  }
}
