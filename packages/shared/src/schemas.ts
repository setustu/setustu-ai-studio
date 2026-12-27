// İstemciler (web, masaüstü, mobil) ile sunucu arasındaki sözleşme.
import { z } from 'zod'

/** Model katmanı. Hangi modele karşılık geldiği ağ geçidi yapılandırmasında durur. */
export const Tier = z.enum(['e', 'd', 'g'])
export type Tier = z.infer<typeof Tier>

export const SkillSummary = z.object({
  name: z.string(),
  group: z.string(),
  description: z.string(),
})
export type SkillSummary = z.infer<typeof SkillSummary>

/** Skill ayrıntısı: SKILL.md gövdesi (frontmatter hariç). */
export const SkillDetail = SkillSummary.extend({ body: z.string() })
export type SkillDetail = z.infer<typeof SkillDetail>

/** Kullanıcının panel tarayıcısında açtığı sayfa (okuma görünümü). */
export const BrowseRequest = z.object({ url: z.string().min(1).max(2000) })
export const BrowsePage = z.object({
  url: z.string(), finalUrl: z.string(), status: z.number().int(), title: z.string(), text: z.string(),
  links: z.array(z.object({ text: z.string(), href: z.string() })),
  frameable: z.boolean().optional(),
})
export type BrowsePage = z.infer<typeof BrowsePage>

/** Canlı tarayıcı (sunucudaki Chromium) için kullanıcı eylemleri. Koordinatlar sayfa görünümüne göredir. */
const Mods = z.array(z.enum(['Alt', 'Control', 'Meta', 'Shift'])).max(4).default([])
const Coord = z.number().min(0).max(10_000)
export const BrowserAction = z.discriminatedUnion('type', [
  z.object({ type: z.literal('navigate'), url: z.string().min(1).max(2000) }),
  z.object({ type: z.enum(['back', 'forward', 'reload', 'stop']) }),
  z.object({ type: z.enum(['down', 'up']), x: Coord, y: Coord, button: z.enum(['left', 'middle', 'right']).default('left'), clickCount: z.number().int().min(1).max(3).default(1), mods: Mods }),
  z.object({ type: z.literal('move'), x: Coord, y: Coord }),
  z.object({ type: z.literal('wheel'), x: Coord, y: Coord, dx: z.number().min(-5000).max(5000), dy: z.number().min(-5000).max(5000) }),
  z.object({ type: z.literal('key'), key: z.string().min(1).max(32), mods: Mods }),
  z.object({ type: z.literal('text'), text: z.string().min(1).max(5000) }),
  z.object({ type: z.literal('resize'), w: z.number().int().min(200).max(3000), h: z.number().int().min(200).max(3000), mobile: z.boolean().default(false) }),
])
export type BrowserAction = z.infer<typeof BrowserAction>
export const BrowserState = z.object({
  url: z.string(), title: z.string(), loading: z.boolean(), canGoBack: z.boolean(), canGoForward: z.boolean(),
  error: z.string().nullable(), width: z.number(), height: z.number(),
})
export type BrowserState = z.infer<typeof BrowserState>

/** Proje: işleri gruplar; talimatı projedeki her işin sistem metnine eklenir. */
export const Project = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  instructions: z.string(),
  createdAt: z.string(),
  /** Sahibi (kullanıcı e-postası). Eski kayıtlarda yok: yöneticinin sayılır. */
  ownerId: z.string().nullable().default(null),
})
export type Project = z.infer<typeof Project>

export const CreateProject = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(500).default(''),
  instructions: z.string().max(8000).default(''),
})
export type CreateProject = z.infer<typeof CreateProject>

// Varsayılansız: gönderilmeyen alan değişmez (partial() varsayılanları doldururdu).
export const UpdateProject = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().max(500).optional(),
  instructions: z.string().max(8000).optional(),
})
export type UpdateProject = z.infer<typeof UpdateProject>

/** Sohbet: araçsız konuşma. İş: plan, dosya, tarayıcı, terminal ve onaylarla çalışan ajan. */
export const JobMode = z.enum(['chat', 'work'])
export type JobMode = z.infer<typeof JobMode>

/**
 * Yetki düzeyi. ask: dosya yazma ve komut çalıştırma da onay bekler.
 * auto: ajan kendi çalışır; para harcayan, gönderen, yayınlayan adım onay bekler.
 * full: hiçbir adım beklemez.
 */
