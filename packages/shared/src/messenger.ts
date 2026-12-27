// Mesajlaşma: kullanıcının şeflerle ve departmanlarla yazışması. Her kullanıcının her sohbeti tek ve kalıcıdır.
// `chief` adlı sohbet alanları Room kimliği taşır: şefin kimliği, departman sohbeti (chiefs.ts) ya da toplantı.
import { z } from 'zod'
import { chiefById, roomById, type Room } from './chiefs.ts'
import { ApprovalRequest, JobStatus, MEMORY_CATEGORIES, Repeat } from './schemas.ts'

/** Uygulamanın görünen adı; yalnız burada durur. */
export const MESSENGER_NAME = 'SetMessenger'

export const MESSENGER_MAX_TEXT = 8_000

/** reply: Set'in kendi kutusu, onayla yanıtlar. watch: yalnız izlenir, hiçbir şey gönderilmez. */
export const InboxMode = z.enum(['reply', 'watch'])
export type InboxMode = z.infer<typeof InboxMode>

/** Sohbetteki mail kartı. alert: gelen önemli mail. reply: onaylanınca gidecek yanıt. draft: kullanıcının kendisinin göndereceği taslak. */
export const MessengerMail = z.object({
  type: z.enum(['alert', 'reply', 'draft']),
  /** Mailin Studio'daki kaydı. */
  item: z.string(),
  /** Mailin geldiği kutu. */
  box: z.string(),
  from: z.string(),
  address: z.string(),
  subject: z.string(),
  summary: z.string(),
  canReply: z.boolean(),
  /** reply ve draft: alıcı ve gidecek metin, imzasıyla birlikte. */
  to: z.string().optional(),
  body: z.string().optional(),
  /** reply onaylandıktan sonra. unsure: bağlantı gönderim sırasında koptu, gidip gitmediği bilinmiyor. */
  result: z.enum(['sent', 'unsure']).optional(),
})
export type MessengerMail = z.infer<typeof MessengerMail>

/** Ayarlardaki posta kutusu. Şifre yalnız yazılır, geri okunmaz. */
export const InboxAccount = z.object({
  id: z.string(), address: z.string(), mode: InboxMode, on: z.boolean(),
  imapHost: z.string(), imapPort: z.number(), smtpHost: z.string(), smtpPort: z.number(), user: z.string(),
  checkedAt: z.string().nullable(), error: z.string().nullable(),
})
export type InboxAccount = z.infer<typeof InboxAccount>

const MailHost = z.string().trim().toLowerCase().max(200).regex(/^[a-z0-9.-]+$/, 'Sunucu adı geçersiz (örnek: imap.ornek.com)')
const MailPort = z.number().int().min(1, 'Bağlantı noktası geçersiz').max(65535, 'Bağlantı noktası geçersiz')
export const InboxInput = z.object({
  address: z.email('E-posta adresi geçersiz').max(200).transform((a) => a.toLowerCase()), mode: InboxMode,
  imapHost: MailHost, imapPort: MailPort, smtpHost: MailHost, smtpPort: MailPort,
  user: z.string().trim().min(1, 'Kullanıcı adı boş').max(200),
  /** Boşsa kayıtlı şifre korunur; sunucu ya da kullanıcı değiştiyse yeniden yazılmalıdır. */
  pass: z.string().max(500).optional(),
}).strict()
export type InboxInput = z.input<typeof InboxInput>

export const MessengerMessage = z.object({
  id: z.string(),
  /** Sohbet içindeki sıra, 1'den başlar. */
  seq: z.number().int().positive(),
  at: z.string(),
  /** 'user' ya da yazan şefin veya uzmanın kimliği. */
  from: z.string(),
  /**
   * text: düz mesaj. proposal: "bu işi başlatayım mı" kartı. handoff: SetGenie ya da Set isteği başka şefe iletti.
   * job: iş bitti, yarıda kaldı ya da durduruldu. approval: iş onay bekliyor. error: yanıt gelemedi.
   * memory: "bunları hafızaya kaydedeyim mi" kartı; yalnız kullanıcı onaylayınca kaydedilir.
   * mail: gelen mailin haberi ya da yanıt taslağı; yanıt yalnız kullanıcı onaylayınca gönderilir.
   * specialist: işin alt adımında çalışan uzmanın raporu; iş kaydındaki 'specialist' olayından yazılır.
   */
  kind: z.enum(['text', 'proposal', 'handoff', 'job', 'approval', 'error', 'specialist', 'memory', 'mail']).default('text'),
  text: z.string(),
  /** handoff: isteğin iletildiği şef. */
  chief: z.string().optional(),
  /** proposal ve job: işin adı. */
  title: z.string().optional(),
  /** memory: kaydedilecek bilgiler, kullanıcının gördüğü hâliyle. */
  facts: z.array(z.object({ text: z.string(), category: z.enum(MEMORY_CATEGORIES) })).optional(),
  mail: MessengerMail.optional(),
  /** proposal, memory, approval ve mail. Mail haberinde accepted: önemli, declined: önemsiz. expired: artık geçerli değil. */
  state: z.enum(['open', 'accepted', 'declined', 'expired']).optional(),
  /** proposal: önceki iş sürdürülecekse onun kimliği, başlatılınca açılan iş. job, approval: ilgili iş. */
  jobId: z.string().optional(),
  jobStatus: JobStatus.optional(),
  files: z.array(z.string()).optional(),
  approval: ApprovalRequest.optional(),
})
export type MessengerMessage = z.infer<typeof MessengerMessage>

