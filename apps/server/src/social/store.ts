// Sosyal medya hesapları, platform bağlantıları ve gönderi geçmişi. Anahtar yalnız sunucuda kalır; istemciye hesap adı gider.
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { SOCIAL_PLATFORM_LABEL, SocialItem, VIDEO_PLATFORMS, socialTimes, type Schedule, type ScheduleInput, type SocialAccountInput, type SocialAccountRecord, type SocialPlatform, type SocialState } from '@setustu/shared'
import { nextRun, REOPENED, type ScheduleStore } from '../schedules.ts'
import { PLATFORMS, type Account, type SocialClient } from './platforms.ts'

const DAY = 86_400_000
const ZONE = 'Europe/Istanbul'
export const MAX_ACCOUNTS = 20

/** Bir hesabın platform bağlantısı. */
export interface Link {
  token: string; account: Account
  /** Anahtarın girildiği ya da son yenilendiği an. */
  tokenAt: string
  expiresAt: string | null; problem: string | null
}
export interface SocialData { accounts: SocialAccountRecord[]; /** Hesap kimliğine göre. */ links: Record<string, Link>; items: SocialItem[] }
const fresh = (): SocialData => ({ accounts: [], links: {}, items: [] })

export interface Target { accountId: string; api: SocialClient }

export class SocialStore {
  data: SocialData = fresh()
  private readonly file: string | undefined
  private writes: Promise<void> = Promise.resolve()
  constructor(file?: string) { this.file = file }

  /** Dosya yoksa boş başlar; bozuksa hata verir (üzerine yazıp anahtarı ve geçmişi kaybetmesin). */
  static async load(file: string): Promise<SocialStore> {
    const s = new SocialStore(file)
    let raw: string
    try { raw = await readFile(file, 'utf8') } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return s
      throw e
    }
    const saved = JSON.parse(raw) as Partial<SocialData>
    s.data = { ...fresh(), ...saved, items: (saved.items ?? []).map((i) => SocialItem.parse(i)) }
    return s
  }

  /**
   * Hesaplar eklenmeden önce kurulan sosyal medya görevleri @setustucom içindi: hesap oluşturulur, görevler ve
   * geçmiş ona bağlanır. Görevlerin saatleri değişmez. Bağlanacak görev yoksa bir şey yapmaz.
   */
  async adopt(schedules: ScheduleStore): Promise<void> {
    const loose = schedules.list().filter((s) => s.flow === 'social' && !s.accountId)
    if (!loose.length) return
    let account = this.data.accounts.find((a) => a.platform === 'instagram' && a.handle === 'setustucom')
    if (!account) {
      account = {
        id: randomUUID(), platform: 'instagram', handle: 'setustucom', url: 'https://www.instagram.com/setustucom/', brand: null, language: 'tr',
        perDay: 3, from: '09:00', to: '18:00', method: 'chrome', guidance: loose[0]!.task.slice(0, 4000),
      }
      // Eski bağlantılar platform adıyla saklanıyordu.
      const { instagram, ...links } = this.data.links
      await this.patch({ accounts: [account, ...this.data.accounts], links: instagram ? { ...links, [account.id]: instagram } : links })
    }
    const id = account.id
    await this.patch({ items: this.data.items.map((i) => (i.accountId ? i : { ...i, accountId: id })) })
    for (const s of loose) await schedules.patch(s.id, { accountId: id })
  }

  async patch(p: Partial<SocialData>): Promise<void> {
    this.data = { ...this.data, ...p }
    this.data.items = this.data.items.slice(0, 1000)
    const file = this.file
    if (!file) return
    const text = JSON.stringify(this.data, null, 2)
    const write = this.writes.then(async () => {
      await mkdir(dirname(file), { recursive: true })
      const tmp = `${file}.${process.pid}.tmp`
      await writeFile(tmp, text, { encoding: 'utf8', mode: 0o600 })
      await rename(tmp, file)
    })
    this.writes = write.catch(() => {})
    await write
  }

  account(id: string): SocialAccountRecord | undefined { return this.data.accounts.find((a) => a.id === id) }

  private client(platform: SocialPlatform, token: string, f?: typeof fetch): SocialClient {
    const make = PLATFORMS[platform]
    if (!make) throw new Error(`${SOCIAL_PLATFORM_LABEL[platform]} bağlantısı henüz yok.`)
    return make(token, f)
  }
  private setLink(id: string, link: Link | undefined): Promise<void> {
    const { [id]: _, ...rest } = this.data.links
    return this.patch({ links: link ? { ...rest, [id]: link } : rest })
  }

  /** Yeni hesap (id yoksa) ya da düzenleme. Gönderi hazırlamayı açmaz. */
  async save(input: SocialAccountInput, id?: string): Promise<SocialAccountRecord> {
    const same = (a: SocialAccountRecord) => a.platform === input.platform && a.handle.toLowerCase() === input.handle.toLowerCase()
    if (this.data.accounts.some((a) => a.id !== id && same(a))) throw new Error('Bu hesap zaten kayıtlı.')
    const old = id ? this.account(id) : undefined
    if (!old && this.data.accounts.length >= MAX_ACCOUNTS) throw new Error(`En çok ${MAX_ACCOUNTS} hesap eklenebilir.`)
    // Bağlantı bir hesaba aittir; hesap değiştiyse eski anahtarla yayın yapılmasın.
    const linked = !!old && same(old) && !!this.data.links[old.id]
    if (input.method === 'otomatik' && !linked) throw new Error('Otomatik yayın için önce hesabı kaydedip platform bağlantısını kurun.')
    const a: SocialAccountRecord = { ...input, id: old?.id ?? randomUUID() }
    if (old && !linked) await this.setLink(old.id, undefined)
    await this.patch({ accounts: old ? this.data.accounts.map((x) => (x.id === a.id ? a : x)) : [...this.data.accounts, a] })
    return a
  }

  async remove(id: string): Promise<void> {
    const { [id]: _, ...links } = this.data.links
    await this.patch({ accounts: this.data.accounts.filter((a) => a.id !== id), links })
  }

  /** Anahtarı dener ve kaydeder; boş anahtar bağlantıyı siler ve otomatik yayını kapatır. */
  async connect(a: SocialAccountRecord, token: string, f?: typeof fetch, now = Date.now()): Promise<void> {
    if (!token) {
      await this.setLink(a.id, undefined)
      return this.patch({ accounts: this.data.accounts.map((x) => (x.id === a.id && x.method === 'otomatik' ? { ...x, method: 'elle' } : x)) })
    }
    const account = await this.client(a.platform, token, f).me()
    if (account.username.toLowerCase() !== a.handle.toLowerCase()) throw new Error(`Bu anahtar @${account.username} hesabına ait; bu kayıt @${a.handle} için.`)
    await this.setLink(a.id, { token, account, tokenAt: new Date(now).toISOString(), expiresAt: null, problem: null })
  }

  /** Otomatik yayımlanan hesabın bağlantısı. Anahtar haftada bir yenilenir; yenileme aksarsa eldekiyle sürer, sorun ekranda görünür. */
  async target(a: SocialAccountRecord, f?: typeof fetch, now = Date.now()): Promise<Target | null> {
    const link = this.data.links[a.id]
    if (a.method !== 'otomatik' || !link) return null
    if (!(now - Date.parse(link.tokenAt) < (link.expiresAt ? 7 : 1.1) * DAY)) {
      try {
        const r = await this.client(a.platform, link.token, f).refresh()
        await this.setLink(a.id, { ...link, token: r.token, tokenAt: new Date(now).toISOString(), expiresAt: new Date(now + r.seconds * 1000).toISOString(), problem: null })
      } catch (e) { await this.setLink(a.id, { ...link, problem: (e as Error).message }) }
    }
    return { accountId: link.account.id, api: this.client(a.platform, this.data.links[a.id]!.token, f) }
  }

  view(schedules: readonly Schedule[]): SocialState {
    return {
      accounts: this.data.accounts.map((a) => {
        const l = this.data.links[a.id]
        const own = schedules.filter((s) => s.accountId === a.id)
        return {
          ...a, active: own.some((s) => s.enabled), pausedReason: own.find((s) => s.pausedReason)?.pausedReason ?? null,
          nextRunAt: own.flatMap((s) => (s.enabled && s.nextRunAt ? [s.nextRunAt] : [])).sort()[0] ?? null,
          connectable: !!PLATFORMS[a.platform], connected: l?.account.username ?? null, expiresAt: l?.expiresAt ?? null, problem: l?.problem ?? null,
        }
      }),
      items: this.data.items.slice(0, 30),
    }
  }
}