export const Permission = z.enum(['ask', 'auto', 'full'])
export type Permission = z.infer<typeof Permission>
export const SetPermission = z.object({ permission: Permission })

/** Masaüstü uygulamasının bildirdiği yerel çalışma klasörü. */
export const WorkspaceInfo = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(200),
  path: z.string().min(1).max(1000),
})
export type WorkspaceInfo = z.infer<typeof WorkspaceInfo>
export const RegisterWorkspaces = z.object({
  device: z.string().min(1).max(100),
  deviceName: z.string().max(200).default(''),
  platform: z.string().max(20).default(''),
  workspaces: WorkspaceInfo.array().max(100),
  /** Bu bilgisayarda Ollama'da yüklü modeller (eski uygulamalar göndermez). */
  models: z.string().max(200).regex(/^[\w.:@/-]+$/).array().max(200).default([]),
  /** Bu bilgisayarda Upscayl kurulu: görsel büyütebilir. */
  upscale: z.boolean().default(false),
})
export type RegisterWorkspaces = z.infer<typeof RegisterWorkspaces>
export const Workspace = WorkspaceInfo.extend({ device: z.string(), deviceName: z.string(), platform: z.string(), online: z.boolean() })
export type Workspace = z.infer<typeof Workspace>

/** Ağ geçidindeki model adı (claude-sonnet, chatgpt, ollama/qwen3:8b …). */
export const ModelName = z.string().trim().min(1).max(200).regex(/^[\w.:@/-]+$/, 'Geçersiz model adı')

/** İş başlığı: kullanıcı yeniden adlandırınca. */
export const JobTitle = z.string().trim().min(1, 'Ad boş olamaz').max(200)

export const CreateJobRequest = z.object({
  task: z.string().min(1).max(20_000),
  tier: Tier.default('d'),
  /** Katman yerine doğrudan bu model. */
  model: ModelName.optional(),
  skill: z.string().optional(),
  mode: JobMode.default('work'),
  projectId: z.string().optional(),
  permission: Permission.default('auto'),
  workspaceId: z.string().max(100).optional(),
  /** /api/uploads ile yüklenmiş ek kimlikleri. */
  attachments: z.array(z.string().uuid()).max(5).optional(),
})
export type CreateJobRequest = z.infer<typeof CreateJobRequest>

export const JobStatus = z.enum(['queued', 'running', 'needs_approval', 'done', 'failed', 'cancelled'])
export type JobStatus = z.infer<typeof JobStatus>

export const Usage = z.object({
  promptTokens: z.number().int().nonnegative(),
  completionTokens: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative().nullable(),
})
export type Usage = z.infer<typeof Usage>

export const Job = z.object({
  id: z.string(),
  task: z.string(),
  /** Kullanıcının verdiği ad; yoksa task gösterilir. */
  title: z.string().nullable().default(null),
  tier: Tier,
  /** İşe özel model; yoksa katmanın Ayarlar'daki modeli kullanılır. */
  model: z.string().nullable().default(null),
  /** Eski kayıtlarda alan yok: iş modu sayılır. */
  mode: JobMode.default('work'),
  projectId: z.string().nullable().default(null),
  /** Yerel çalışma alanı (masaüstü klasörü); yoksa iş sunucudaki iş klasöründe çalışır. */
  workspaceId: z.string().nullable().default(null),
  permission: Permission.default('auto'),
  /** İşi açan kullanıcı (e-posta). Eski kayıtlarda yok: yöneticinin sayılır. */
  ownerId: z.string().nullable().default(null),
  /** Departman sohbetinden açıldıysa departman; iş o departmanın uzmanlarını çalıştırabilir. */
  department: z.string().nullable().default(null),
  status: JobStatus,
  createdAt: z.string(),
  usage: Usage,
})
export type Job = z.infer<typeof Job>

/** Onay kapısı: para harcayan, gönderen veya yayınlayan her adım burada durur. */
export const ApprovalRequest = z.object({
  id: z.string(),
  jobId: z.string(),
  action: z.string(),
  reason: z.string(),
})
export type ApprovalRequest = z.infer<typeof ApprovalRequest>

export const ApprovalDecision = z.object({ approved: z.boolean(), note: z.string().max(2000).optional() })
export type ApprovalDecision = z.infer<typeof ApprovalDecision>

