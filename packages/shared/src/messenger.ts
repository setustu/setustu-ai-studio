// Mesajlaşma: kullanıcının şeflerle yazışması. Her kullanıcının her şefle tek ve kalıcı bir sohbeti vardır.
import { z } from 'zod'
import { ApprovalRequest, JobStatus } from './schemas.ts'

/** Uygulamanın görünen adı; yalnız burada durur. */
export const MESSENGER_NAME = 'SetMessenger'

export const MESSENGER_MAX_TEXT = 8_000

export const MessengerMessage = z.object({
  id: z.string(),
  /** Sohbet içindeki sıra, 1'den başlar. */
  seq: z.number().int().positive(),
  at: z.string(),
  /** 'user' ya da yazan şefin kimliği. */
  from: z.string(),
  /**
   * text: düz mesaj. proposal: "bu işi başlatayım mı" kartı. handoff: Cin ya da Set isteği başka şefe iletti.
   * job: iş bitti, yarıda kaldı ya da durduruldu. approval: iş onay bekliyor. error: yanıt gelemedi.
   */
  kind: z.enum(['text', 'proposal', 'handoff', 'job', 'approval', 'error']).default('text'),
  text: z.string(),
  /** handoff: isteğin iletildiği şef. */
  chief: z.string().optional(),
  /** proposal ve job: işin adı. */
  title: z.string().optional(),
  /** proposal ve approval. expired: artık geçerli değil. */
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
})
export type MessengerThread = z.infer<typeof MessengerThread>

/** Sohbetten başlatılmış iş. */
export const MessengerJob = z.object({
  id: z.string(),
  chief: z.string(),
  title: z.string(),
  status: JobStatus,
  at: z.string(),
  progress: z.object({ done: z.number().int(), total: z.number().int(), current: z.string().nullable() }).nullable().default(null),
})
export type MessengerJob = z.infer<typeof MessengerJob>

export const MessengerOverview = z.object({ threads: MessengerThread.array(), jobs: MessengerJob.array() })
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
  z.object({ type: z.literal('typing'), chief: z.string(), on: z.boolean() }),
  /** Yazılmakta olan yanıtın yeni parçası; kaydedilmez. */
  z.object({ type: z.literal('delta'), chief: z.string(), text: z.string() }),
  z.object({ type: z.literal('read'), chief: z.string(), seq: z.number().int() }),
  z.object({ type: z.literal('cleared'), chief: z.string() }),
  z.object({ type: z.literal('job'), job: MessengerJob }),
  z.object({ type: z.literal('job_removed'), id: z.string() }),
])
export type MessengerEvent = z.infer<typeof MessengerEvent>
