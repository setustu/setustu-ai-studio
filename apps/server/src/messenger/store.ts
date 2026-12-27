// Mesajlaşma deposu. Her kullanıcı kendi klasöründe: <dir>/<kullanıcı özeti>/state.json, <sohbet>.jsonl, <sohbet>.history.json.
// Sohbet kimliği şefin kimliği, departman sohbeti ya da toplantıdır (findRoom, packages/shared/src/messenger.ts).
// Mesaj satırları yalnız eklenir; değişen mesaj aynı kimlikle yeniden yazılır, okurken sonuncusu geçerlidir.
import { createHash, randomUUID } from 'node:crypto'
import { appendFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { findRoom, MessengerJob, MessengerMeeting, MessengerMessage, MessengerReminder, z } from '@setustu/shared'
import type { ChatMessage } from '@setustu/agent'

const State = z.object({
  owner: z.string(),
  /** Şef başına: kullanıcının okuduğu ve şefin yanıtladığı son sıra. */
  read: z.record(z.string(), z.number()).default({}),
  answered: z.record(z.string(), z.number()).default({}),
  /** Şefin henüz görmediği Studio kayıtları (iş bitti, öneri başlatıldı); sonraki yanıtta modele verilir. */
  notes: z.record(z.string(), z.array(z.string())).default({}),
  jobs: MessengerJob.array().default([]),
  reminders: MessengerReminder.array().default([]),
  meetings: MessengerMeeting.array().default([]),
})
type State = z.infer<typeof State>

/** Bir kullanıcının sohbetleri; tamamı bellekte durur. */
export interface Box {
  state: State
  messages: Map<string, MessengerMessage[]>
  histories: Map<string, ChatMessage[]>
}

const MAX_JOBS = 200

export class MessengerStore {
  private readonly boxes = new Map<string, Box>()
  private readonly dir: string | undefined
  /** Bütün yazımlar tek sırada: satır sırası bozulmaz, eski durum yenisinin üstüne yazılmaz. */
  private writes: Promise<void> = Promise.resolve()

  private constructor(dir: string | undefined) { this.dir = dir }

  static memory(): MessengerStore { return new MessengerStore(undefined) }

  static async load(dir: string): Promise<MessengerStore> {
    const s = new MessengerStore(dir)
    const names = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const n of names) {
      if (!n.isDirectory()) continue
      const at = join(dir, n.name)
      let state: State
      try { state = State.parse(JSON.parse(await readFile(join(at, 'state.json'), 'utf8'))) } catch (e) {
        // Başka kullanıcıların sohbetleri açılsın; dosyaya dokunulmaz ki elle kurtarılabilsin.
        console.error(`Mesajlaşma durumu okunamadı (${n.name}):`, (e as Error).message)
        continue
      }
      const box: Box = { state, messages: new Map(), histories: new Map() }
      for (const f of await readdir(at)) {
        const chief = /^([a-z0-9-]+)\.jsonl$/.exec(f)?.[1]
        if (!chief || !findRoom(chief, state.meetings)) continue
        box.messages.set(chief, parseLines(await readFile(join(at, f), 'utf8')))
        const raw = await readFile(join(at, `${chief}.history.json`), 'utf8').catch(() => null)
        if (raw) try { box.histories.set(chief, JSON.parse(raw) as ChatMessage[]) } catch { /* bozuk geçmiş: model konuşmaya baştan başlar */ }
      }
      s.boxes.set(state.owner, box)
    }
    return s
  }

  all(): Box[] { return [...this.boxes.values()] }

  box(owner: string): Box {
    let b = this.boxes.get(owner)
    if (!b) {
      b = { state: State.parse({ owner }), messages: new Map(), histories: new Map() }
      this.boxes.set(owner, b)
    }
    return b
  }

  messages(owner: string, chief: string): MessengerMessage[] { return this.box(owner).messages.get(chief) ?? [] }

  append(owner: string, chief: string, m: Omit<MessengerMessage, 'id' | 'seq' | 'at'> & { id?: string }): MessengerMessage {
    const box = this.box(owner)
    const list = box.messages.get(chief) ?? []
    const full: MessengerMessage = { ...m, id: m.id ?? randomUUID(), seq: (list.at(-1)?.seq ?? 0) + 1, at: new Date().toISOString() }
    box.messages.set(chief, [...list, full])
    this.line(owner, chief, full)
    return full
  }

  patch(owner: string, chief: string, id: string, p: Partial<Pick<MessengerMessage, 'state' | 'jobId' | 'mail'>>): MessengerMessage | undefined {
    const list = this.messages(owner, chief)
    const old = list.find((m) => m.id === id)
    if (!old) return undefined
    const next = { ...old, ...p }
    this.box(owner).messages.set(chief, list.map((m) => (m.id === id ? next : m)))
    this.line(owner, chief, next)
    return next
  }

  /** Durumdaki değişikliği yazar. */
  saveState(owner: string): void {
    const { state } = this.box(owner)
    if (state.jobs.length > MAX_JOBS) state.jobs = state.jobs.slice(-MAX_JOBS)
    const data = JSON.stringify(state)
    this.write(owner, (at) => atomic(join(at, 'state.json'), data))
  }

  saveHistory(owner: string, chief: string, h: ChatMessage[]): void {
    this.box(owner).histories.set(chief, h)
    const data = JSON.stringify(h)
    this.write(owner, (at) => atomic(join(at, `${chief}.history.json`), data))
  }

  /** Sohbeti siler; başlatılmış işlerin kaydı kalır. */
  clear(owner: string, chief: string): void {
    const box = this.box(owner)
    box.messages.delete(chief)
    box.histories.delete(chief)
    for (const k of ['read', 'answered', 'notes'] as const) delete box.state[k][chief]
    box.state.meetings = box.state.meetings.filter((m) => m.id !== chief)
    this.write(owner, async (at) => {
      await rm(join(at, `${chief}.jsonl`), { force: true })
      await rm(join(at, `${chief}.history.json`), { force: true })
    })
    this.saveState(owner)
  }

  /** Bekleyen yazımlar bitince döner. */
  flush(): Promise<void> { return this.writes }

  private line(owner: string, chief: string, m: MessengerMessage): void {
    const first = this.messages(owner, chief).length === 1
    this.write(owner, (at) => appendFile(join(at, `${chief}.jsonl`), JSON.stringify(m) + '\n', { encoding: 'utf8', mode: 0o600 }))
    // Klasörün kime ait olduğu state.json'da durur; ilk mesajla birlikte yazılmalı.
    if (first) this.saveState(owner)
  }

  private write(owner: string, f: (at: string) => Promise<void>): void {
    if (!this.dir) return
    const at = join(this.dir, createHash('sha256').update(owner).digest('hex').slice(0, 32))
    this.writes = this.writes.then(async () => {
      await mkdir(at, { recursive: true, mode: 0o700 })
      await f(at)
    }).catch((e) => console.error('Mesajlaşma yazılamadı:', e))
  }
}

async function atomic(path: string, data: string): Promise<void> {
  const tmp = `${path}.${process.pid}.tmp`
  await writeFile(tmp, data, { encoding: 'utf8', mode: 0o600 })
  await rename(tmp, path)
}

function parseLines(raw: string): MessengerMessage[] {
  const byId = new Map<string, MessengerMessage>()
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    try {
      const p = MessengerMessage.safeParse(JSON.parse(line))
      if (p.success) byId.set(p.data.id, p.data)
    } catch { /* çökme anında yarım kalmış satır */ }
  }
  return [...byId.values()].sort((a, b) => a.seq - b.seq)
}
