// Bildirimler: kime, ne zaman ve nasıl gider. Mesaj her durumda sohbettedir; burası yalnız telefonu çaldırır.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { chiefById, MessengerPrefs, roomById, z, type PushSubscriptionInput } from '@setustu/shared'
import { sendPush, vapidKeys, type PushTarget } from './webpush.ts'

export const TIME_ZONE = 'Europe/Istanbul'
const MAX_DEVICES = 10
/** Açık ekranda okunan mesaj bildirilmez; ekranın "okudum" demesi için beklenen süre. */
const WAIT_MS = 2_500

const Sub = z.object({ owner: z.string(), session: z.string().nullable(), endpoint: z.string(), p256dh: z.string(), auth: z.string() })
type Sub = z.infer<typeof Sub>
const Person = z.object({
  prefs: MessengerPrefs,
  /** Sınırın sayıldığı gün ve o gün giden kendiliğinden bildirimler. */
  day: z.string().default(''),
  count: z.number().default(0),
  /** Sessiz saatte bekleyen bildirim var. */
  held: z.boolean().default(false),
  /** Günlük özetin en son denendiği gün. */
  digestDay: z.string().default(''),
})
type Person = z.infer<typeof Person>
const Data = z.object({
  keys: z.object({ publicKey: z.string(), privateKey: z.string() }),
  subs: Sub.array().default([]),
  people: z.record(z.string(), Person).default({}),
})
type Data = z.infer<typeof Data>

/** Bildirim anahtarı, abonelikler ve tercihler: tek dosya, yalnız uygulama okur. */
export class NotifyStore {
  readonly data: Data
  private readonly file: string | undefined
  private writes: Promise<void> = Promise.resolve()
  private constructor(data: Data, file: string | undefined) { this.data = data; this.file = file }

  static memory(): NotifyStore { return new NotifyStore({ keys: vapidKeys(), subs: [], people: {} }, undefined) }

  /** Dosya bozuksa hata verir: anahtar yenilenirse bütün telefonların aboneliği düşer. */
  static async load(file: string): Promise<NotifyStore> {
    const raw = await readFile(file, 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e })
    if (raw !== null) return new NotifyStore(Data.parse(JSON.parse(raw)), file)
    const s = new NotifyStore({ keys: vapidKeys(), subs: [], people: {} }, file)
    await s.save()
    return s
  }

  person(owner: string): Person { return (this.data.people[owner] ??= Person.parse({ prefs: {} })) }

  save(): Promise<void> {
    const file = this.file
    if (!file) return Promise.resolve()
    const body = JSON.stringify(this.data)
    this.writes = this.writes.then(async () => {
      await mkdir(dirname(file), { recursive: true, mode: 0o700 })
      await writeFile(`${file}.tmp`, body, { mode: 0o600 })
      await rename(`${file}.tmp`, file)
    }).catch((e) => console.error('Bildirim ayarları yazılamadı:', (e as Error).message))
    return this.writes
  }
}

/** Yerel gün ve saat: { day: '2026-12-27', time: '14:05' }. */
export function localTime(now: number): { day: string; time: string } {
  const [day, time] = new Intl.DateTimeFormat('sv-SE', { timeZone: TIME_ZONE, dateStyle: 'short', timeStyle: 'short' }).format(now).split(' ') as [string, string]
  return { day, time }
}

/** Gece yarısını aşan aralığı da bilir (23:00-08:00). */
export function inQuiet(q: MessengerPrefs['quiet'], time: string): boolean {
  if (!q.on || q.from === q.to) return false
  return q.from < q.to ? time >= q.from && time < q.to : time >= q.from || time < q.to
}

/** approval: günlük sınıra takılmaz. reply: kullanıcının yazdığına yanıt; sınıra ve sessiz saate takılmaz. event: şef kendiliğinden yazdı. */
export type NoticeKind = 'approval' | 'reply' | 'event'
/** meeting: toplantıdan geldiyse konusu ve konuşan. */
export interface Notice { chief: string; kind: NoticeKind; text: string; meeting?: { topic: string; from: string }; read(): boolean }

