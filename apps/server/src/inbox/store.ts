// Bağlı posta kutuları ve maillerin kısa özetleri: tek dosya, yalnız uygulama okur. Mailin kendisi saklanmaz.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { InboxMode, z } from '@setustu/shared'

const Account = z.object({
  id: z.string(), owner: z.string(), address: z.string(), mode: InboxMode,
  imapHost: z.string(), imapPort: z.number(), smtpHost: z.string(), smtpPort: z.number(), user: z.string(), pass: z.string(),
  on: z.boolean().default(true),
  cursor: z.object({ validity: z.string(), uid: z.number() }),
  checkedAt: z.string().nullable().default(null),
  error: z.string().nullable().default(null),
  /** Art arda başarısız deneme; bekleme süresi buna göre uzar. */
  fails: z.number().default(0),
  /** Şifre reddedildi: yeniden kaydedilene kadar denenmez, hesap kilitlenmesin. */
  stopped: z.boolean().default(false),
  /** Sıradaki mailde modelin art arda yanıt veremediği deneme. */
  tries: z.number().default(0),
  /** Sorun kullanıcıya bir kez yazıldı. */
  told: z.boolean().default(false),
})
export type Account = z.infer<typeof Account>

const Item = z.object({
  id: z.string(), account: z.string(), validity: z.string(), uid: z.number(),
  messageId: z.string(), references: z.array(z.string()),
  from: z.string(), address: z.string(),
  /** Yanıtın gideceği adres; mailin yanıt adresinden gelir, modelden alınmaz. */
  replyTo: z.string(),
  subject: z.string(), at: z.string(), summary: z.string(),
  needsReply: z.boolean(), importance: z.enum(['high', 'normal', 'low']), canReply: z.boolean(),
  /** done: yanıtlandı ya da kullanıcı geçti. */
  state: z.enum(['open', 'done']).default('open'),
  /** Sohbette kartı gösterildi ya da özette geçti. */
  shown: z.boolean().default(false),
  remindedAt: z.string().nullable().default(null),
})
export type Item = z.infer<typeof Item>

const Person = z.object({
  /** Günlük sınırların ve özetin günü. */
  day: z.string().default(''), asked: z.number().default(0), alerts: z.number().default(0), digestDay: z.string().default(''),
  /** Modele gönderilmeyen gizli mailler, sonraki özete kadar. */
  secrets: z.array(z.object({ from: z.string(), why: z.string() })).default([]),
  bulk: z.number().default(0),
  /** Kullanıcının "önemli" ve "önemsiz" dedikleri; sonraki sınıflandırmada örnek olur. */
  taste: z.array(z.object({ from: z.string(), subject: z.string(), important: z.boolean() })).default([]),
})
export type Person = z.infer<typeof Person>

const Data = z.object({ accounts: Account.array().default([]), items: Item.array().default([]), people: z.record(z.string(), Person).default({}) })
type Data = z.infer<typeof Data>

const KEEP_MS = 60 * 864e5
const MAX_ITEMS = 1_000

export class InboxStore {
  readonly data: Data
  private readonly file: string | undefined
  private writes: Promise<void> = Promise.resolve()
  private constructor(data: Data, file: string | undefined) { this.data = data; this.file = file }

  static memory(): InboxStore { return new InboxStore(Data.parse({}), undefined) }

  /** Dosya bozuksa hata verir: boş başlayıp kayıtlı kutuların üstüne yazmasın. */
  static async load(file: string): Promise<InboxStore> {
    const raw = await readFile(file, 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return '{}'; throw e })
    return new InboxStore(Data.parse(JSON.parse(raw)), file)
  }

  person(owner: string): Person { return (this.data.people[owner] ??= Person.parse({})) }
  accounts(owner: string): Account[] { return this.data.accounts.filter((a) => a.owner === owner) }
  account(id: string): Account | undefined { return this.data.accounts.find((a) => a.id === id) }
  items(owner: string): Item[] { const mine = new Set(this.accounts(owner).map((a) => a.id)); return this.data.items.filter((i) => mine.has(i.account)) }

  save(now = Date.now()): Promise<void> {
    const d = this.data
    d.items = d.items.filter((i) => now - Date.parse(i.at) < KEEP_MS).slice(-MAX_ITEMS)
    const file = this.file
    if (!file) return Promise.resolve()
    const body = JSON.stringify(d)
    const done = this.writes.then(async () => {
      await mkdir(dirname(file), { recursive: true })
      await writeFile(`${file}.tmp`, body, { encoding: 'utf8', mode: 0o600 })
      await rename(`${file}.tmp`, file)
    })
    this.writes = done.catch(() => {})
    return done
  }
}