/** İşe eklenen kullanıcı mesajı: iş çalışıyorsa ajana yön verir, bitmişse konuşmayı sürdürür. */
export const SendMessageRequest = z.object({
  content: z.string().min(1).max(20_000),
  /** Bitmiş işi sürdürürken katmanı değiştirmek için. */
  tier: Tier.optional(),
  /** Bitmiş işi sürdürürken Sohbet ↔ İş geçişi; konuşma geçmişi korunur. */
  mode: JobMode.optional(),
  attachments: z.array(z.string().uuid()).max(5).optional(),
})
export type SendMessageRequest = z.infer<typeof SendMessageRequest>

/** İşi yeniden adlandırma ve modelini değiştirme. model: null katmana döner; title: null özgün göreve döner. */
export const UpdateJobRequest = z.object({
  title: JobTitle.nullable().optional(),
  model: ModelName.nullable().optional(),
  tier: Tier.optional(),
}).refine((u) => u.title !== undefined || u.model !== undefined || u.tier !== undefined, 'Değişiklik yok')
export type UpdateJobRequest = z.infer<typeof UpdateJobRequest>

/** Ağ geçidinin sunduğu modeller ve katmanların eşlendiği adlar. */
export const ModelList = z.object({ models: z.array(z.string()), tiers: z.object({ e: z.string(), d: z.string(), g: z.string() }), message: z.string().nullable() })
export type ModelList = z.infer<typeof ModelList>

/** Listede gösterilecek ad. */
export const jobTitle = (j: Pick<Job, 'task' | 'title'>): string => j.title || j.task

/** Yüklenen ek (henüz bir işe bağlanmamış). */
export const Upload = z.object({ id: z.string().uuid(), name: z.string(), bytes: z.number().int().nonnegative() })
export type Upload = z.infer<typeof Upload>

export const SendMessageResult = z.object({ mode: z.enum(['steered', 'continued']) })
export type SendMessageResult = z.infer<typeof SendMessageResult>

export const PlanItem = z.object({
  content: z.string().min(1).max(300),
  status: z.enum(['pending', 'in_progress', 'completed']),
})
export type PlanItem = z.infer<typeof PlanItem>

/** İş klasöründeki bir çıktı dosyası. version: kaçıncı yazım (1'den başlar). */
export const FileEntry = z.object({
  path: z.string(),
  version: z.number().int().positive(),
  bytes: z.number().int().nonnegative(),
  updatedAt: z.string(),
})
export type FileEntry = z.infer<typeof FileEntry>

/** SSE ile istemcilere giden iş olayları. */
export const JobEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('status'), status: JobStatus }),
  z.object({
    type: z.literal('user_message'), content: z.string(), /** ISO zaman */ at: z.string().optional(),
    /** Mesaja eklenen dosyaların iş klasöründeki yolları. */
    attachments: z.array(z.string()).optional(),
  }),
  z.object({ type: z.literal('message'), role: z.enum(['assistant', 'tool']), content: z.string(), at: z.string().optional() }),
  z.object({ type: z.literal('tool_call'), tool: z.string(), input: z.unknown() }),
  z.object({ type: z.literal('plan'), items: z.array(PlanItem) }),
  z.object({ type: z.literal('file'), path: z.string(), version: z.number().int().positive(), bytes: z.number().int().nonnegative() }),
  z.object({ type: z.literal('approval'), request: ApprovalRequest }),
  z.object({ type: z.literal('usage'), usage: Usage }),
  z.object({ type: z.literal('error'), message: z.string() }),
  /** Hafıza haritası değişti: eklenen ve silinen olgular (metin). */
  z.object({ type: z.literal('memory'), added: z.array(z.string()), removed: z.array(z.string()) }),
  /** Bağlam sıkıştırıldı: eski araç çıktıları kırpıldı ya da eski kısım durum özetine çevrildi (tahmini token). */
  z.object({ type: z.literal('compacted'), mode: z.enum(['clipped', 'summarized']), before: z.number().int(), after: z.number().int() }),
  z.object({
    type: z.literal('browse'), url: z.string(), finalUrl: z.string(), status: z.number().int(), title: z.string(), text: z.string(),
    links: z.array(z.object({ text: z.string(), href: z.string() })),
    frameable: z.boolean().optional(),
  }),
  z.object({ type: z.literal('terminal'), command: z.string(), exitCode: z.number().int(), stdout: z.string(), stderr: z.string(), ms: z.number().nonnegative() }),
  /** İşin alt adımında çalışan uzman ajan. text: başlarken verilen görev, bitince raporu, olmadıysa nedeni. */
  z.object({ type: z.literal('specialist'), run: z.string(), id: z.string(), name: z.string(), state: z.enum(['started', 'done', 'failed']), text: z.string() }),
  /** Modelin yazmakta olduğu yanıtın yeni parçası. Geçicidir: kaydedilmez, ardından tam 'message' gelir. */
  z.object({ type: z.literal('delta'), text: z.string() }),
])
export type JobEvent = z.infer<typeof JobEvent>


