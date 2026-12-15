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

export const CreateJobRequest = z.object({
  task: z.string().min(1).max(20_000),
  tier: Tier.default('d'),
  skill: z.string().optional(),
  mode: JobMode.default('work'),
  projectId: z.string().optional(),
  permission: Permission.default('auto'),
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
  tier: Tier,
  /** Eski kayıtlarda alan yok: iş modu sayılır. */
  mode: JobMode.default('work'),
  projectId: z.string().nullable().default(null),
  permission: Permission.default('auto'),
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
})
export type SendMessageRequest = z.infer<typeof SendMessageRequest>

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
  z.object({ type: z.literal('user_message'), content: z.string() }),
  z.object({ type: z.literal('message'), role: z.enum(['assistant', 'tool']), content: z.string() }),
  z.object({ type: z.literal('tool_call'), tool: z.string(), input: z.unknown() }),
  z.object({ type: z.literal('plan'), items: z.array(PlanItem) }),
  z.object({ type: z.literal('file'), path: z.string(), version: z.number().int().positive(), bytes: z.number().int().nonnegative() }),
  z.object({ type: z.literal('approval'), request: ApprovalRequest }),
  z.object({ type: z.literal('usage'), usage: Usage }),
  z.object({ type: z.literal('error'), message: z.string() }),
  z.object({
    type: z.literal('browse'), url: z.string(), finalUrl: z.string(), status: z.number().int(), title: z.string(), text: z.string(),
    links: z.array(z.object({ text: z.string(), href: z.string() })),
    frameable: z.boolean().optional(),
  }),
  z.object({ type: z.literal('terminal'), command: z.string(), exitCode: z.number().int(), stdout: z.string(), stderr: z.string(), ms: z.number().nonnegative() }),
])
export type JobEvent = z.infer<typeof JobEvent>


/** Katman → ağ geçidindeki model adı. Boş metin: `tier-<k>` takma adı gider. */
export const TierModels = z.object({ e: z.string().max(200), d: z.string().max(200), g: z.string().max(200) })
export type TierModels = z.infer<typeof TierModels>

const HttpUrl = z.string().url().max(500).refine((u) => /^https?:\/\//.test(u), 'http veya https adresi olmalı')

/** Sunucu ayarlarının istemciye giden hali. Anahtarın kendisi asla dönmez. */
export const Settings = z.object({
  gatewayUrl: HttpUrl,
  hasKey: z.boolean(),
  models: TierModels,
  budgetUsd: z.number().positive().max(1000),
  maxSteps: z.number().int().min(1).max(200),
})
export type Settings = z.infer<typeof Settings>

/** Ayar güncellemesi. gatewayKey yalnız yazılır; boş metin anahtarı siler. */
export const SettingsUpdate = z.object({
  gatewayUrl: HttpUrl.optional(),
  gatewayKey: z.string().max(500).optional(),
  models: TierModels.partial().optional(),
  budgetUsd: z.number().positive().max(1000).optional(),
  maxSteps: z.number().int().min(1).max(200).optional(),
})
export type SettingsUpdate = z.infer<typeof SettingsUpdate>

/** Bağlantı denemesi sonucu. tools: ağ geçidinin araç çağrısını kabul edip etmediği. */
export const ConnectionTest = z.object({
  ok: z.boolean(),
  status: z.number().int().nullable(),
  models: z.array(z.string()),
  tools: z.enum(['supported', 'unsupported', 'unknown']),
  message: z.string(),
})
export type ConnectionTest = z.infer<typeof ConnectionTest>