export interface NotifierDeps {
  store: NotifyStore
  /** Aboneliğin bağlı olduğu oturum hâlâ açık mı. */
  alive(owner: string, session: string | null): boolean
  /** Susturulmamış şeflerden gelen okunmamış mesaj sayısı. */
  unread(owner: string, muted: string[]): number
  /** VAPID iletişim adresi. */
  subject: string
  fetch?: typeof fetch
  now?: () => number
  waitMs?: number
}

export class Notifier {
  private readonly d: NotifierDeps
  private readonly waiting = new Map<string, { timer: ReturnType<typeof setTimeout>; n: Notice }>()
  constructor(d: NotifierDeps) { this.d = d }

  get publicKey(): string { return this.d.store.data.keys.publicKey }
  prefs(owner: string): MessengerPrefs { return this.d.store.person(owner).prefs }
  setPrefs(owner: string, p: MessengerPrefs): void { this.d.store.person(owner).prefs = p; void this.d.store.save() }

  subscribe(owner: string, session: string | null, s: PushSubscriptionInput): void {
    const { data } = this.d.store
    // Aynı telefona başka hesapla girildiyse abonelik yeni kişinindir.
    const rest = data.subs.filter((x) => x.endpoint !== s.endpoint)
    const mine = rest.filter((x) => x.owner === owner).slice(-(MAX_DEVICES - 1))
    data.subs = [...rest.filter((x) => x.owner !== owner), ...mine, { owner, session, endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth }]
    void this.d.store.save()
  }

  unsubscribe(owner: string, endpoint: string): void { this.drop((s) => s.owner === owner && s.endpoint === endpoint) }

  /** Bildirimi açık olan oturumlar. */
  sessions(owner: string): Set<string | null> { return new Set(this.subs(owner).map((s) => s.session)) }

  async test(owner: string, endpoint: string): Promise<boolean> {
    const s = this.subs(owner).find((x) => x.endpoint === endpoint)
    if (!s) return false
    return this.push(s, { title: 'Bildirimler açık', body: 'Ekip liderlerin sana yazınca buradan haber vereceğim.', tag: 'deneme', url: '/mesajlar' }, true)
  }

  /** Mesajı bildirir. Kısa süre beklenir: art arda gelenler tek bildirim olur, ekranda okunan hiç bildirilmez. */
  notify(owner: string, n: Notice): void {
    if (!this.subs(owner).length || this.prefs(owner).muted.includes(n.chief)) return
    const key = `${owner}\n${n.chief}`
    const old = this.waiting.get(key)
    if (old) clearTimeout(old.timer)
    // Onay, hemen ardından gelen sıradan bir mesajın altında kaybolmasın.
    const keep = old?.n.kind === 'approval' && !old.n.read() ? old.n : n
    const timer = setTimeout(() => {
      this.waiting.delete(key)
      void this.deliver(owner, keep).catch((e) => console.warn('Bildirim:', (e as Error).message))
    }, this.d.waitMs ?? WAIT_MS)
    timer.unref()
    this.waiting.set(key, { timer, n: keep })
  }