/** Katman → ağ geçidindeki model adı. Boş metin: `tier-<k>` takma adı gider. */
export const TierModels = z.object({ e: z.string().max(200), d: z.string().max(200), g: z.string().max(200) })
export type TierModels = z.infer<typeof TierModels>

const HttpUrl = z.string().url().max(500).refine((u) => /^https?:\/\//.test(u), 'http veya https adresi olmalı')

/** Sunucu ayarlarının istemciye giden hali. Anahtarın kendisi asla dönmez. */
export const TokenBudget = z.number().int().min(10_000).max(100_000_000)

export const Settings = z.object({
  gatewayUrl: HttpUrl,
  hasKey: z.boolean(),
  models: TierModels,
  budgetUsd: z.number().positive().max(1000),
  /** Çalıştırma başına token tavanı (giriş + çıkış); aşılınca iş durur. */
  tokenBudget: TokenBudget,
  maxSteps: z.number().int().min(1).max(200),
  /** Görsel modeli: chatgpt (ChatGPT hesabı) ya da openai/<ad> (OpenAI API). */
  imageModel: z.string().max(200),
  /** OpenRouter anahtarı kayıtlı mı (anahtarın kendisi dönmez). */
  hasOpenrouterKey: z.boolean(),
  /** Model seçicide görünen OpenRouter modelleri: openrouter/<sağlayıcı>/<ad>. */
  openrouterModels: z.array(z.string()),
})
export type Settings = z.infer<typeof Settings>

export const OpenrouterModelName = z.string().trim().max(200).regex(/^openrouter\/[\w.:@-]+\/[\w.:@/-]+$/, 'openrouter/<sağlayıcı>/<ad> olmalı')
/** OpenRouter kataloğundaki bir model (ücret bilgisi arayüze gitmez; liste ucuzdan pahalıya sıralıdır). */
export const OpenrouterModel = z.object({ id: z.string(), name: z.string(), context: z.number().nullable(), tools: z.boolean(), free: z.boolean() })
export type OpenrouterModel = z.infer<typeof OpenrouterModel>

/** Ayar güncellemesi. gatewayKey yalnız yazılır; boş metin anahtarı siler. */
export const SettingsUpdate = z.object({
  gatewayUrl: HttpUrl.optional(),
  gatewayKey: z.string().max(500).optional(),
  models: TierModels.partial().optional(),
  budgetUsd: z.number().positive().max(1000).optional(),
  tokenBudget: TokenBudget.optional(),
  maxSteps: z.number().int().min(1).max(200).optional(),
  imageModel: z.string().trim().max(200).regex(/^(chatgpt|openai\/\S+)$/, 'chatgpt ya da openai/<ad> olmalı').optional(),
  /** Yalnız yazılır; boş metin anahtarı siler. */
  openrouterKey: z.string().trim().max(500).regex(/^[\w-]*$/, 'Geçersiz OpenRouter anahtarı').optional(),
  openrouterModels: z.array(OpenrouterModelName).max(50).optional(),
})
export type SettingsUpdate = z.infer<typeof SettingsUpdate>

/** Studio'nun e-posta (SMTP) hesabı. Şifre yalnız yazılır, geri okunmaz. */
export const MailSettings = z.object({ host: z.string(), port: z.number().int(), user: z.string(), fromName: z.string(), fromAddress: z.string(), hasPass: z.boolean(),
  /** Sorun bildirimlerinin gideceği adres; boşsa bildirim gönderilmez. */
  alertTo: z.string(), alertError: z.string().nullable() })
export type MailSettings = z.infer<typeof MailSettings>
export const MailUpdate = z.object({
  host: z.string().trim().toLowerCase().max(200).regex(/^[a-z0-9.-]+$/, 'Sunucu adı geçersiz (örnek: smtp.ornek.com)'),
  port: z.number().int().min(1, 'Bağlantı noktası geçersiz').max(65535, 'Bağlantı noktası geçersiz'),
  user: z.string().trim().max(200),
  /** Boşsa kayıtlı şifre korunur; sunucu ya da kullanıcı değiştiyse yeniden yazılmalıdır. */
  pass: z.string().max(500).optional(),
  fromName: z.string().trim().min(1, 'Gönderen adı boş').max(100).regex(/^[^\r\n<>"]*$/, 'Gönderen adında geçersiz karakter var'),
  fromAddress: z.email('Gönderen adresi geçersiz').max(200),
}).strict()
export type MailUpdate = z.infer<typeof MailUpdate>
export const MailAlerts = z.object({ to: z.union([z.literal(''), z.email('Bildirim adresi geçersiz').max(200)]) }).strict()
export const MailTest = z.object({ to: z.email('Alıcı adresi geçersiz').max(200) }).strict()

/** Bağlantı denemesi sonucu. tools: ağ geçidinin araç çağrısını kabul edip etmediği. */
export const ConnectionTest = z.object({
  ok: z.boolean(),
  status: z.number().int().nullable(),
  models: z.array(z.string()),
  tools: z.enum(['supported', 'unsupported', 'unknown']),
  message: z.string(),
})
export type ConnectionTest = z.infer<typeof ConnectionTest>

// --- Bilge (TÜBİTAK BİLGEM) çeviri modeli ve geri bildirim

const BILGE_MAX_TEXT = 20_000
export const BilgeTarget = z.enum(['tr', 'en'])
export type BilgeTarget = z.infer<typeof BilgeTarget>

export const BilgeTranslateRequest = z.object({
  text: z.string().trim().min(1, 'Çevrilecek metin boş').max(BILGE_MAX_TEXT, `Metin en çok ${BILGE_MAX_TEXT} karakter olabilir`),
  target: BilgeTarget,
})
export type BilgeTranslateRequest = z.infer<typeof BilgeTranslateRequest>

export const BilgeTranslation = z.object({ model: z.string(), output: z.string(), ms: z.number().int() })
export type BilgeTranslation = z.infer<typeof BilgeTranslation>

/** Bilge'nin durumu: Gateway'de model yüklü mü. */
export const BilgeStatus = z.object({ model: z.string(), available: z.boolean(), message: z.string() })
export type BilgeStatus = z.infer<typeof BilgeStatus>

export const BilgeFeedbackInput = z.object({
  model: z.string().min(1).max(200),
  target: BilgeTarget,
  source: z.string().min(1).max(BILGE_MAX_TEXT),
  output: z.string().max(BILGE_MAX_TEXT * 2),
  rating: z.enum(['good', 'bad']),
  correction: z.string().max(BILGE_MAX_TEXT * 2).optional(),
  note: z.string().max(2000).optional(),
})
export type BilgeFeedbackInput = z.infer<typeof BilgeFeedbackInput>
export const BilgeFeedback = BilgeFeedbackInput.extend({ id: z.string(), createdAt: z.string() })
export type BilgeFeedback = z.infer<typeof BilgeFeedback>

/** Hafıza haritası: sohbetler arası taşınan olgular. */
export const COMPANY_MAX = 4_000
/** Kullanıcının yazdığı şirket bilgileri; bütün ekip liderlerine her zaman verilir. */
export const CompanyInfo = z.object({ text: z.string().trim().max(COMPANY_MAX, 'Metin çok uzun') })
/** SETPROJECT bağlantısı: ekip liderleri şirket verisini kişinin oradaki yetkisiyle okur. unavailable: sunucuda SETPROJECT ayarı yok. */
export const SetprojectLink = z.object({
  state: z.enum(['unavailable', 'off', 'on', 'expired']), host: z.string(), email: z.string().nullable(), until: z.string().nullable(),
})
export type SetprojectLink = z.infer<typeof SetprojectLink>
export const MEMORY_CATEGORIES = ['kimlik', 'iş', 'marka', 'proje', 'tercih', 'ilgi', 'kişiler', 'diğer'] as const
export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number]
export const MemoryFact = z.object({
  id: z.string(),
  text: z.string().min(1).max(300),
  category: z.enum(MEMORY_CATEGORIES).default('diğer'),
  /** 3: her konuşmada gerekli (ad, şirket); 2: sık işe yarar; 1: ayrıntı. */
  importance: z.number().int().min(1).max(3).default(2),
  /** İlgili varlıklar: kişi, marka, proje, takım adları. Haritayı bağlayan düğümler. */
  related: z.array(z.string().max(80)).max(10).default([]),
  createdAt: z.string(),
  updatedAt: z.string().optional(),
  /** Hangi işte öğrenildi. */
  jobId: z.string().nullable(),
  /** Kimin hafızası. Eski kayıtlarda yok: yöneticinin sayılır. */
  owner: z.string().nullable().default(null),
})
export type MemoryFact = z.infer<typeof MemoryFact>

// --- Zamanlanmış görevler

const isTimeZone = (tz: string): boolean => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true } catch { return false } }
const isDate = (s: string): boolean => { const d = new Date(`${s}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s) }

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/

/**
 * Tekrar. days: seçili haftanın günleri (1 pazartesi … 7 pazar); everyHours verilirse o gün, başlangıç saatinden
 * gece yarısına kadar aralıkla sürer. monthly: ay o kadar uzun değilse ayın son günü.
 */
export const Repeat = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('once'), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Geçersiz tarih').refine(isDate, 'Geçersiz tarih') }),
  z.object({
    kind: z.literal('days'),
    days: z.array(z.number().int().min(1).max(7)).min(1, 'En az bir gün seçin').max(7).transform((d) => [...new Set(d)].sort()),
    everyHours: z.number().int().min(1).max(12).nullable(),
    /** Başlangıç saatinden başka, aynı gün çalışılacak saatler (sosyal medya hesapları kullanır). */
    times: z.array(z.string().regex(CLOCK, 'Geçersiz saat')).max(8).optional(),
  }),
  z.object({ kind: z.literal('monthly'), day: z.number().int().min(1).max(31) }),
])
export type Repeat = z.infer<typeof Repeat>

export const ScheduleInput = z.object({
  name: z.string().trim().min(1, 'Ad boş olamaz').max(80),
  task: z.string().trim().min(1, 'Görev boş olamaz').max(20_000),
  skill: z.string().max(200).nullable(),
  projectId: z.string().max(100).nullable(),
  tier: Tier,
  /** Verilirse görev genel ajanla değil, kodla yönetilen akışla çalışır (yalnız yönetici kurar). Skill, proje, model ve yetki yok sayılır; task ek yönlendirmedir. */
  flow: z.enum(['social']).nullable().default(null),
  /** Tam yetki yok: kimse başında değilken harcama, gönderme ve yayın onay bekler. Tek istisna, kendi denetçi ve onay ajanları olan sosyal medya akışıdır. */
  permission: z.enum(['ask', 'auto']),
  repeat: Repeat,
  /** Yerel saat, SS:DD. */
  time: z.string().regex(CLOCK, 'Geçersiz saat'),
  timeZone: z.string().max(64).refine(isTimeZone, 'Geçersiz saat dilimi'),
})
export type ScheduleInput = z.infer<typeof ScheduleInput>

/** Bir çalışma ya da neden çalışmadığı. */
export const ScheduleRun = z.object({
  at: z.string(),
  jobId: z.string().nullable(),
  /** İş açılmadıysa nedeni. */
  note: z.string().nullable(),
  /** İşin şimdiki durumu (yalnız listelemede); iş silindiyse null. */
  status: JobStatus.nullable().default(null),
})
export type ScheduleRun = z.infer<typeof ScheduleRun>

export const Schedule = ScheduleInput.extend({
  id: z.string(),
  /** Sosyal medya hesabına bağlı görev: saatleri hesap ayarlarından gelir, elle düzenlenmez. */
  accountId: z.string().nullable().default(null),
  ownerId: z.string().nullable(),
  enabled: z.boolean(),
  /** Studio'nun kendisi durdurduysa nedeni. */
  pausedReason: z.string().nullable(),
  nextRunAt: z.string().nullable(),
  createdAt: z.string(),
  /** En yeni önce. */
  runs: z.array(ScheduleRun),
})
export type Schedule = z.infer<typeof Schedule>

/** Düzenleme (bütün alanlar) ya da yalnız aç/kapat. */
export const UpdateSchedule = z.union([z.object({ enabled: z.boolean() }).strict(), ScheduleInput])
export type UpdateSchedule = z.infer<typeof UpdateSchedule>