const timesOf = (s: Schedule) => [s.time, ...(s.repeat.kind === 'days' ? s.repeat.times ?? [] : [])]

/** Hesabın zamanlanmış görevini ayarlarıyla eşler. Saatleri zaten tutan görevlerin yalnız açık/kapalı hali değişir. */
export async function syncSchedule(store: ScheduleStore, a: SocialAccountRecord, active: boolean, ownerId: string | null, now = Date.now()): Promise<void> {
  if (active && VIDEO_PLATFORMS.includes(a.platform)) throw new Error(`${SOCIAL_PLATFORM_LABEL[a.platform]} için gönderi hazırlanamıyor: Studio'nun sosyal medya akışı henüz video üretmiyor.`)
  const own = store.list().filter((s) => s.accountId === a.id)
  const [time, ...times] = socialTimes(a.perDay, a.from, a.to) as [string, ...string[]]
  const input: ScheduleInput = {
    name: `${a.brand?.name ?? 'Setüstü'} · ${SOCIAL_PLATFORM_LABEL[a.platform]} @${a.handle}`.slice(0, 80), task: 'Saatler ve yönlendirme Sosyal medya sayfasındaki hesaptan gelir.',
    skill: null, projectId: null, tier: 'd', permission: 'auto', flow: 'social', time, timeZone: ZONE,
    repeat: { kind: 'days', days: [1, 2, 3, 4, 5, 6, 7], everyHours: null, ...(times.length ? { times } : {}) },
  }
  const fits = own.flatMap(timesOf).sort().join() === [time, ...times].join()
  if (!own.length) { if (active) await store.create(input, ownerId, now, a.id); return }
  const keep = fits && own.length > 1 ? own : own.slice(0, 1)
  for (const s of own) if (!keep.includes(s)) await store.remove(s.id)
  for (const s of keep) {
    const next = keep.length > 1 ? s : { ...s, ...input }
    const at = active ? nextRun(next.repeat, next.time, next.timeZone, now) : null
    const reopened = active && s.pausedReason ? [{ at: new Date(now).toISOString(), jobId: null, note: REOPENED, status: null }] : []
    // Duran görevi açan yönetici sahibi olur: eski sahibin hesabı ya da yöneticiliği kalkmış olabilir.
    await store.patch(s.id, { ...next, ...(reopened.length ? { ownerId } : {}), enabled: active, pausedReason: active ? null : s.pausedReason, nextRunAt: at === null ? null : new Date(at).toISOString(), runs: [...reopened, ...s.runs] })
  }
}