  private async deliver(owner: string, n: Notice): Promise<void> {
    if (n.read()) return
    const p = this.d.store.person(owner)
    const { day, time } = localTime(this.now())
    if (n.kind !== 'reply' && inQuiet(p.prefs.quiet, time)) {
      p.held = true
      await this.d.store.save()
      return
    }
    if (n.kind === 'event') {
      if (p.day !== day) { p.day = day; p.count = 0 }
      p.count++
      void this.d.store.save()
      if (p.count > p.prefs.limit) return this.bundle(owner, true)
    }
    const room = roomById(n.chief)
    const by = n.meeting ? chiefById(n.meeting.from) : undefined
    // Konu mesaj içeriği sayılır: içerik gizliyken kilit ekranında yalnız "Toplantı" yazar.
    const name = n.meeting ? (p.prefs.preview ? `${n.meeting.topic.slice(0, 60)}: ${by?.name ?? ''}` : `Toplantıdan ${by?.name ?? 'biri'}`) : !room ? 'Studio' : room.department ? `${room.name}: ${room.chief.name}` : room.name
    const short = n.text.replace(/```[\s\S]*?```/g, ' ').replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 160)
    await this.all(owner, {
      ...(p.prefs.preview && short ? { title: name, body: short } : { title: n.kind === 'approval' ? `${name} onayını bekliyor` : `${name} sana yazdı`, body: '' }),
      tag: `sef-${n.chief}`, url: `/mesajlar?sohbet=${n.chief}`, icon: (by ?? room?.chief)?.image,
    }, n.kind !== 'event')
  }

  /** Tek bildirimde toplanmış mesajlar; aynı etiket öncekinin yerine geçer. quiet: ses çıkarmaz. */
  private async bundle(owner: string, silent: boolean): Promise<void> {
    const n = this.d.unread(owner, this.prefs(owner).muted)
    if (n) await this.all(owner, { title: `${n} okunmamış mesajın var`, body: '', tag: 'toplu', url: '/mesajlar', silent }, false)
  }

  /** Sessiz saat bitince bekleyenleri tek bildirimle haber verir, kapanmış oturumların aboneliğini siler. */
  async tick(): Promise<void> {
    this.drop((s) => !this.d.alive(s.owner, s.session))
    const { time } = localTime(this.now())
    for (const [owner, p] of Object.entries(this.d.store.data.people)) {
      if (!p.held || inQuiet(p.prefs.quiet, time)) continue
      p.held = false
      await this.d.store.save()
      await this.bundle(owner, false)
    }
  }

  /** Günlük özetin zamanı geldiyse ve bugün denenmediyse true; bir gün içinde bir kez true döner. */
  digestDue(owner: string): boolean {
    const p = this.d.store.data.people[owner]
    if (!p?.prefs.digest.on) return false
    const { day, time } = localTime(this.now())
    if (p.digestDay === day || time < p.prefs.digest.time) return false
    p.digestDay = day
    void this.d.store.save()
    // Özet öğleden sonra açıldıysa ya da sunucu uzun süre kapalıysa geçmiş saatin özeti yazılmaz.
    const min = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
    return min(time) - min(p.prefs.digest.time) <= 120
  }

  owners(): string[] { return Object.keys(this.d.store.data.people) }

  private now(): number { return (this.d.now ?? Date.now)() }
  private subs(owner: string): Sub[] { return this.d.store.data.subs.filter((s) => s.owner === owner && this.d.alive(s.owner, s.session)) }

  private drop(f: (s: Sub) => boolean): void {
    const { data } = this.d.store
    const rest = data.subs.filter((s) => !f(s))
    if (rest.length === data.subs.length) return
    data.subs = rest
    void this.d.store.save()
  }

  private async all(owner: string, payload: object, urgent: boolean): Promise<void> {
    const badge = this.d.unread(owner, [])
    await Promise.all(this.subs(owner).map((s) => this.push(s, { ...payload, badge }, urgent)))
  }

  private async push(s: Sub, payload: object, urgent: boolean): Promise<boolean> {
    const t: PushTarget = s
    try {
      const r = await sendPush(t, payload, { keys: this.d.store.data.keys, subject: this.d.subject, urgent, fetch: this.d.fetch ?? fetch })
      if (r === 'gone') this.drop((x) => x.endpoint === s.endpoint)
      return r === 'ok'
    } catch (e) {
      // Adres kişiye özeldir, kayda yazılmaz.
      console.warn(`Bildirim gitmedi (${new URL(s.endpoint).hostname}):`, (e as Error).message)
      return false
    }
  }
}