export const MessengerThread = z.object({
  chief: z.string(),
  last: MessengerMessage.nullable(),
  unread: z.number().int().nonnegative(),
  typing: z.boolean(),
  /** Toplantıda o an söz alan. */
  who: z.string().optional(),
})
export type MessengerThread = z.infer<typeof MessengerThread>

/** Sohbetten başlatılmış iş. */
export const MessengerJob = z.object({
  id: z.string(),
  chief: z.string(),
  /** Toplantıda dağıtılan işi yapan şef. */
  by: z.string().optional(),
  title: z.string(),
  status: JobStatus,
  at: z.string(),
  /** Zamanlanmış görevden açıldı. */
  scheduled: z.boolean().optional(),
  /** Şu an çalışan uzmanın kimliği. */
  working: z.string().optional(),
  progress: z.object({ done: z.number().int(), total: z.number().int(), current: z.string().nullable() }).nullable().default(null),
})
export type MessengerJob = z.infer<typeof MessengerJob>

export const MEETING_MIN = 2
export const MEETING_MAX = 5
export const MEETING_TOPIC_MAX = 1_000
export const MEETING_PREFIX = 'toplanti-'

/** Kullanıcının açtığı toplantı. */
export const MessengerMeeting = z.object({
  id: z.string(),
  topic: z.string(),
  members: z.array(z.string()),
  at: z.string(),
  /** Özet yazılınca dolar; kullanıcı yeniden yazarsa boşalır. */
  endedAt: z.string().nullable().default(null),
  /** Söz sırası; yanıtı gelen çıkar, hata ya da yeniden başlatmada kaldığı yerden sürer. */
  queue: z.array(z.string()).default([]),
  /** Bitirildi, özet bekleniyor. */
  ending: z.boolean().default(false),
})
export type MessengerMeeting = z.infer<typeof MessengerMeeting>

export const MeetingInput = z.object({
  /** İstemcinin ürettiği kimlik: yinelenen istek ikinci toplantı açmaz. */
  id: z.string().uuid(),
  topic: z.string().trim().min(1, 'Konu boş').max(MEETING_TOPIC_MAX, 'Konu çok uzun'),
  members: z.array(z.string()).min(MEETING_MIN, `En az ${MEETING_MIN} kişi seç`).max(MEETING_MAX, `En çok ${MEETING_MAX} kişi seç`)
    .refine((m) => new Set(m).size === m.length && m.every((id) => id !== 'cin' && chiefById(id)), 'Geçersiz katılımcı'),
})
export type MeetingInput = z.infer<typeof MeetingInput>

/** Kimliğin sohbeti: şef, departman ya da verilen toplantılardan biri. */
export function findRoom(id: string, meetings: readonly MessengerMeeting[]): Room | undefined {
  const m = meetings.find((x) => x.id === id)
  return m ? { id, name: m.topic, chief: chiefById('cin')!, department: null, members: m.members.flatMap((x) => chiefById(x) ?? []) } : roomById(id)
}

export const MessengerOverview = z.object({
  threads: MessengerThread.array(),
  meetings: MessengerMeeting.array().default([]),
  jobs: MessengerJob.array(),
  /** Departmanların uzmanları. */
  specialists: z.object({ id: z.string(), name: z.string(), role: z.string(), department: z.string() }).array().default([]),
})
export type MessengerOverview = z.infer<typeof MessengerOverview>

export const MessengerPage = z.object({ messages: MessengerMessage.array(), more: z.boolean() })
export type MessengerPage = z.infer<typeof MessengerPage>

export const MessengerSend = z.object({
  text: z.string().trim().min(1, 'Mesaj boş').max(MESSENGER_MAX_TEXT, 'Mesaj çok uzun'),
  /** İstemcinin ürettiği kimlik: bağlantı koptuğunda yeniden gönderilen mesaj ikinci kez yazılmaz. */
  id: z.string().uuid(),
})
export type MessengerSend = z.infer<typeof MessengerSend>

export const MessengerRead = z.object({ seq: z.number().int().nonnegative() })
export const MessengerDecision = z.object({ accept: z.boolean() })

/** Kullanıcının bütün sohbetlerini taşıyan tek canlı akış. */
export const MessengerEvent = z.discriminatedUnion('type', [
  /** Yeni ya da değişen mesaj (aynı id gelirse yerine geçer). */
  z.object({ type: z.literal('message'), chief: z.string(), message: MessengerMessage }),
  z.object({ type: z.literal('typing'), chief: z.string(), on: z.boolean(), who: z.string().optional() }),
  /** Yazılmakta olan yanıtın yeni parçası; kaydedilmez. */
  z.object({ type: z.literal('delta'), chief: z.string(), text: z.string() }),
  z.object({ type: z.literal('read'), chief: z.string(), seq: z.number().int() }),
  z.object({ type: z.literal('cleared'), chief: z.string() }),
  z.object({ type: z.literal('meeting'), meeting: MessengerMeeting }),
  z.object({ type: z.literal('meeting_removed'), id: z.string() }),
  z.object({ type: z.literal('job'), job: MessengerJob }),
  z.object({ type: z.literal('job_removed'), id: z.string() }),
])
export type MessengerEvent = z.infer<typeof MessengerEvent>

const Clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Geçersiz saat')

/** Bildirim ve kendiliğinden yazma tercihleri; kullanıcı başına tektir, bütün cihazlarında geçerlidir. */
export const MessengerPrefs = z.object({
  /** Kilit ekranında mesajın içeriği de görünsün. Kapalıyken yalnız "Spark sana yazdı" yazar. */
  preview: z.boolean().default(false),
  /** Bildirim göndermeyen şefler; mesajları sohbete yine düşer. */
  muted: z.array(z.string()).max(50).default([]),
  /** Sessiz saat: mesaj sohbete düşer, telefon çalmaz; bitince tek bildirim gelir. */
  quiet: z.object({ on: z.boolean(), from: Clock, to: Clock }).default({ on: true, from: '23:00', to: '08:00' }),
  /** Kendiliğinden gelen bildirimlerin günlük sınırı; onaylar ve yazdığın mesajın yanıtı sayılmaz. */
  limit: z.number().int().min(1).max(50).default(10),
  /** SetGenie'nin günlük özeti. */
  digest: z.object({ on: z.boolean(), time: Clock }).default({ on: false, time: '09:00' }),
})
export type MessengerPrefs = z.infer<typeof MessengerPrefs>

/** Kullanıcının bir şeften istediği hatırlatma ya da düzenli mesaj. */
export const MessengerReminder = z.object({
  id: z.string(),
  chief: z.string(),
  text: z.string(),
  /** true: metin olduğu gibi gönderilmez, şef o an yeni bir mesaj yazar. */
  fresh: z.boolean(),
  repeat: Repeat,
  time: Clock,
  nextAt: z.string(),
})
export type MessengerReminder = z.infer<typeof MessengerReminder>

export const MessengerSettings = z.object({
  prefs: MessengerPrefs,
  reminders: MessengerReminder.array(),
  /** Tarayıcının bildirim aboneliği için gereken açık anahtar. */
  pushKey: z.string(),
  /** Studio'nun adresi; mesajlaşma ayrı bir adresten açıldıysa bağlantılar buraya gider. */
  studioUrl: z.string().nullable(),
})
export type MessengerSettings = z.infer<typeof MessengerSettings>

/** Tarayıcının PushSubscription.toJSON() çıktısı. */
export const PushSubscriptionInput = z.object({
  endpoint: z.string().url().max(2_000),
  keys: z.object({ p256dh: z.string().regex(/^[\w-]{80,100}={0,2}$/), auth: z.string().regex(/^[\w-]{20,30}={0,2}$/) }),
})
export type PushSubscriptionInput = z.infer<typeof PushSubscriptionInput>

/** Hesabın açık olduğu cihaz. */
export const AccountDevice = z.object({
  id: z.string(),
  name: z.string(),
  current: z.boolean(),
  push: z.boolean(),
  seenAt: z.string(),
  expiresAt: z.string(),
})
export type AccountDevice = z.infer<typeof AccountDevice>
