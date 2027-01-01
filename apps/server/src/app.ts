// HTTP API. Kimlik doğrulama henüz yok (ADR 0001, açık karar 2): sunucu yalnız 127.0.0.1'de dinler.
import { latestDownload, readBackupStatus } from './backup-status.ts'
import { createReadStream, readFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { extname, join } from 'node:path'
import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'
import { streamSSE } from 'hono/streaming'
import { CHIEFS, CompanyInfo, BlogTopicInput, BlogUpdate, MailAlerts, MailTest, MailUpdate, NewsRunRequest, NewsUpdate, SocialAccountInput, SocialAccountUpdate, SOCIAL_PLATFORM_LABEL, VIDEO_PLATFORMS, type SocialAccountRecord, ApprovalDecision, BilgeFeedbackInput, BilgeTranslateRequest, BrowserAction, BrowseRequest, CreateJobRequest, RegisterWorkspaces, SetPermission, CreateProject, SendMessageRequest, SettingsUpdate, UpdateJobRequest, UpdateProject, UpdateSchedule, ScheduleInput, ModelName, type Schedule, type ModelList, type OpenrouterModel, type JobEvent, type JobMode, type Tier, type Usage } from '@setustu/shared'
import type { Registry, SpecialistEntry } from '@setustu/skills'
import { getConnInfo } from '@hono/node-server/conninfo'
import type { DesktopBrowsers } from './desktop.ts'
import { browserSession, browserTools } from './browser-tools.ts'
import type { BrowserEvent, RemoteBrowsers } from './browser.ts'
import { ProjectStore } from './projects.ts'
import { sendMail } from './mail/mailer.ts'
import { Watcher } from './watch.ts'
import { planBlog, planMail, writeBlog, type BlogDeps } from './blog/flow.ts'
import { BlogRunner } from './blog/runner.ts'
import { BlogSite } from './blog/site.ts'
import { BlogStore } from './blog/store.ts'
import { runNews } from './news/flow.ts'
import { NewsRunner } from './news/runner.ts'
import { NewsSite } from './news/site.ts'
import { NewsStore } from './news/store.ts'
import { runSocial } from './social/flow.ts'
import { SocialStore, syncSchedule } from './social/store.ts'
import { MAX_PER_USER, nextRun, REOPENED, Scheduler, ScheduleStore } from './schedules.ts'
import { BILGE_DEFAULT_MODEL, BilgeError, exportMarkdown, FeedbackStore, translate as bilgeTranslate } from './bilge.ts'
import {
  approvalTool, browseTool, chatPrompt, fileTools, parseProsePatterns, withImageTextCheck, withProseCheck, gatewayClient, downloadFile, imageTool, visit, withProject, listFiles, planTool, readVersion, runAgent, writeVersioned, scriptTool, skillTools, systemPrompt, terminalTool,
  SUMMARY_MARK, type ChatMessage, type CompactOptions, type ImagePart, type InboxMessage, type ModelClient, type ProsePattern, type Sandbox,
} from '@setustu/agent'
import { imageFinisher, imagePreview, logoKind } from './finish-image.ts'
import { extractMemory, memoryPrompt, type MemoryStore, type NewFact } from './memory.ts'
import { CompanyStore } from './company.ts'
import { Inbox, type MailLink } from './inbox/inbox.ts'
import { inboxRoutes } from './inbox/routes.ts'
import { InboxStore } from './inbox/store.ts'
import { SetprojectData } from './setproject-data.ts'
import { memoryFromWords } from './memory-check.ts'
import { authRoutes, isHost, requireAuth, type AuthOptions } from './auth.ts'
import { isProvider, type Accounts } from './accounts.ts'
import { localScriptTool, submissionNote, withStoreGate, type ScriptHost } from './workspace-scripts.ts'
import { upscaleTool } from './upscale-tool.ts'
import { LOCAL_PREFIX, localModelFetch, workspacePrompt, workspaceTools, type LocalWorkspaces } from './workspaces.ts'
import { indexJob, recallBlock, type SearchIndex } from './recall.ts'
import { JobStore, TERMINAL } from './jobs.ts'
import { MAIL_CHIEF, Messenger } from './messenger/engine.ts'
import { departmentPrompt, specialistTool } from './specialists.ts'
import { messengerRoutes } from './messenger/routes.ts'
import { MessengerStore } from './messenger/store.ts'
import { Notifier, NotifyStore } from './messenger/notify.ts'
import { WORK_ONLY, canSee, LOCAL, type Viewer } from './owner.ts'
import type { Persistence } from './persistence.ts'
import { DEFAULT_TOKEN_BUDGET, merge, openrouterCatalog, settingsImages, testConnection, type SettingsStore } from './settings.ts'

export interface Deps {
  registry: Registry
  model: ModelClient
  sandbox: Sandbox
  jobsDir: string
  allowedOrigins: string[]
  /** Her çalıştırma için bütçe tavanı (ABD doları). */
  budgetUsd?: number
  /** Ayar deposu yoksa çalıştırma başına token tavanı. */
  tokenBudget?: number
  persistence?: Persistence
  /** Sohbetler arası hafıza haritası. */
  memory?: MemoryStore
  /** Verilirse /api/* oturum ister (yayın ortamı). */
  auth?: AuthOptions
  /** Geçmiş konuşmalarda tam metin arama dizini. */
  search?: SearchIndex
  /** Bağlam sıkıştırma eşikleri; verilmezse COMPACT. */
  compact?: CompactOptions
  /** Arayüzden değiştirilebilen ayarlar. Verilirse bütçe ve adım sınırı her çalıştırmada buradan okunur. */
  settings?: SettingsStore
  fetchImpl?: typeof fetch
  projects?: ProjectStore
  schedules?: ScheduleStore
  /** Haber akışının ayarları ve geçmişi. */
  news?: NewsStore
  /** Blog akışının ayarları, haftalık planı ve geçmişi. */
  blog?: BlogStore
  /** Stüdyonun dış adresi; konu e-postasındaki bağlantı için. */
  publicUrl?: string
  /** Sosyal medya hesapları ve gönderi geçmişi. */
  social?: SocialStore
  /** Şeflerle yazışmalar; verilmezse bellekte. */
  messenger?: MessengerStore
  /** Kullanıcının yazdığı şirket bilgileri; verilmezse bellekte. */
  company?: CompanyStore
  /** Set'in okuduğu posta kutuları; verilmezse bellekte. */
  inbox?: InboxStore
  /** Posta sunucusu bağlantısı; yalnız denemede değiştirilir. */
  mailLink?: Partial<MailLink>
  /** Departmanların uzman ajanları; departman sohbetinden açılan işte çalışır. */
  specialists?: SpecialistEntry[]
  /** Bildirim abonelikleri ve tercihler; verilmezse bellekte. */
  notify?: NotifyStore
  /** Mesajlaşmanın ayrı adresi, ör. https://mesaj.ornek.com. Yalnız mesajlaşma ve giriş sayfasını açar. */
  messengerUrl?: string
  /** Canlı tarayıcı; verilmezse panel yalnız okuma görünümünü kullanır. */
  browsers?: RemoteBrowsers
  /** Masaüstü uygulamasının gömülü tarayıcısı; bağlıyken ajan onu kullanır. */
  desktop?: DesktopBrowsers
  /** Bilge çeviri modeli (Gateway model kimliği) ve yerel değerlendirme kaydı. */
  bilge?: { model?: string; feedback: FeedbackStore }
  /** Claude/ChatGPT CLI oturumlarını arayüzden bağlama. */
  accounts?: Accounts
  /** Masaüstü uygulamalarının bildirdiği yerel çalışma klasörleri. */
  workspaces?: LocalWorkspaces
  /** deploy/backup.sh'ın yazdığı yedek durum dosyası; verilmezse yedek durumu 'off'. */
  backupStatusFile?: string
  /** Gözcünün hangi sorunu bildirdiğini tuttuğu dosya. */
  watchFile?: string
  /** PDF metni çıkarıcı; verilmezse pdftotext. */
  pdfText?: (data: Buffer) => Promise<string>
}

/** Çalışan işin bellekteki durumu. */
interface RunState {
  running: boolean
  inbox: Array<string | InboxMessage>
  controller?: AbortController | undefined
  history?: ChatMessage[]
  /** İş silindi: döngü bitince kayıt ve dizin güncellenmez. */
  deleted?: boolean
  /** Ajan bu çalıştırmada hafıza etiketi yazdı: bitince kullanıcının sözlerine bakılır. */
  memoryHint?: boolean
  /** Önceki çalıştırmalarda ele alınmış kullanıcı mesajı sayısı. */
  heard?: number
}

/** Bir işe bağlanmayı bekleyen yüklenmiş dosya (bellekte, 1 saat). PDF'in metni yüklemede çıkarılır. */
interface PendingUpload { owner: string; name: string; data: Buffer; at: number; kind: UploadKind; text?: string; mime?: ImagePart['mime'] }
type UploadKind = 'text' | 'pdf' | 'image'
/** Tür başına üst sınır. Görsel: modeller ~5 MB base64 kabul eder. */
export const UPLOAD_LIMITS: Record<UploadKind, number> = { text: 2 * 1024 * 1024, pdf: 15 * 1024 * 1024, image: 3_750_000 }
const LIMIT_TEXT: Record<UploadKind, string> = { text: '2 MB', pdf: '15 MB', image: '3,75 MB' }
const UPLOAD_TTL_MS = 60 * 60 * 1000
const UPLOADS_PER_USER = 10
/** Model mesajına gömülen ek metninin toplam sınırı (karakter). */
const INLINE_BUDGET = 30_000

/** Metin dosyası mı: geçerli UTF-8 ve NUL baytı yok. */
/** Dosyanın türünü içeriğinden (uzantıdan değil) belirler; tanınmazsa null. */
export function sniff(data: Buffer): { kind: 'pdf' } | { kind: 'image'; mime: ImagePart['mime'] } | { kind: 'text' } | null {
  const head = (n: number) => data.subarray(0, n)
  if (head(5).toString('latin1') === '%PDF-') return { kind: 'pdf' }
  if (head(8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { kind: 'image', mime: 'image/png' }
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return { kind: 'image', mime: 'image/jpeg' }
  if (/^GIF8[79]a$/.test(head(6).toString('latin1'))) return { kind: 'image', mime: 'image/gif' }
  if (head(4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP') return { kind: 'image', mime: 'image/webp' }
  return asText(data) === null ? null : { kind: 'text' }
}

/** PDF'in metnini poppler'ın pdftotext aracıyla çıkarır (ek bağımlılık yok; konteynerde kurulu). */
export async function pdftotext(data: Buffer): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'pdf-'))
  try {
    await writeFile(join(dir, 'in.pdf'), data)
    return await new Promise<string>((resolve, reject) => {
      execFile('pdftotext', ['-enc', 'UTF-8', '-layout', '-q', join(dir, 'in.pdf'), '-'], { timeout: 30_000, maxBuffer: 20 * 1024 * 1024 }, (err, stdout) => {
        if (err) reject((err as NodeJS.ErrnoException).code === 'ENOENT' ? new Error('PDF desteği bu sunucuda kurulu değil (pdftotext yok).') : new Error('PDF okunamadı; dosya bozuk ya da şifreli olabilir.'))
        else resolve(stdout)
      })
    })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export function asText(data: Buffer): string | null {
  if (data.subarray(0, 8192).includes(0)) return null
  try { return new TextDecoder('utf-8', { fatal: true }).decode(data).replace(/^\uFEFF/, '') } catch { return null }
}

/** Dosya adını tek parça, güvenli bir ada çevirir (yol ayırıcı ve denetim karakteri yok). */
export function safeName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  const clean = base.replace(/[\u0000-\u001f<>:"|?*]/g, '').replace(/^\.+/, '').trim().slice(0, 120)
  return clean || 'ek.txt'
}

/** Türkçe büyük/küçük harf ve aksan farkını yok sayan arama metni. */
const fold = (s: string) => s.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i')

const MIME: Record<string, string> = {
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp',
  '.html': 'text/html; charset=utf-8', '.pdf': 'application/pdf',
}

/** İş olay akışında boşta kalınca gönderilen ping aralığı. */
const PING_MS = Number(process.env.STUDIO_SSE_PING_MS) || 20_000

export function createApp(d: Deps) {
  const store = new JobStore(d.persistence)
  const projects = d.projects ?? ProjectStore.memory()
  const schedules = d.schedules ?? ScheduleStore.memory()
  const news = d.news ?? new NewsStore()
  const blog = d.blog ?? new BlogStore()
  const social = d.social ?? new SocialStore()
  const states = new Map<string, RunState>()
  const state = (id: string): RunState => {
    let s = states.get(id)
    if (!s) { s = { running: false, inbox: [] }; states.set(id, s) }
    return s
  }
  const jobDir = (id: string) => join(d.jobsDir, id)

  const uploads = new Map<string, PendingUpload>()
  function sweepUploads(): void {
    const old = Date.now() - UPLOAD_TTL_MS
    for (const [k, u] of uploads) if (u.at < old) uploads.delete(k)
  }
  /** Kullanıcının bekleyen eklerini alır ve listeden çıkarır; biri yoksa hata metni döner. */
  function takeUploads(owner: string, ids: string[] | undefined): PendingUpload[] | string {
    if (!ids?.length) return []
    sweepUploads()
    const out: PendingUpload[] = []
    for (const id of ids) {
      const u = uploads.get(id)
      if (!u || u.owner !== owner) return 'Ek bulunamadı; süresi dolmuş olabilir, yeniden ekle.'
      out.push(u)
    }
    for (const id of ids) uploads.delete(id)
    return out
  }
  /**
   * Ekleri iş klasörüne (ekler/) yazar. inline: içerik model mesajına gömülür (sohbet ya da yerel klasör işi,
   * ajan sunucudaki iş klasörünü okuyamaz); değilse ajana read_file ile okuması söylenir.
   */
  async function attach(id: string, files: PendingUpload[], inline: boolean): Promise<{ paths: string[]; note: string; images: ImagePart[] }> {
    if (!files.length) return { paths: [], note: '', images: [] }
    const paths: string[] = []
    const readable: string[] = []
    const images: ImagePart[] = []
    let budget = INLINE_BUDGET
    let note = ''
    for (const f of files) {
      const w = await writeVersioned(jobDir(id), `ekler/${f.name}`, f.data)
      store.emit(id, { type: 'file', ...w })
      paths.push(w.path)
      if (f.kind === 'image') {
        images.push({ name: w.path, mime: f.mime!, data: f.data.toString('base64') })
        continue
      }
      const text = f.kind === 'pdf' ? f.text ?? '' : asText(f.data) ?? ''
      let at = w.path
      if (f.kind === 'pdf') {
        // Ajan PDF'i okuyamaz: çıkarılan metin yanına .txt olarak yazılır.
        const t = await writeVersioned(jobDir(id), `ekler/${f.name}.txt`, text)
        store.emit(id, { type: 'file', ...t })
        at = t.path
      }
      readable.push(at)
      if (inline) {
        const part = text.slice(0, Math.max(0, budget))
        budget -= part.length
        note += `\n\n--- Ekli dosya: ${w.path}${f.kind === 'pdf' ? ' (PDF metni)' : ''}${part.length < text.length ? ' (kırpıldı)' : ''} ---\n${part}\n--- ${w.path} sonu ---`
      }
    }
    if (!inline && readable.length) note = `\n\n(Ekli dosyalar iş klasöründe; gerekirse read_file ile oku: ${readable.join(', ')})`
    if (images.length) note += `\n\n(Ekli görseller bu mesajda: ${images.map((i) => i.name).join(', ')})`
    return { paths, note, images }
  }

  // Kullanıcı yalıtımı. Giriş kapalıyken tek yerel kullanıcı her şeyi görür.
  /** İsteği yapan kullanıcı. */
  const me = (c: Context): Viewer => (d.auth ? { id: c.get('userEmail') ?? '', admin: c.get('userAdmin') === true } : LOCAL)
  /** Bir işin sahibi; hafıza ve hatırlama onun adına çalışır. Sahipsiz (eski) iş ilk yöneticinindir. */
  const ownerOf = (ownerId: string | null | undefined): Viewer => {
    if (!d.auth) return LOCAL
    if (ownerId) return { id: ownerId, admin: d.auth.store.isAdmin(ownerId) }
    return { id: d.auth.store.users().find((u) => u.admin)?.email ?? '', admin: true }
  }
  const jobOwner = (id: string): Viewer => ownerOf(store.peek(id)?.ownerId)
  /** İşi yalnız sahibi (eski işleri yönetici) görür; başkasına yok gibi davranılır. */
  const visibleJob = async (c: Context, id: string) => {
    const job = await store.get(id)
    return job && canSee(job.ownerId, me(c)) ? job : undefined
  }
  const isAdmin = (c: Context) => me(c).admin
  const adminOnly = (c: Context) => c.json({ error: 'Bu işlem yalnız yöneticiye açık' }, 403)
  const workOnly = (c: Context) => c.json({ error: WORK_ONLY }, 403)
  /** Sahibi araç kullanan iş başlatabilir mi. Yetki o an okunur: yöneticiliği alınan kişinin eski işi ve görevi de çalışmaz. */
  const mayWork = (ownerId: string | null | undefined): boolean => ownerOf(ownerId).admin
  /** Bütün işler buradan açılır. */
  const openJob = (...a: Parameters<typeof store.create>) => {
    const [, , mode, , , , ownerId] = a
    if (mode === 'work' && !mayWork(ownerId)) throw new Error(WORK_ONLY)
    return store.create(...a)
  }

  const budget = (): { budgetUsd?: number; tokenBudget: number; maxSteps?: number } => {
    const s = d.settings?.get()
    if (s) return { budgetUsd: s.budgetUsd, tokenBudget: s.tokenBudget ?? DEFAULT_TOKEN_BUDGET, maxSteps: s.maxSteps }
    return { tokenBudget: d.tokenBudget ?? DEFAULT_TOKEN_BUDGET, ...(d.budgetUsd !== undefined ? { budgetUsd: d.budgetUsd } : {}) }
  }

  // Ajanın tarayıcısı: masaüstü uygulaması bağlıysa gömülü görünüm, değilse sunucu Chromium'u.
  const agentBrowsers = {
    agentPage: (sid: string) => {
      if (d.desktop?.ready) return d.desktop.agentPage(sid)
      if (d.browsers) return d.browsers.agentPage(sid)
      return Promise.reject(new Error('Tarayıcı kapalı'))
    },
  }

  // Doğal yazım kalıpları human-writing skill'inden okunur; skill yoksa denetim çalışmaz.
  const proseDir = d.registry.get('human-writing')?.dir
  let prosePatterns: ProsePattern[] = []
  if (proseDir) {
    try { prosePatterns = parseProsePatterns(readFileSync(join(proseDir, 'scripts', 'patterns.tsv'), 'utf8')) }
    catch (e) { console.warn('Doğal yazım kalıpları okunamadı:', (e as Error).message) }
  }

  /** İşi (ya da sürdürmeyi) arka planda çalıştırır. */
  /** Sohbet araçsız konuşur; iş ajanın tüm araçlarıyla çalışır. */
  function toolsFor(id: string, mode: JobMode, dir: string) {
    if (mode === 'chat') return []
    const ws = store.peek(id)?.workspaceId
    // Yerel çalışma alanında dosya ve komut araçları kullanıcının bilgisayarında çalışır.
    const host: ScriptHost | null = ws && d.workspaces
      ? {
        ws: d.workspaces, workspace: ws, registry: d.registry,
        platform: d.workspaces.get(ws, d.workspaces.ownerOf(ws) ?? '')?.platform ?? '',
        ...(state(id).controller ? { signal: state(id).controller!.signal } : {}),
      }
      : null
    const local = host
      ? [
        ...workspaceTools(host.ws, host.workspace, {
          ...(host.signal ? { signal: host.signal } : {}),
          onCommand: (r) => store.emit(id, { type: 'terminal', ...r }),
        }).map((t) => (t.name === 'run_command' ? withStoreGate(t, host) : t)),
        localScriptTool(host, (r) => store.emit(id, { type: 'terminal', ...r })),
      ]
      : [
        ...fileTools(dir, (w) => store.emit(id, { type: 'file', ...w })),
        scriptTool(d.registry, d.sandbox, dir),
        ...(d.sandbox.exec ? [terminalTool(d.sandbox, dir, (r) => store.emit(id, { type: 'terminal', ...r }))] : []),
      ]
    return [
      ...skillTools(d.registry),
      ...local.map((t) => (t.name === 'write_file' ? withProseCheck(t, prosePatterns) : t)),
      ...(d.settings ? [withImageTextCheck(imageTool(settingsImages(d.settings, d.fetchImpl), dir, {
        onWrite: (w) => store.emit(id, { type: 'file', ...w }),
        finish: imageFinisher(),
        preview: imagePreview(),
        download: (u) => downloadFile(u, d.fetchImpl ? { fetchImpl: d.fetchImpl } : {}),
      }), prosePatterns)] : []),
      ...(d.workspaces ? [upscaleTool({
        ws: d.workspaces, owner: jobOwner(id).id, jobDir: dir,
        ...(ws ? { workspace: ws } : {}),
        ...(state(id).controller ? { signal: state(id).controller!.signal } : {}),
        onWrite: (w) => store.emit(id, { type: 'file', ...w }),
        preview: imagePreview(),
      })] : []),
      browseTool((v) => store.emit(id, { type: 'browse', ...v }), d.fetchImpl ? { fetchImpl: d.fetchImpl } : {}),
      ...(d.browsers || d.desktop ? browserTools(agentBrowsers, browserSession(id), {
        level: () => store.peek(id)?.permission ?? 'auto',
        ask: (action, reason) => store.askApproval(id, action, reason),
      }) : []),
      planTool((items) => store.emit(id, { type: 'plan', items })),
      approvalTool,
    ]
  }

  // "Bana sor" düzeyinde ayrıca onay bekleyen araçlar (yazan ve çalıştıranlar; okuyanlar serbest).
  /** Bağlam sıkıştırma eşikleri (tahmini token). Uzun konuşma her adımda baştan gönderilmez. */
/** Büyütülen görselin en büyük boyutu. */
const MAX_UPSCALED = 100_000_000
const COMPACT = { maxTokens: 48_000, keepTokens: 12_000, keepToolOutputs: 6, clipChars: 2_000 }

const ASK_TOOLS = new Set(['write_file', 'generate_image', 'upscale_image', 'run_command', 'run_script'])
  function needsAsk(id: string, t: { name: string; needsApproval?: boolean }): boolean {
    const p = store.peek(id)?.permission ?? 'auto'
    if (p === 'full') return false
    return !!t.needsApproval || (p === 'ask' && ASK_TOOLS.has(t.name))
  }
  function describeAsk(a: { action: string; reason: string; tool: string; input: Record<string, unknown> }, id?: string): { action: string; reason: string } {
    const s = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v ?? ''))
    if (a.tool === 'write_file') return { action: `Dosya yaz: ${s(a.input.path)}`, reason: `${s(a.input.content).length} karakter yazılacak.` }
    if (a.tool === 'generate_image') return { action: `Görsel üret: ${s(a.input.path)}`, reason: `ChatGPT görsel modeline istem gönderilir: "${s(a.input.prompt).slice(0, 160)}"` }
    if (a.tool === 'upscale_image') return { action: `Görsel büyüt: ${s(a.input.path)}`, reason: `${s(a.input.reason).slice(0, 160)} · Bilgisayarındaki Upscayl ile büyütülür, sonuç yeni dosyaya yazılır.` }
    if (a.tool === 'run_command') {
      const w = id ? store.peek(id)?.workspaceId : null
      const where = w ? d.workspaces?.get(w, d.workspaces.ownerOf(w) ?? '') : undefined
      return { action: `Komut çalıştır: ${s(a.input.command).slice(0, 200)}`, reason: where ? `Bilgisayarında, "${where.name}" klasöründe (${where.path}) çalışır; ağ açıktır.${submissionNote(s(a.input.command))}` : 'Ağsız kum havuzunda, iş klasöründe çalışır.' }
    }
    if (a.tool === 'run_script') {
      const local = id ? store.peek(id)?.workspaceId : null
      return {
        action: `Betik çalıştır: ${s(a.input.skill)}/${s(a.input.script)}`,
        reason: local ? 'Setüstü skill betiği bilgisayarında, çalışma alanı klasöründe çalışır; .setustu/betikler altına kopyalanır.' : 'Skill betiği kum havuzunda çalışır.',
      }
    }
    return { action: a.action, reason: a.reason }
  }

  const company = d.company ?? CompanyStore.memory()
  const MEM_MARK = '\n\n<!-- hafiza -->'
  /** Sistem metnindeki hafıza bölümünü güncel haritayla yeniler (özet bölümü korunur). */
  function withMemory(sys: string, owner: Viewer): string {
    if (!d.memory) return sys
    const i = sys.indexOf(SUMMARY_MARK)
    const head = i === -1 ? sys : sys.slice(0, i)
    const tail = i === -1 ? '' : sys.slice(i)
    const j = head.indexOf(MEM_MARK)
    return (j === -1 ? head : head.slice(0, j)) + MEM_MARK + memoryPrompt(d.memory.list(owner), company.get(owner.id)) + tail
  }
  const index = d.search
  // Hatırlama yalnız işin sahibinin görebildiği konuşmalardan parça getirir.
  const recall = index
    ? async (q: string, id: string) => {
      const owner = jobOwner(id)
      const hits = []
      for (const h of index.search(q, { exclude: id, limit: 20 })) {
        const j = await store.get(h.jobId)
        if (j && canSee(j.ownerId, owner)) hits.push(h)
        if (hits.length === 3) break
      }
      return recallBlock(hits)
    }
    : undefined
  /** İşin son hâlini arama dizinine yazar; hata işi etkilemez. */
  async function reindex(id: string): Promise<void> {
    if (!index) return
    const job = store.peek(id) ?? (await store.get(id))
    const sub = await store.subscribe(id, () => {})
    if (!job || !sub) return
    sub.unsubscribe()
    await indexJob(index, d.persistence, job, sub.past)
  }

  /** Asistan yanıtındaki hafıza etiketlerini ayıklar; kullanıcıya etiketsiz metin gider. */
  function emitWithMemory(id: string, e: JobEvent): void {
    if (e.type === 'message' && e.role === 'assistant' && d.memory) {
      const m = extractMemory(e.content)
      if (m.remember.length || m.forget.length) {
        // Etiketin içeriği kullanılmaz; kayıt çalıştırma bitince kullanıcının kendi sözünden çıkarılır.
        state(id).memoryHint = true
        if (!m.clean) return
        e = { ...e, content: m.clean }
      }
    }
    store.emit(id, e)
  }

  /** İşte kullanıcının yazdığı mesajlar (ek metni ve ajan yanıtı hariç). */
  async function userWords(id: string): Promise<string[]> {
    const sub = await store.subscribe(id, () => {})
    sub?.unsubscribe()
    return (sub?.past ?? []).flatMap((e) => (e.type === 'user_message' ? [e.content] : []))
  }
  /** Bu çalıştırmada kullanıcının yazdıklarından hafızayı günceller. Hata ya da gecikme işi başarısız yapmaz. */
  async function remember(id: string, from: number): Promise<void> {
    const s = state(id)
    if (!s.memoryHint || !d.memory || s.deleted || s.controller?.signal.aborted) return
    s.memoryHint = false
    const mem = d.memory
    const owner = jobOwner(id)
    try {
      const known = mem.list(owner)
      const signal = AbortSignal.any([AbortSignal.timeout(30_000), ...(s.controller ? [s.controller.signal] : [])])
      const change = await memoryFromWords(modelFor(id), (await userWords(id)).slice(from), known, signal)
      const removed: string[] = []
      for (const f of known) if (change.removeIds.includes(f.id) && await mem.remove(f.id, owner)) removed.push(f.text)
      const added = change.add.length ? await mem.add(change.add, id, owner) : []
      if (added.length || removed.length) store.emit(id, { type: 'memory', added: added.map((f) => f.text), removed })
    } catch (e) {
      console.warn('Hafıza güncellenemedi:', e instanceof Error ? e.message : String(e))
    }
  }

  /** İşe özel model seçildiyse her model çağrısı (sıkıştırma dahil) o modelle gider. */
  const modelFor = (id: string): ModelClient => {
    const job = store.peek(id)
    const name = job?.model
    // Yerel model: istek köprüyle işi açan kullanıcının bilgisayarındaki Ollama'ya gider.
    if (name?.startsWith(LOCAL_PREFIX) && d.workspaces) {
      const local = gatewayClient({ baseUrl: 'http://yerel.invalid/v1', apiKey: '', fetchImpl: localModelFetch(d.workspaces, jobOwner(id).id) })
      return { chat: (req) => local.chat({ ...req, model: name }) }
    }
    return name ? { chat: (req) => d.model.chat({ ...req, model: name }) } : d.model
  }

  /** system: yalnız ilk çalıştırmada kullanılır; sürdürmede konuşma geçmişindeki sistem metni geçerlidir. */
  function run(id: string, task: string, tier: Tier, mode: JobMode = 'work', system?: string, images: ImagePart[] = []): void {
    const s = state(id)
    s.running = true
    s.controller = new AbortController()
    const dir = jobDir(id)
    void (async () => {
      await store.revive(id)
      store.setStatus(id, 'running')
      try {
        await mkdir(dir, { recursive: true })
        const spoken = (await userWords(id)).length
        const from = Math.max(0, Math.min(s.heard ?? spoken - 1, spoken - 1))
        const history = s.history ?? (await d.persistence?.loadHistory(id))
        const owner = jobOwner(id)
        // Son kapı: iş hangi yoldan sürdürülürse sürdürülsün buradan geçer.
        if (mode === 'work' && !owner.admin) throw new Error(WORK_ONLY)
        if (history?.[0]?.role === 'system') history[0] = { role: 'system', content: withMemory(history[0].content, owner) }
        const requiresApproval = (t: { name: string; needsApproval?: boolean }) => needsAsk(id, t)
        const approve = (a: Parameters<typeof describeAsk>[0]) => {
          const { action, reason } = describeAsk(a, id)
          return store.askApproval(id, action, reason)
        }
        const tools = toolsFor(id, mode, dir)
        const department = mode === 'work' ? store.peek(id)?.department : null
        const team = department ? (d.specialists ?? []).filter((x) => x.department === department) : []
        let used: Usage = { promptTokens: 0, completionTokens: 0, costUsd: 0 }
        if (team.length) {
          tools.push(specialistTool({
            team, registry: d.registry, tools: [...tools], emit: (e) => store.emit(id, e),
            run: { model: modelFor(id), tier, requiresApproval, approve, signal: s.controller!.signal, compact: d.compact ?? COMPACT, ...(budget().maxSteps ? { maxSteps: budget().maxSteps! } : {}) },
            left: () => {
              const b = budget()
              return { tokenBudget: b.tokenBudget - used.promptTokens - used.completionTokens, ...(b.budgetUsd !== undefined && used.costUsd !== null ? { budgetUsd: b.budgetUsd - used.costUsd } : {}) }
            },
          }))
        }
        const r = await runAgent({
          task,
          ...(images.length ? { images } : {}),
          tier,
          system: withMemory(system ?? (mode === 'chat' ? chatPrompt() : department ? departmentPrompt(d.registry, department, team) : systemPrompt(d.registry.list())), owner),
          ...(recall ? { recall: (q: string) => recall(q, id) } : {}),
          ...(history?.length ? { history } : {}),
          model: modelFor(id),
          tools, requiresApproval, approve,
          onEvent: (e) => {
            if (e.type === 'usage') used = e.usage
            emitWithMemory(id, e)
          },
          drainInbox: () => s.inbox.splice(0),
          signal: s.controller!.signal,
          compact: d.compact ?? COMPACT,
          // Her adımda kayıt: iş yarıda kesilse de kaldığı yer bilinir.
          onHistory: (m) => {
            s.history = m
            if (!s.deleted) void d.persistence?.saveHistory(id, [...m]).catch(() => {})
          },
          ...budget(),
        })
        s.history = r.messages
        if (s.deleted) return
        await d.persistence?.saveHistory(id, r.messages)
        await remember(id, from)
        if (s.deleted) return
        s.heard = (await userWords(id)).length - s.inbox.length
        store.setStatus(id, r.status)
      } catch (e) {
        store.emit(id, { type: 'error', message: e instanceof Error ? e.message : String(e) })
        store.setStatus(id, 'failed')
      } finally {
        s.running = false
        s.controller = undefined
      }
      if (s.deleted) return
      void reindex(id).catch(() => {})
      // Döngü bittikten hemen sonra gelen mesaj kaybolmasın.
      const late = s.inbox.splice(0).map((m) => (typeof m === 'string' ? { content: m } : m))
      if (late.length) run(id, late.map((m) => m.content).join('\n\n'), tier, mode, undefined, late.flatMap((m) => m.images ?? []))
    })()
  }

  /** Var olan işe kullanıcı adına yazar: çalışıyorsa yön verir, bitmişse sürdürür. */
  async function continueJob(id: string, content: string): Promise<boolean> {
    const job = await store.get(id)
    if (!job || !(await store.revive(id))) return false
    if (job.mode === 'work' && !mayWork(job.ownerId)) throw new Error(WORK_ONLY)
    store.emit(id, { type: 'user_message', content })
    const s = state(id)
    if (s.running) s.inbox.push(content)
    else run(id, content, job.tier, job.mode)
    return true
  }

  const mem = d.memory
  const companyData = d.auth?.setproject ? new SetprojectData(d.auth.store, d.auth.setproject) : undefined
  const exists = (owner: string) => !d.auth || d.auth.store.emails().includes(owner)
  const notifier: Notifier = new Notifier({
    store: d.notify ?? NotifyStore.memory(),
    alive: (owner, session) => (d.auth ? d.auth.store.sessions(owner).some((s) => s.ref === session) : true),
    unread: (owner, muted) => messenger.overview(owner).threads.reduce((n, t) => n + (muted.includes(t.chief) ? 0 : t.unread), 0),
    subject: d.publicUrl ?? 'https://setustu.com',
    ...(d.fetchImpl ? { fetch: d.fetchImpl } : {}),
  })
  /** Kullanıcı yazmadan olanlar: hatırlatma, günlük özet, sessiz saatin bitişi. */
  const messengerTick = async () => { messenger.tick(exists); await notifier.tick() }
  const inboxTick = () => inbox.tick(exists)
  const inbox: Inbox = new Inbox({
    store: d.inbox ?? InboxStore.memory(),
    model: d.model,
    company: (owner) => company.get(owner),
    post: (owner, mail, unasked) => messenger.postMail(owner, mail, unasked),
    previous: (owner, item) => messenger.mailBody(owner, item),
    say: (owner, text) => messenger.say(owner, MAIL_CHIEF, text),
    ...(d.mailLink ? { link: d.mailLink } : {}),
  })
  const messenger: Messenger = new Messenger({
    mail: inbox,
    notifier,
    store: d.messenger ?? MessengerStore.memory(),
    model: d.model,
    skills: (group) => d.registry.list().filter((s) => s.group.replace(/^setustu-ai-/, '') === group).map((s) => s.name),
    specialists: (d.specialists ?? []).map(({ id, name, role, department }) => ({ id, name, role, department })),
    startJob: (owner, title, task, department) => {
      const job = openJob(task, 'd', 'work', null, 'auto', null, owner, null, department)
      store.update(job.id, { title: title.slice(0, 200) })
      store.emit(job.id, { type: 'user_message', content: task })
      run(job.id, task, 'd', 'work')
      return job
    },
    mayWork,
    continueJob: async (owner, id, content) => canSee((await store.get(id))?.ownerId, ownerOf(owner)) && continueJob(id, content),
    jobStatus: async (id) => (await store.get(id))?.status,
    withMemory: (system, owner) => withMemory(system, ownerOf(owner)),
    ...(companyData ? { companyData: (owner: string) => companyData.forChat(owner) } : {}),
    ...(mem ? { remember: async (owner: string, facts: NewFact[]) => { await mem.add(facts, null, ownerOf(owner)) } } : {}),
    ...(mem ? { learn: async (owner: string, words: string[]) => {
      const v = ownerOf(owner)
      const known = mem.list(v)
      const change = await memoryFromWords(d.model, words, known, AbortSignal.timeout(30_000))
      for (const id of change.removeIds) await mem.remove(id, v)
      if (change.add.length) await mem.add(change.add, null, v)
    } } : {}),
    limits: budget,
    compact: d.compact ?? COMPACT,
  })
  store.watch((job, e) => messenger.onJobEvent(job, e), (id, approved) => messenger.onDecide(id, approved))
  void messenger.recover().catch((e) => console.error('Mesajlaşma:', e))

  const app = new Hono()
  app.use('/api/*', cors({ origin: d.allowedOrigins, credentials: true }))
  if (d.auth) {
    app.use('/api/*', requireAuth(d.auth))
    authRoutes(app, d.auth, companyData)
  } else {
    app.get('/api/setproject', (c) => c.json({ state: 'unavailable', host: '', email: null, until: null }))
    app.get('/api/auth/me', (c) => c.json({ auth: false, email: null }))
  }
  // Mesajlaşma içeride kullanılır: arama motorları dizine almasın. Ayrı adreste Studio'nun öbür sayfaları Studio adresine gider.
  app.use('*', async (c, next) => {
    const own = isHost(c, d.messengerUrl)
    const { path } = c.req
    if (own && c.req.method === 'GET' && /^\/giris\/?$/.test(path)) return c.redirect(`/mesajlar/giris${new URL(c.req.url).search}`)
    if (own && c.req.method === 'GET' && !path.startsWith('/api/') && !path.startsWith('/_next/') && !path.includes('.') && !/^\/mesajlar(\/|$)/.test(path)) {
      const query = new URL(c.req.url).search
      return c.redirect(path === '/' && !query ? '/mesajlar' : `${d.publicUrl ?? ''}${path}${query}`)
    }
    await next()
    if (own || path.startsWith('/mesajlar')) c.header('X-Robots-Tag', 'noindex, nofollow')
  })

  messengerRoutes(app, messenger, (c) => me(c).id, { notifier, auth: d.auth?.store, studioUrl: d.publicUrl ?? null, pingMs: PING_MS })

  inboxRoutes(app, inbox, (c) => me(c).id, async (c, next) => (isAdmin(c) ? next() : adminOnly(c)))

  app.get('/api/health', (c) => c.json({ ok: true, skills: d.registry.list().length }))

  app.get('/api/skills', (c) => c.json(d.registry.list().map(({ name, group, description }) => ({ name, group, description }))))

  app.post('/api/jobs', async (c) => {
    const parsed = CreateJobRequest.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues }, 400)
    const { task, tier, skill, mode, projectId, workspaceId } = parsed.data
    if (mode === 'work' && !isAdmin(c)) return workOnly(c)
    if (skill && !d.registry.get(skill)) return c.json({ error: `Bilinmeyen skill: ${skill}` }, 400)
    // Yalnız kendi bilgisayarındaki klasörde iş açılabilir.
    const workspace = workspaceId ? d.workspaces?.get(workspaceId, whoAmI(c)) : undefined
    if (workspaceId && !workspace) return c.json({ error: 'Bilinmeyen çalışma alanı' }, 400)
    const project = projectId ? projects.get(projectId, me(c)) : undefined
    if (projectId && !project) return c.json({ error: 'Bilinmeyen proje' }, 400)
    // Sohbette skill talimatı sistem metnine girer; işte ajan skill'i kendisi yükler.
    const base = mode === 'chat' ? chatPrompt(skill ? { name: skill, body: await d.registry.body(skill) } : undefined) : systemPrompt(d.registry.list())
    const system = withProject(base, project) + (workspace && mode === 'work' ? workspacePrompt(workspace) : '')
    const pending = takeUploads(me(c).id, parsed.data.attachments)
    if (typeof pending === 'string') return c.json({ error: pending }, 400)
    const job = openJob(task, tier, mode, project?.id ?? null, parsed.data.permission, workspace?.id ?? null, me(c).id, parsed.data.model ?? null)
    const att = await attach(job.id, pending, mode === 'chat' || !!workspace)
    store.emit(job.id, { type: 'user_message', content: task, ...(att.paths.length ? { attachments: att.paths } : {}) })
    const prompt = (skill && mode === 'work' ? `${task}\n\n(Kullanılacak skill: ${skill})` : task) + att.note
    run(job.id, prompt, tier, mode, system, att.images)
    return c.json(job, 201)
  })

  app.get('/api/jobs', async (c) => {
    const n = Number(c.req.query('limit') ?? 30)
    const limit = Number.isInteger(n) && n > 0 && n <= 100 ? n : 30
    const project = c.req.query('project')
    const q = (c.req.query('q') ?? '').trim().slice(0, 200)
    if (!project && !q) return c.json(await store.list(limit, me(c)))
    let jobs = await store.list(1000, me(c))
    if (project) jobs = jobs.filter((j) => j.projectId === project)
    if (q) {
      // Başlıkta geçenler önce, sonra konuşma içeriğinde (arama dizini) geçenler.
      const needle = fold(q)
      const inTitle = jobs.filter((j) => fold(`${j.title ?? ''} ${j.task}`).includes(needle))
      const inBody = new Set((index?.search(q, { limit: 40 }) ?? []).map((h) => h.jobId))
      const seen = new Set(inTitle.map((j) => j.id))
      jobs = [...inTitle, ...jobs.filter((j) => !seen.has(j.id) && inBody.has(j.id))]
    }
    return c.json(jobs.slice(0, limit))
  })

  app.get('/api/skills/:name', async (c) => {
    const s = d.registry.get(c.req.param('name'))
    if (!s) return c.json({ error: 'Bulunamadı' }, 404)
    // Frontmatter ad ve açıklamayı tekrarlar; okuma görünümünde yalnız gövde.
    const body = (await d.registry.body(s.name)).replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trimStart()
    return c.json({ name: s.name, group: s.group, description: s.description, body })
  })

  // Panel tarayıcısı: ajanla aynı denetim (yalnız http/https, yerel ve özel ağ kapalı, yönlendirmeler denetlenir).
  // Canlı tarayıcı. Oturum kimliği panel tarafından üretilir; kareler SSE ile akar.
  const SID = /^[a-zA-Z0-9-]{8,64}$/
  /** Canlı tarayıcı oturumu ilk açanındır; başkası izleyemez ya da yönetemez. */
  const sidOwners = new Map<string, string>()
  const ownsSid = (c: Context, sid: string) => {
    const who = me(c).id
    const o = sidOwners.get(sid)
    if (o === undefined) { sidOwners.set(sid, who); return true }
    return o === who
  }
  // Sunucudaki tarayıcıyı elle kullanmak da iş başlatmak gibi yalnız yöneticiye açıktır.
  app.use('/api/browser/*', async (c, next) => (isAdmin(c) ? next() : adminOnly(c)))
  app.get('/api/browser/:sid/stream', async (c) => {
    const sid = c.req.param('sid')
    if (!d.browsers) return c.json({ error: 'Canlı tarayıcı kapalı' }, 503)
    if (!SID.test(sid)) return c.json({ error: 'Geçersiz oturum' }, 400)
    if (!ownsSid(c, sid)) return c.json({ error: 'Bulunamadı' }, 404)
    const clamp = (v: string | undefined, def: number) => Math.min(3000, Math.max(200, Number(v) || def))
    const dpr = Math.min(2, Math.max(1, Math.round(Number(c.req.query('dpr')) || 1)))
    const size = { w: clamp(c.req.query('w'), 1024), h: clamp(c.req.query('h'), 768), dpr }
    const browsers = d.browsers
    return streamSSE(c, async (stream) => {
      const queue: BrowserEvent[] = []
      let wake: (() => void) | undefined
      let detach: (() => void) | undefined
      try {
        detach = await browsers.attach(sid, size, (e) => {
          // Yazılamayan kareler birikmesin: yalnız en son kare tutulur.
          if (e.type === 'frame') { const i = queue.findIndex((q) => q.type === 'frame'); if (i >= 0) queue.splice(i, 1) }
          queue.push(e); wake?.()
        })
      } catch (e) {
        await stream.writeSSE({ event: 'fatal', data: JSON.stringify({ message: `Tarayıcı başlatılamadı: ${(e as Error).message.split('\n')[0]}` }) })
        return
      }
      stream.onAbort(() => { detach?.(); wake?.() })
      while (!stream.aborted) {
        const e = queue.shift()
        if (!e) { await new Promise<void>((r) => { wake = r }); continue }
        await stream.writeSSE({ event: e.type, data: JSON.stringify(e.type === 'state' ? e.state : e) })
      }
      detach?.()
    })
  })

  app.post('/api/browser/:sid/action', async (c) => {
    if (!d.browsers) return c.json({ error: 'Canlı tarayıcı kapalı' }, 503)
    const parsed = BrowserAction.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'Geçersiz eylem' }, 400)
    if (!ownsSid(c, c.req.param('sid'))) return c.json({ error: 'Bulunamadı' }, 404)
    try {
      await d.browsers.act(c.req.param('sid'), parsed.data)
      return c.json({ ok: true as const })
    } catch (e) {
      return c.json({ error: (e as Error).message }, 409)
    }
  })

  // Masaüstü uygulaması kaydı. Yalnız bu makineden ve tarayıcı dışından (Origin başlığı olmadan) kabul edilir:
  // bir web sayfası buraya istek atarsa Origin taşır.
  const local = (c: Parameters<typeof getConnInfo>[0]) => {
    if (c.req.header('origin')) return false
    let a = ''
    try { a = getConnInfo(c).remote.address ?? '' } catch { return false }
    return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1'
  }
  app.post('/api/desktop/register', async (c) => {
    if (!d.desktop || !local(c)) return c.json({ error: 'Yasak' }, 403)
    const b = (await c.req.json().catch(() => null)) as { port?: unknown } | null
    const port = Number(b?.port)
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return c.json({ error: 'Geçersiz kapı' }, 400)
    d.desktop.register(port)
    return c.json({ ok: true as const })
  })
  app.post('/api/desktop/views', async (c) => {
    if (!d.desktop || !local(c)) return c.json({ error: 'Yasak' }, 403)
    const b = (await c.req.json().catch(() => null)) as { sid?: unknown; targetId?: unknown } | null
    if (typeof b?.sid !== 'string' || !SID.test(b.sid) || typeof b.targetId !== 'string' || !/^[A-F0-9]{8,64}$/i.test(b.targetId)) {
      return c.json({ error: 'Geçersiz görünüm' }, 400)
    }
    d.desktop.view(b.sid, b.targetId)
    return c.json({ ok: true as const })
  })
  app.get('/api/desktop/events', (c) => {
    if (!d.desktop || !local(c)) return c.json({ error: 'Yasak' }, 403)
    const desktop = d.desktop
    return streamSSE(c, async (stream) => {
      const queue: string[] = []
      let wake: (() => void) | undefined
      const off = desktop.subscribe((e) => { queue.push(JSON.stringify(e)); wake?.() })
      stream.onAbort(() => { off(); wake?.() })
      await stream.writeSSE({ event: 'ready', data: '{"type":"ready"}' })
      while (!stream.aborted) {
        const e = queue.shift()
        if (!e) {
          // Bağlantının canlı kaldığını göstermek için arada bir boş olay.
          let idle: ReturnType<typeof setTimeout> | undefined
          await Promise.race([new Promise<void>((r) => { wake = r }), new Promise((r) => { idle = setTimeout(r, 25_000) })])
          clearTimeout(idle)
          if (!queue.length && !stream.aborted) await stream.writeSSE({ event: 'ping', data: '{"type":"ping"}' })
          continue
        }
        await stream.writeSSE({ event: 'message', data: e })
      }
      off()
    })
  })

  // Yerel çalışma alanları. Uygulama oturum çereziyle bağlanır (giriş açıksa requireAuth geçerli);
  // giriş kapalıyken yalnız bu makineden kabul edilir.
  /** İsteği yapan: girişte kullanıcının e-postası, giriş kapalıyken tek yerel kullanıcı. */
  const whoAmI = (c: Context): string => me(c).id
  const wsOk = (c: Context) => !!d.workspaces && (!!d.auth || local(c))
  app.get('/api/workspaces', (c) => c.json(d.workspaces?.list(whoAmI(c)) ?? []))
  app.put('/api/desktop/workspaces', async (c) => {
    if (!wsOk(c)) return c.json({ error: 'Yasak' }, 403)
    const parsed = RegisterWorkspaces.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues }, 400)
    if (!d.workspaces!.register(parsed.data, whoAmI(c))) return c.json({ error: 'Bu cihaz başka bir kullanıcıya kayıtlı' }, 403)
    return c.json({ ok: true as const })
  })
  app.get('/api/desktop/work', (c) => {
    const device = c.req.query('device') ?? ''
    if (!wsOk(c) || !/^[\w-]{1,100}$/.test(device)) return c.json({ error: 'Yasak' }, 403)
    const queue: string[] = []
    let wake: (() => void) | undefined
    const off = d.workspaces!.subscribe(device, whoAmI(c), (e) => { queue.push(JSON.stringify(e)); wake?.() })
    if (!off) return c.json({ error: 'Bu cihaz başka bir kullanıcıya kayıtlı' }, 403)
    return streamSSE(c, async (stream) => {
      stream.onAbort(() => { off(); wake?.() })
      await stream.writeSSE({ event: 'ready', data: '{"type":"ready"}' })
      while (!stream.aborted) {
        const e = queue.shift()
        if (!e) {
          let idle: ReturnType<typeof setTimeout> | undefined
          await Promise.race([new Promise<void>((r) => { wake = r }), new Promise((r) => { idle = setTimeout(r, 25_000) })])
          clearTimeout(idle)
          if (!queue.length && !stream.aborted) await stream.writeSSE({ event: 'ping', data: '{"type":"ping"}' })
          continue
        }
        await stream.writeSSE({ event: 'message', data: e })
      }
      off()
    })
  })
  app.post('/api/desktop/work/:id', async (c) => {
    const device = c.req.query('device') ?? ''
    if (!wsOk(c)) return c.json({ error: 'Yasak' }, 403)
    const b = (await c.req.json().catch(() => null)) as { ok?: unknown; result?: unknown; error?: unknown } | null
    if (!b || typeof b.ok !== 'boolean') return c.json({ error: 'Geçersiz yanıt' }, 400)
    const done = d.workspaces!.answer(c.req.param('id'), device, whoAmI(c), { ok: b.ok, result: b.result, ...(typeof b.error === 'string' ? { error: b.error.slice(0, 2000) } : {}) })
    return done ? c.json({ ok: true as const }) : c.json({ error: 'Çağrı bulunamadı' }, 404)
  })
  // Yerel model yanıtının bir parçası (ham metin: SSE satırları ya da JSON'un bir bölümü).
  app.post('/api/desktop/work/:id/chunk', async (c) => {
    const device = c.req.query('device') ?? ''
    if (!wsOk(c)) return c.json({ error: 'Yasak' }, 403)
    const data = await c.req.text()
    if (data.length > 2_000_000) return c.json({ error: 'Parça çok büyük' }, 413)
    return d.workspaces!.chunk(c.req.param('id'), device, whoAmI(c), data) ? c.json({ ok: true as const }) : c.json({ error: 'Çağrı bulunamadı' }, 404)
  })

  // Görsel büyütme: uygulama girdiyi alır, büyütülen görseli yollar, sonra çağrıyı yanıtlar.
  app.get('/api/desktop/work/:id/file', (c) => {
    if (!wsOk(c)) return c.json({ error: 'Yasak' }, 403)
    const bytes = d.workspaces!.fileFor(c.req.param('id'), c.req.query('device') ?? '', whoAmI(c))
    return bytes ? c.body(new Uint8Array(bytes), 200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' }) : c.json({ error: 'Çağrı bulunamadı' }, 404)
  })
  app.post('/api/desktop/work/:id/file', async (c) => {
    if (!wsOk(c)) return c.json({ error: 'Yasak' }, 403)
    const [id, device] = [c.req.param('id'), c.req.query('device') ?? '']
    if (!d.workspaces!.fileFor(id, device, whoAmI(c))) return c.json({ error: 'Çağrı bulunamadı' }, 404)
    // Boyut okunurken sayılır: istemci uzunluk bildirmeyebilir.
    const parts: Uint8Array[] = []
    let size = 0
    for await (const part of (c.req.raw.body ?? []) as AsyncIterable<Uint8Array>) {
      size += part.byteLength
      if (size > MAX_UPSCALED) return c.json({ error: 'Büyütülen görsel çok büyük (en çok 100 MB)' }, 413)
      parts.push(part)
    }
    const bytes = new Uint8Array(Buffer.concat(parts))
    const kind = logoKind(bytes)
    if (!kind || kind === 'svg') return c.json({ error: 'Dosya görsel değil' }, 415)
    return d.workspaces!.putFile(id, device, whoAmI(c), bytes) ? c.json({ ok: true as const }) : c.json({ error: 'Çağrı bulunamadı' }, 404)
  })

  app.post('/api/browse', async (c) => {
    if (!isAdmin(c)) return adminOnly(c)
    const parsed = BrowseRequest.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'Adres gerekli' }, 400)
    try {
      return c.json(await visit(parsed.data.url, d.fetchImpl ? { fetchImpl: d.fetchImpl } : {}))
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return c.json({ error: /abort|timeout/i.test(msg) ? 'Sayfa zamanında yanıt vermedi' : msg }, 422)
    }
  })

  app.get('/api/projects', (c) => c.json(projects.list(me(c))))
  app.post('/api/projects', async (c) => {
    const parsed = CreateProject.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues }, 400)
    return c.json(await projects.create(parsed.data, me(c).id), 201)
  })
  app.patch('/api/projects/:id', async (c) => {
    const parsed = UpdateProject.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues }, 400)
    const p = await projects.update(c.req.param('id'), parsed.data, me(c))
    return p ? c.json(p) : c.json({ error: 'Bulunamadı' }, 404)
  })
  app.get('/api/company', (c) => c.json({ text: company.get(me(c).id) }))
  app.put('/api/company', async (c) => {
    const p = CompanyInfo.safeParse(await c.req.json().catch(() => null))
    if (!p.success) return c.json({ error: p.error.issues[0]?.message ?? 'Geçersiz istek' }, 400)
    await company.set(me(c).id, p.data.text)
    return c.json(p.data)
  })
  app.get('/api/memory', (c) => c.json(d.memory?.list(me(c)) ?? []))
  app.delete('/api/memory/:id', async (c) =>
    (await d.memory?.remove(c.req.param('id'), me(c))) ? c.json({ ok: true as const }) : c.json({ error: 'Bulunamadı' }, 404))
  app.delete('/api/memory', async (c) => {
    await d.memory?.clear(me(c))
    return c.json({ ok: true as const })
  })

  app.delete('/api/projects/:id', async (c) =>
    (await projects.remove(c.req.param('id'), me(c))) ? c.json({ ok: true as const }) : c.json({ error: 'Bulunamadı' }, 404))

  // Zamanlanmış görevler: her çalışma, sahibinin adına açılan normal bir iştir (onay kapısı ve token sınırı aynıdır).
  /** Önceki çalışmalarda yazılan metinlerin başlıkları: ajan aynı konuyu yeniden yazmasın. */
  async function earlier(s: Schedule): Promise<string> {
    const lines: string[] = []
    for (const r of s.runs) {
      if (!r.jobId || lines.length >= 20) continue
      const files = (await listFiles(jobDir(r.jobId)).catch(() => [])).filter((f) => /\.(md|markdown|txt|html?)$/i.test(f.path) && !/(^|\/)\.|^ekler\//.test(f.path.replace(/^\.setustu\//, '')) && f.bytes < 500_000)
      for (const f of files.slice(0, 5)) {
        const text = await readFile(join(jobDir(r.jobId), f.path), 'utf8').catch(() => '')
        const title = (/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(text)?.[1] ?? /^#\s+(.+)$/m.exec(text)?.[1] ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 160)
        if (title) lines.push(`- ${r.at.slice(0, 10)}: ${title}`)
      }
    }
    return lines.length ? `\n\nÖnceki çalışmalarda yazılan başlıklar (yalnız bilgi; görev aksini istemiyorsa aynı konuyu yineleme):\n${lines.slice(0, 20).join('\n')}` : ''
  }
  /** Zamanlanmış işin onayı ve raporu, becerisinin departman şefinin sohbetine düşer; becerisi yoksa Set'in. */
  const toChat = (s: Schedule, id: string) => {
    const job = store.peek(id)
    const group = s.flow === 'social' ? 'content' : d.registry.list().find((x) => x.name === s.skill)?.group.replace(/^setustu-ai-/, '')
    if (job) messenger.adopt(ownerOf(s.ownerId).id, CHIEFS.find((c) => c.group && c.group === group)?.id ?? 'set', job, s.name)
  }
  const scheduler = new Scheduler({
    store: schedules,
    status: async (id) => (await store.get(id))?.status,
    ownerExists: (o) => !d.auth || !o || d.auth.store.users().some((u) => u.email === o),
    mayWork,
    start: async (s) => {
      if (s.flow === 'social') {
        const account = s.accountId ? social.account(s.accountId) : undefined
        if (!account) throw new Error('Görevin sosyal medya hesabı yok. Hesabı Sosyal medya sayfasından ekleyin.')
        const id = await startSocial(account, s.ownerId, true)
        toChat(s, id)
        return id
      }
      if (s.skill && !d.registry.get(s.skill)) throw new Error(`"${s.skill}" skill'i artık yok.`)
      const project = s.projectId ? projects.get(s.projectId, ownerOf(s.ownerId)) : undefined
      if (s.projectId && !project) throw new Error('Görevin projesi silinmiş.')
      const now = new Date()
      const day = new Intl.DateTimeFormat('tr-TR', { timeZone: s.timeZone, day: 'numeric', month: 'long', year: 'numeric' }).format(now)
      const full = new Intl.DateTimeFormat('tr-TR', { timeZone: s.timeZone, dateStyle: 'full', timeStyle: 'short' }).format(now)
      const context = `\n\n(Bu iş "${s.name}" adlı zamanlanmış görevden açıldı. Şu an: ${full}, ${s.timeZone}. Kullanıcı başında değil: soru sorup bekleme, makul varsayımla ilerle ve varsayımını raporda yaz. Bilgi bulunamazsa uydurma, eksik olduğunu belirt.)${s.skill ? `\n(Kullanılacak skill: ${s.skill})` : ''}`
      const previous = await earlier(s)
      const job = openJob(s.task, s.tier, 'work', project?.id ?? null, s.permission, null, s.ownerId, null)
      store.update(job.id, { title: `${s.name} · ${day}`.slice(0, 200) })
      store.emit(job.id, { type: 'user_message', content: s.task })
      run(job.id, s.task + context + previous, s.tier, 'work', withProject(systemPrompt(d.registry.list()), project))
      toChat(s, job.id)
      return job.id
    },
  })
  const scheduleView = async (s: Schedule): Promise<Schedule> =>
    ({ ...s, runs: await Promise.all(s.runs.map(async (r) => ({ ...r, status: r.jobId ? (await store.get(r.jobId))?.status ?? null : null }))) })
  /** Girdiyi doğrular; sorun varsa kullanıcıya gösterilecek metin döner. */
  const checkSchedule = (s: ScheduleInput, viewer: Viewer): string | null => {
    if (s.skill && !d.registry.get(s.skill)) return `Bilinmeyen skill: ${s.skill}`
    if (s.projectId && !projects.get(s.projectId, viewer)) return 'Bilinmeyen proje'
    return nextRun(s.repeat, s.time, s.timeZone, Date.now()) === null ? 'Seçilen tarih ve saat geçmişte kaldı.' : null
  }

  app.get('/api/schedules', async (c) => c.json(await Promise.all(schedules.list(me(c)).map(scheduleView))))
  app.post('/api/schedules', async (c) => {
    if (!isAdmin(c)) return adminOnly(c)
    const parsed = ScheduleInput.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Geçersiz istek' }, 400)
    if (parsed.data.flow) return c.json({ error: 'Sosyal medya görevleri Sosyal medya sayfasındaki hesaptan açılır.' }, 400)
    const problem = checkSchedule(parsed.data, me(c))
    if (problem) return c.json({ error: problem }, 400)
    if (schedules.list(me(c)).length >= MAX_PER_USER) return c.json({ error: `En çok ${MAX_PER_USER} zamanlanmış görev olabilir.` }, 400)
    return c.json(await schedules.create(parsed.data, me(c).id), 201)
  })
  app.patch('/api/schedules/:id', async (c) => {
    const cur = schedules.get(c.req.param('id'), me(c))
    if (!cur) return c.json({ error: 'Bulunamadı' }, 404)
    const body: unknown = await c.req.json().catch(() => null)
    // Aç/kapat ile tam düzenleme ayrı doğrulanır ki hata metni anlaşılır olsun.
    const toggle = body !== null && typeof body === 'object' && 'enabled' in body
    const parsed = (toggle ? UpdateSchedule : ScheduleInput).safeParse(body)
    if (!parsed.success) return c.json({ error: toggle ? 'Geçersiz istek' : parsed.error.issues[0]?.message ?? 'Geçersiz istek' }, 400)
    const off = 'enabled' in parsed.data && !parsed.data.enabled
    const next: ScheduleInput = 'enabled' in parsed.data ? cur : parsed.data
    // Üye, yönetici olmadan önce kurduğu görevi yalnız duraklatabilir ya da silebilir.
    if (!isAdmin(c) && (cur.flow || !off)) return adminOnly(c)
    if (!('enabled' in parsed.data) && (cur.flow || parsed.data.flow)) return c.json({ error: 'Bu görev Sosyal medya sayfasındaki hesaptan düzenlenir.' }, 400)
    const problem = off ? null : checkSchedule(next, ownerOf(cur.ownerId))
    if (problem) return c.json({ error: problem }, 400)
    const enabled = 'enabled' in parsed.data ? parsed.data.enabled : cur.enabled || !!cur.pausedReason || cur.repeat.kind === 'once'
    const at = enabled ? nextRun(next.repeat, next.time, next.timeZone, Date.now()) : null
    // Durdurulmuş görev açılınca başarısızlık sayımı baştan başlar.
    const runs = enabled && cur.pausedReason ? [{ at: new Date().toISOString(), jobId: null, note: REOPENED, status: null }, ...cur.runs] : cur.runs
    const s = await schedules.patch(cur.id, { ...('enabled' in parsed.data ? {} : parsed.data), enabled, pausedReason: enabled ? null : cur.pausedReason, nextRunAt: at === null ? null : new Date(at).toISOString(), runs })
    return c.json(await scheduleView(s!))
  })
  app.delete('/api/schedules/:id', async (c) => {
    const s = schedules.get(c.req.param('id'), me(c))
    if (!s) return c.json({ error: 'Bulunamadı' }, 404)
    if (s.accountId && social.account(s.accountId)) return c.json({ error: 'Bu görev bir sosyal medya hesabına bağlı. Durdurmak için hesabı Sosyal medya sayfasından kapatın.' }, 400)
    await schedules.remove(s.id)
    return c.json({ ok: true as const })
  })
  /** Takvimi değiştirmeden şimdi bir kez çalıştırır. */
  app.post('/api/schedules/:id/run', async (c) => {
    const s = schedules.get(c.req.param('id'), me(c))
    if (!s) return c.json({ error: 'Bulunamadı' }, 404)
    if (!isAdmin(c)) return adminOnly(c)
    const r = await scheduler.run(s, Date.now(), true)
    return 'jobId' in r ? c.json(r, 201) : c.json({ error: r.note }, 409)
  })

  /** Kodla yönetilen akışı normal bir iş olarak açar: iş listesinde canlı izlenir, durdurulabilir, bitince konuşma sürer. */
  function flowJob<T>(o: { task: string; title: string; ownerId: string | null; work(c: { jobId: string; jobDir: string; signal: AbortSignal; now: number; emit(e: JobEvent): void }): Promise<T> }): { jobId: string; result: Promise<T> } {
    const now = Date.now()
    // Akışı kuran kişinin yöneticiliği alındıysa haber ve blog durmaz; iş sahipsiz açılır ve yöneticiye görünür.
    const id = openJob(o.task, 'd', 'work', null, 'auto', null, mayWork(o.ownerId) ? o.ownerId : null, null).id
    store.update(id, { title: `${o.title} · ${new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(now)}`.slice(0, 200) })
    store.emit(id, { type: 'user_message', content: o.task })
    const s = state(id)
    s.running = true
    s.controller = new AbortController()
    const signal = s.controller.signal
    const said: string[] = []
    const result = (async () => {
      store.setStatus(id, 'running')
      try {
        await mkdir(jobDir(id), { recursive: true })
        const r = await o.work({ jobId: id, jobDir: jobDir(id), signal, now, emit: (e) => { if (e.type === 'message') said.push(e.content); if (!s.deleted) store.emit(id, e) } })
        if (!s.deleted) store.setStatus(id, 'done')
        return r
      } catch (e) {
        const stopped = signal.aborted
        if (!s.deleted) {
          if (!stopped) store.emit(id, { type: 'error', message: e instanceof Error ? e.message : String(e) })
          store.setStatus(id, stopped ? 'cancelled' : 'failed')
        }
        throw stopped ? new DOMException('Durduruldu', 'AbortError') : e
      } finally {
        s.running = false
        s.controller = undefined
        if (!s.deleted) {
          // Tur bitince kullanıcı aynı işte konuşmayı sürdürebilsin.
          s.history = [{ role: 'system', content: systemPrompt(d.registry.list()) }, { role: 'user', content: o.task }, { role: 'assistant', content: said.join('\n\n') || 'Tur başlamadan durdu.' }]
          await d.persistence?.saveHistory(id, s.history).catch(() => {})
          void reindex(id).catch(() => {})
          const late = s.inbox.splice(0).map((m) => (typeof m === 'string' ? m : m.content))
          if (late.length) run(id, late.join('\n\n'), 'd')
        }
      }
    })()
    return { jobId: id, result }
  }

  // Sosyal medya akışı: zamanı hesaba bağlı görev verir, her çalışma bir gönderi çıkarır.
  const socialBusy = new Set<string>()
  /** Aynı saatteki hesaplar sırayla hazırlanır; görsel ve model sınırları birlikte zorlanmasın. */
  let socialLine: Promise<unknown> = Promise.resolve()
  /** Platform görseli kendisi indirir: yayın süresince tahmin edilemez bir adreste, girişsiz durur ve sonra kalkar. */
  const hosted = new Map<string, Uint8Array>()
  app.get('/sosyal-gorsel/:file', (c) => {
    const b = hosted.get(c.req.param('file'))
    return b ? c.body(new Uint8Array(b), 200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }) : c.json({ error: 'Bulunamadı' }, 404)
  })
  async function startSocial(a: SocialAccountRecord, ownerId: string | null, mayPublish: boolean): Promise<string> {
    if (d.auth && !d.auth.store.users().some((u) => u.email === ownerId && u.admin)) throw new Error('Sosyal medya görevini yalnız yönetici çalıştırabilir.')
    if (VIDEO_PLATFORMS.includes(a.platform)) throw new Error('Bu platform için gönderi hazırlanamıyor: Studio henüz video üretmiyor.')
    if (socialBusy.has(a.id)) throw new Error('Bu hesap için bir gönderi zaten hazırlanıyor.')
    if (!d.settings) throw new Error('Görsel servisi bu sunucuda kapalı.')
    const settings = d.settings
    const name = `${a.brand?.name ?? 'Setüstü'} · ${SOCIAL_PLATFORM_LABEL[a.platform]} @${a.handle}`
    const base = d.auth?.publicUrl?.replace(/\/$/, '')
    const before = socialLine
    socialBusy.add(a.id)
    const { jobId, result } = flowJob({
      task: `${name} için gönderi hazırla${mayPublish && a.method === 'otomatik' ? ' ve yayımla' : ' (taslak)'}.${a.guidance ? `\n\n${a.guidance}` : ''}`, title: name, ownerId,
      work: async (c) => {
        await Promise.race([before, new Promise((r) => { c.signal.addEventListener('abort', r, { once: true }) })])
        c.signal.throwIfAborted()
        // Sırada beklerken hesap değişmiş ya da kapatılmış olabilir.
        const account = social.account(a.id)
        if (!account) throw new Error('Hesap silinmiş.')
        const target = mayPublish && schedules.list().some((s) => s.accountId === account.id && s.enabled) ? await social.target(account, d.fetchImpl) : null
        if (target && !base) throw new Error('Yayın için sunucunun herkese açık adresi (PUBLIC_URL) gerekli.')
        return runSocial({
          store: social, account, registry: d.registry, model: d.model, patterns: prosePatterns, news: news.data.items, siteUrl: news.data.siteUrl,
          image: settingsImages(settings, d.fetchImpl), finish: imageFinisher(), preview: imagePreview(),
          ...(target ? { publish: { target, host: (b: Uint8Array) => {
            const file = `${randomUUID().replaceAll('-', '')}.jpg`
            hosted.set(file, b)
            return { url: `${base}/sosyal-gorsel/${file}`, close: () => { hosted.delete(file) } }
          } } } : {}),
        }, c)
      },
    })
    const done = result.catch(() => {}).finally(() => { socialBusy.delete(a.id) })
    // Sıradayken durdurulan iş, önündekini beklemeden biter; sonraki yine de öndekini beklemeli.
    socialLine = Promise.all([before, done])
    return jobId
  }
  app.use('/api/social/*', async (c, next) => (isAdmin(c) ? next() : adminOnly(c)))
  const socialView = () => social.view(schedules.list())
  app.get('/api/social', (c) => c.json(socialView()))
  app.post('/api/social/accounts', async (c) => {
    const parsed = SocialAccountInput.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Geçersiz istek' }, 400)
    try { await social.save(parsed.data) } catch (e) { return c.json({ error: (e as Error).message }, 400) }
    return c.json(socialView(), 201)
  })
  app.patch('/api/social/accounts/:id', async (c) => {
    const cur = social.account(c.req.param('id'))
    if (!cur) return c.json({ error: 'Bulunamadı' }, 404)
    const body: unknown = await c.req.json().catch(() => null)
    // Aç/kapat, anahtar ve tam düzenleme ayrı doğrulanır ki hata metni anlaşılır olsun.
    const small = body !== null && typeof body === 'object' && ('active' in body || 'token' in body)
    const parsed = (small ? SocialAccountUpdate : SocialAccountInput).safeParse(body)
    if (!parsed.success) return c.json({ error: small ? 'Geçersiz istek' : parsed.error.issues[0]?.message ?? 'Geçersiz istek' }, 400)
    const u = parsed.data
    const active = schedules.list().some((s) => s.accountId === cur.id && s.enabled)
    try {
      if ('active' in u) await syncSchedule(schedules, cur, u.active, me(c).id)
      else if ('token' in u) await social.connect(cur, u.token, d.fetchImpl)
      else {
        const a = await social.save(u, cur.id)
        await syncSchedule(schedules, a, active && !VIDEO_PLATFORMS.includes(a.platform), me(c).id)
      }
    } catch (e) { return c.json({ error: (e as Error).message }, 400) }
    return c.json(socialView())
  })
  app.delete('/api/social/accounts/:id', async (c) => {
    const cur = social.account(c.req.param('id'))
    if (!cur) return c.json({ error: 'Bulunamadı' }, 404)
    for (const s of schedules.list().filter((x) => x.accountId === cur.id)) await schedules.remove(s.id)
    await social.remove(cur.id)
    return c.json(socialView())
  })
  /** Takvimi beklemeden bir taslak hazırlar; hesap otomatik olsa da yayımlamaz. */
  app.post('/api/social/accounts/:id/run', async (c) => {
    const cur = social.account(c.req.param('id'))
    if (!cur) return c.json({ error: 'Bulunamadı' }, 404)
    try { return c.json({ jobId: await startSocial(cur, me(c).id, false) }, 201) } catch (e) { return c.json({ error: (e as Error).message }, 409) }
  })

  // Haber akışı: turlar kodla yönetilen bir iştir, iş listesinde canlı izlenir. Yalnız yönetici görür ve değiştirir.
  const newsRunner = new NewsRunner({
    store: news,
    ownerExists: (o) => !d.auth || !o || d.auth.store.users().some((u) => u.email === o),
    start: ({ count, stretch }) => {
      const { publish, siteUrl, key, ownerId } = news.data
      return flowJob({
        task: `Haber turu: ${count} haber hazırla${publish ? ' ve siteye gönder' : ' (taslak)'}.`, title: 'Haber turu', ownerId,
        work: (c) => runNews({
          store: news, registry: d.registry, model: d.model, sandbox: d.sandbox, patterns: prosePatterns, preview: imagePreview(),
          ...(d.settings ? { image: settingsImages(d.settings, d.fetchImpl) } : {}),
          ...(publish ? { site: new NewsSite(siteUrl, key, d.fetchImpl) } : {}),
        }, { ...c, count, stretch }),
      })
    },
  })
  app.use('/api/news', async (c, next) => (isAdmin(c) ? next() : adminOnly(c)))
  app.use('/api/news/*', async (c, next) => (isAdmin(c) ? next() : adminOnly(c)))
  app.get('/api/news', (c) => c.json(news.view(newsRunner.running)))
  app.patch('/api/news', async (c) => {
    const parsed = NewsUpdate.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Geçersiz istek' }, 400)
    const problem = await news.update(parsed.data, me(c).id)
    return problem ? c.json({ error: problem }, 400) : c.json(news.view(newsRunner.running))
  })
  app.post('/api/news/run', async (c) => {
    const parsed = NewsRunRequest.safeParse(await c.req.json().catch(() => ({})))
    if (!parsed.success) return c.json({ error: 'Geçersiz istek' }, 400)
    if (news.data.ownerId === null && d.auth) await news.patch({ ownerId: me(c).id })
    const r = await newsRunner.run({ count: parsed.data.count, stretch: false })
    return 'error' in r ? c.json({ error: r.error }, 409) : c.json({ jobId: r.jobId }, 201)
  })

  // Blog akışı: haftanın konuları e-postayla bildirilir, makaleler ajan onayıyla yayımlanır. Site adresi ve anahtarı haber akışınınkidir.
  const studioUrl = (d.publicUrl ?? 'http://localhost:3000').replace(/\/+$/, '')
  const mailReady = () => !!d.settings?.get().smtp
  const blogDeps = (): BlogDeps => ({
    store: blog, registry: d.registry, model: d.model, patterns: prosePatterns, siteUrl: news.data.siteUrl, preview: imagePreview(),
    ...(d.settings ? { image: settingsImages(d.settings, d.fetchImpl) } : {}),
    ...(blog.data.publish ? { site: new BlogSite(news.data.siteUrl, news.data.key, d.fetchImpl) } : {}),
  })
  const blogRunner = new BlogRunner(() => ({
    store: blog,
    ownerExists: (o) => !d.auth || !o || d.auth.store.users().some((u) => u.email === o),
    plan: (o) => flowJob({ task: 'Haftanın blog konularını belirle.', title: 'Blog konuları', ownerId: blog.data.ownerId, work: (c) => planBlog(blogDeps(), c, o) }),
    write: (t) => flowJob({ task: `Blog makalesi: ${t.title}${blog.data.publish ? '' : ' (taslak)'}`, title: `Blog: ${t.title}`.slice(0, 120), ownerId: blog.data.ownerId, work: (c) => writeBlog(blogDeps(), c, t) }),
    mail: blog.data.publish ? () => sendMail(d.settings?.get().smtp, blog.data.mailTo, 'blog-konulari', planMail(blog, `${studioUrl}/blog-akisi`)) : null,
  }))
  const blogView = () => blog.view({ running: blogRunner.running, siteUrl: news.data.siteUrl, hasKey: !!news.data.key, mailReady: mailReady() })
  // Kendi kendine çalışan işler durunca yöneticiye haber verir. Başka kullanıcıların özel görevleri e-postaya girmez.
  const watcher = new Watcher({
    file: d.watchFile,
    tell: (p) => {
      for (const id of d.auth ? d.auth.store.users().filter((u) => u.admin).map((u) => u.email) : [LOCAL.id]) messenger.say(id, 'hope', `${p.title}. ${p.detail}\n\n[Studio'da aç](${studioUrl}${p.page})`)
    },
    input: async () => {
      const admins = d.auth?.store.users().filter((u) => u.admin).map((u) => u.email)
      return {
        news: news.data, blog: blog.data,
        schedules: schedules.list().filter((s) => s.ownerId === null || !admins || admins.includes(s.ownerId)),
        status: async (id) => (await store.get(id))?.status,
        backup: await readBackupStatus(d.backupStatusFile),
        accounts: d.accounts ? await d.accounts.list() : [],
      }
    },
    send: () => {
      const s = d.settings?.get()
      return s?.smtp && s.alertTo ? (p) => sendMail(s.smtp, s.alertTo!, 'uyari', { problems: p.map((x) => ({ title: x.title, detail: x.detail, url: studioUrl + x.page })) }) : null
    },
  })
  const claimBlog = async (c: Parameters<typeof me>[0]) => { if (blog.data.ownerId === null && d.auth) await blog.patch({ ownerId: me(c).id }) }
  app.use('/api/blog', async (c, next) => (isAdmin(c) ? next() : adminOnly(c)))
  app.use('/api/blog/*', async (c, next) => (isAdmin(c) ? next() : adminOnly(c)))
  app.get('/api/blog', (c) => c.json(blogView()))
  app.patch('/api/blog', async (c) => {
    const parsed = BlogUpdate.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Geçersiz istek' }, 400)
    const problem = await blog.update(parsed.data, me(c).id, { key: !!news.data.key, mail: mailReady() })
    return problem ? c.json({ error: problem }, 400) : c.json(blogView())
  })
  app.post('/api/blog/plan', async (c) => {
    await claimBlog(c)
    const r = blogRunner.planNow()
    return 'error' in r ? c.json({ error: r.error }, 409) : c.json({ jobId: r.jobId }, 201)
  })
  app.post('/api/blog/topics', async (c) => {
    const parsed = BlogTopicInput.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Geçersiz istek' }, 400)
    const problem = await blog.add(parsed.data)
    return problem ? c.json({ error: problem }, 400) : c.json(blogView(), 201)
  })
  app.put('/api/blog/topics/:id', async (c) => {
    const parsed = BlogTopicInput.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Geçersiz istek' }, 400)
    const problem = await blog.edit(c.req.param('id'), parsed.data)
    return problem ? c.json({ error: problem }, 409) : c.json(blogView())
  })
  app.delete('/api/blog/topics/:id', async (c) => {
    const problem = await blog.edit(c.req.param('id'), null)
    return problem ? c.json({ error: problem }, 409) : c.json(blogView())
  })
  app.post('/api/blog/topics/:id/run', async (c) => {
    await claimBlog(c)
    const r = await blogRunner.writeNow(c.req.param('id'))
    return 'error' in r ? c.json({ error: r.error }, 409) : c.json({ jobId: r.jobId }, 201)
  })

  app.get('/api/jobs/:id', async (c) => {
    const job = await visibleJob(c, c.req.param('id'))
    return job ? c.json(job) : c.json({ error: 'Bulunamadı' }, 404)
  })

  // Çalışan işe yön verir; bitmiş işi aynı konuşmada sürdürür.
  app.post('/api/jobs/:id/messages', async (c) => {
    const id = c.req.param('id')
    const parsed = SendMessageRequest.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues }, 400)
    const job = await visibleJob(c, id)
    if (!job || !(await store.revive(id))) return c.json({ error: 'Bulunamadı' }, 404)
    const s = state(id)
    // Çalışırken mod değişmez; bitmiş işi üye ancak sohbete çevirerek sürdürür.
    if ((s.running ? job.mode : parsed.data.mode ?? job.mode) === 'work' && !isAdmin(c)) return workOnly(c)
    const pending = takeUploads(me(c).id, parsed.data.attachments)
    if (typeof pending === 'string') return c.json({ error: pending }, 400)
    const att = await attach(id, pending, (parsed.data.mode ?? job.mode) === 'chat' || !!job.workspaceId)
    store.emit(id, { type: 'user_message', content: parsed.data.content, ...(att.paths.length ? { attachments: att.paths } : {}) })
    const content = parsed.data.content + att.note
    if (s.running) {
      s.inbox.push(att.images.length ? { content, images: att.images } : content)
      return c.json({ mode: 'steered' as const })
    }
    let mode = job.mode
    const want = parsed.data.mode
    if (want && want !== job.mode) {
      // Mod değişince konuşmanın sistem metni yeni moda göre yenilenir; geçmiş korunur.
      const history = s.history ?? (await d.persistence?.loadHistory(id)) ?? []
      const project = job.projectId ? projects.get(job.projectId, ownerOf(job.ownerId)) : undefined
      const wsp = job.workspaceId ? d.workspaces?.get(job.workspaceId, d.workspaces.ownerOf(job.workspaceId) ?? '') : undefined
      const system = withProject(want === 'chat' ? chatPrompt() : systemPrompt(d.registry.list()), project) + (wsp && want === 'work' ? workspacePrompt(wsp) : '')
      if (history[0]?.role === 'system') history[0] = { role: 'system', content: system }
      else history.unshift({ role: 'system', content: system })
      s.history = history
      store.setMode(id, want)
      mode = want
    }
    run(id, content, parsed.data.tier ?? job.tier, mode, undefined, att.images)
    return c.json({ mode: 'continued' as const })
  })

  // İşi kalıcı siler: çalışıyorsa durdurur; konuşma, dosyalar ve arama kaydı gider. Hafıza olguları kalır.
  app.delete('/api/jobs/:id', async (c) => {
    const id = c.req.param('id')
    if (!(await visibleJob(c, id))) return c.json({ error: 'Bulunamadı' }, 404)
    const s = state(id)
    s.deleted = true
    s.inbox.length = 0
    if (s.running) {
      s.controller?.abort()
      store.cancelApprovals(id)
      for (let i = 0; i < 50 && s.running; i++) await new Promise((r) => setTimeout(r, 100))
    }
    await store.forget(id)
    await d.persistence?.deleteJob(id)
    index?.remove(id)
    messenger.jobRemoved(id)
    await rm(jobDir(id), { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    states.delete(id)
    return c.json({ ok: true as const })
  })

  // Ek yükleme: dosya bellekte bekler, iş açılırken ya da mesajla birlikte işe bağlanır.
  app.post('/api/uploads', async (c) => {
    const owner = me(c).id
    sweepUploads()
    if ([...uploads.values()].filter((u) => u.owner === owner).length >= UPLOADS_PER_USER) {
      return c.json({ error: 'Bekleyen ek çok; önce gönder ya da birkaçını kaldır.' }, 429)
    }
    const form = await c.req.parseBody().catch(() => null)
    const file = form?.['file']
    if (!(file instanceof File)) return c.json({ error: 'Dosya yok' }, 400)
    if (file.size > UPLOAD_LIMITS.pdf) return c.json({ error: `Dosya ${LIMIT_TEXT.pdf} sınırını aşıyor` }, 413)
    const data = Buffer.from(await file.arrayBuffer())
    const kind = sniff(data)
    if (!kind) {
      return c.json({ error: 'Bu dosya türü eklenemez. Metin dosyası (txt, md, csv, json, kod…), PDF ya da görsel (PNG, JPEG, GIF, WebP) ekleyin.' }, 415)
    }
    if (data.length > UPLOAD_LIMITS[kind.kind]) {
      return c.json({ error: `${kind.kind === 'image' ? 'Görsel' : kind.kind === 'pdf' ? 'PDF' : 'Dosya'} ${LIMIT_TEXT[kind.kind]} sınırını aşıyor` }, 413)
    }
    let text: string | undefined
    if (kind.kind === 'pdf') {
      try { text = (await (d.pdfText ?? pdftotext)(data)).trim() } catch (e) { return c.json({ error: (e as Error).message }, 422) }
      if (!text) return c.json({ error: 'Bu PDF\'te okunabilir metin yok (taranmış sayfa olabilir). Sayfaları görsel olarak ekleyin.' }, 422)
    }
    const id = randomUUID()
    const name = safeName(file.name)
    uploads.set(id, { owner, name, data, at: Date.now(), kind: kind.kind, ...(text !== undefined ? { text } : {}), ...(kind.kind === 'image' ? { mime: kind.mime } : {}) })
    return c.json({ id, name, bytes: data.length }, 201)
  })

  app.delete('/api/uploads/:id', (c) => {
    const u = uploads.get(c.req.param('id'))
    if (u && u.owner === me(c).id) uploads.delete(c.req.param('id'))
    return c.json({ ok: true as const })
  })

  app.post('/api/jobs/:id/stop', async (c) => {
    const id = c.req.param('id')
    if (!(await visibleJob(c, id))) return c.json({ error: 'Bulunamadı' }, 404)
    const s = states.get(id)
    if (!s?.running || !s.controller) return c.json({ error: 'İş çalışmıyor' }, 409)
    s.controller.abort()
    store.cancelApprovals(id)
    return c.json({ ok: true as const })
  })

  app.get('/api/jobs/:id/files', async (c) => {
    const id = c.req.param('id')
    if (!(await visibleJob(c, id))) return c.json({ error: 'Bulunamadı' }, 404)
    return c.json(await listFiles(jobDir(id)))
  })

  app.get('/api/jobs/:id/files/*', async (c) => {
    const id = c.req.param('id')
    if (!(await visibleJob(c, id))) return c.json({ error: 'Bulunamadı' }, 404)
    const marker = `/files/`
    const raw = c.req.path.slice(c.req.path.indexOf(marker) + marker.length)
    let path: string
    try { path = raw.split('/').map(decodeURIComponent).join('/') } catch { return c.json({ error: 'Geçersiz yol' }, 400) }
    const v = c.req.query('v')
    const version = v === undefined ? undefined : Number(v)
    let body: Buffer
    try {
      body = await readVersion(jobDir(id), path, version)
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      return code === 'ENOENT' ? c.json({ error: 'Dosya yok' }, 404) : c.json({ error: (e as Error).message }, 400)
    }
    // Ajan çıktısı güvenilmez içeriktir: tarayıcıda betik çalışmasın.
    return c.body(new Uint8Array(body), 200, {
      'content-type': MIME[extname(path).toLowerCase()] ?? 'application/octet-stream',
      'content-security-policy': "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'",
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
    })
  })

  app.get('/api/jobs/:id/events', async (c) => {
    const id = c.req.param('id')
    const queue: JobEvent[] = []
    let wake: (() => void) | undefined
    if (!(await visibleJob(c, id))) return c.json({ error: 'Bulunamadı' }, 404)
    const sub = await store.subscribe(id, (e) => { queue.push(e); wake?.() })
    if (!sub) return c.json({ error: 'Bulunamadı' }, 404)
    queue.unshift(...sub.past)
    // Ters vekil (nginx) akışı tamponlamasın: yanıt parçaları anında gitsin.
    c.header('X-Accel-Buffering', 'no')
    return streamSSE(c, async (stream) => {
      stream.onAbort(() => { sub.unsubscribe(); wake?.() })
      while (!stream.aborted) {
        if (d.auth && !d.auth.store.sessions(me(c).id).some((s) => s.ref === c.get('session'))) break // cihaz uzaktan çıkarıldı
        const e = queue.shift()
        if (!e) {
          if (!sub.live) break // bitmiş iş: kayıttaki olaylar gönderildi
          // Uzun model çağrısında bağlantı boşta kopmasın diye 20 sn'de bir ping.
          let idle: ReturnType<typeof setTimeout> | undefined
          const quiet = await new Promise<boolean>((r) => { wake = () => r(false); idle = setTimeout(() => r(true), PING_MS) })
          clearTimeout(idle)
          if (quiet && !stream.aborted && !queue.length) await stream.writeSSE({ event: 'ping', data: '{"type":"ping"}' })
          continue
        }
        await stream.writeSSE({ event: e.type, data: JSON.stringify(e) })
        // Bitiş olayı geldiğinde, ardından yeni bir çalıştırma başlamadıysa akışı kapat.
        if (e.type === 'status' && TERMINAL.has(e.status) && !queue.length && !states.get(id)?.running) break
      }
      sub.unsubscribe()
    })
  })

  app.patch('/api/jobs/:id', async (c) => {
    const parsed = UpdateJobRequest.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Geçersiz istek' }, 400)
    const id = c.req.param('id')
    if (!(await visibleJob(c, id)) || !(await store.revive(id))) return c.json({ error: 'Bulunamadı' }, 404)
    const { title, model, tier } = parsed.data
    const job = store.update(id, {
      ...(title !== undefined ? { title } : {}),
      ...(model !== undefined ? { model } : {}),
      ...(tier !== undefined ? { tier } : {}),
    })
    if (!job) return c.json({ error: 'Bulunamadı' }, 404)
    return c.json(job)
  })

  // Seçilebilir modeller: ağ geçidinin listesi, kısa süre önbellekte. Anahtar istemciye gitmez.
  let modelCache: { at: number; list: ModelList } | undefined
  app.get('/api/models', async (c) => {
    // Kullanıcının açık bilgisayarındaki Ollama modelleri listenin sonuna eklenir (önbelleğe girmez).
    const s = d.settings?.get()
    // Seçilen OpenRouter modelleri (anahtar kayıtlıysa) ve kullanıcının açık bilgisayarındaki Ollama modelleri
    // listenin sonuna eklenir (önbelleğe girmez).
    const local = [...(s?.openrouterKey ? s.openrouterModels ?? [] : []), ...(d.workspaces?.localModels(whoAmI(c)) ?? [])]
    const withLocal = (l: ModelList): ModelList => (local.length ? { ...l, models: [...l.models, ...local.filter((m) => !l.models.includes(m))] } : l)
    if (!s) return c.json(withLocal({ models: [], tiers: { e: '', d: '', g: '' }, message: local.length ? null : 'Model listesi bu sunucuda yok' }))
    if (modelCache && Date.now() - modelCache.at < 60_000) return c.json(withLocal(modelCache.list))
    let list: ModelList
    try {
      const res = await fetch(`${s.gatewayUrl.replace(/\/$/, '')}/models`, { headers: { authorization: `Bearer ${s.gatewayKey}` }, signal: AbortSignal.timeout(10_000) })
      const data = res.ok ? (await res.json().catch(() => null)) as { data?: { id?: unknown }[] } | null : null
      const models = (data?.data ?? []).map((m) => String(m.id ?? '')).filter((m) => ModelName.safeParse(m).success)
      list = { models, tiers: { ...s.models }, message: res.ok ? null : `Ağ geçidi HTTP ${res.status}` }
    } catch (e) {
      list = { models: [], tiers: { ...s.models }, message: `Ağ geçidine ulaşılamadı: ${(e as Error).message}` }
    }
    if (!list.message) modelCache = { at: Date.now(), list }
    return c.json(withLocal(list))
  })

  app.post('/api/jobs/:id/permission', async (c) => {
    const parsed = SetPermission.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'Geçersiz yetki düzeyi' }, 400)
    const id = c.req.param('id')
    const cur = await visibleJob(c, id)
    if (!cur) return c.json({ error: 'Bulunamadı' }, 404)
    // Yöneticiliği alınan kişi süren işini durdurabilir ya da onaya bağlayabilir, yetkisini artıramaz.
    if (cur.mode === 'work' && parsed.data.permission !== 'ask' && !isAdmin(c)) return workOnly(c)
    await store.revive(id)
    const job = store.setPermission(id, parsed.data.permission)
    return job ? c.json(job) : c.json({ error: 'Bulunamadı' }, 404)
  })

  app.post('/api/approvals/:id', async (c) => {
    const parsed = ApprovalDecision.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues }, 400)
    const jobId = store.approvalJob(c.req.param('id'))
    const job = jobId ? await visibleJob(c, jobId) : undefined
    if (!job) return c.json({ error: 'Bulunamadı' }, 404)
    if (job.mode === 'work' && parsed.data.approved && !isAdmin(c)) return workOnly(c)
    return store.decide(c.req.param('id'), parsed.data.approved) ? c.json({ ok: true as const }) : c.json({ error: 'Bulunamadı' }, 404)
  })

  // Ayarlar. Anahtar yalnız yazılır; okuma "kayıtlı mı" bilgisini döner.
  // Model hesapları. Yalnız oturum açmış Studio kullanıcısı erişir (requireAuth /api/* üstünde).
  const accounts = d.accounts
  const noAccounts = (c: Context) => c.json({ error: 'Hesap bağlama bu sunucuda kapalı' }, 404)
  // Model hesapları ve ortak ayarlar tüm kullanıcıları etkiler: yalnız yönetici.
  app.use('/api/accounts/*', async (c, next) => (isAdmin(c) ? next() : adminOnly(c)))
  app.use('/api/accounts', async (c, next) => (isAdmin(c) ? next() : adminOnly(c)))
  app.get('/api/accounts', async (c) => {
    if (!accounts) return noAccounts(c)
    const list = await accounts.list()
    return c.json(list.map((a) => ({ ...a, flow: accounts.flow(a.provider) })))
  })
  app.post('/api/accounts/:p/login', async (c) => {
    const p = c.req.param('p')
    if (!accounts) return noAccounts(c)
    if (!isProvider(p)) return c.json({ error: 'Bilinmeyen sağlayıcı' }, 404)
    return c.json(await accounts.start(p))
  })
  app.get('/api/accounts/:p/login', (c) => {
    const p = c.req.param('p')
    if (!accounts) return noAccounts(c)
    if (!isProvider(p)) return c.json({ error: 'Bilinmeyen sağlayıcı' }, 404)
    return c.json(accounts.flow(p))
  })
  app.delete('/api/accounts/:p/login', (c) => {
    const p = c.req.param('p')
    if (!accounts) return noAccounts(c)
    if (!isProvider(p)) return c.json({ error: 'Bilinmeyen sağlayıcı' }, 404)
    accounts.cancel(p)
    return c.json({ ok: true })
  })
  app.post('/api/accounts/claude/code', async (c) => {
    if (!accounts) return noAccounts(c)
    const body = (await c.req.json().catch(() => null)) as { code?: unknown } | null
    if (typeof body?.code !== 'string') return c.json({ error: 'code gerekli' }, 400)
    return c.json(await accounts.submitCode(body.code))
  })
  app.post('/api/accounts/:p/logout', async (c) => {
    const p = c.req.param('p')
    if (!accounts) return noAccounts(c)
    if (!isProvider(p)) return c.json({ error: 'Bilinmeyen sağlayıcı' }, 404)
    return c.json(await accounts.logout(p))
  })

  // Yedek durumu yalnız yöneticiye: arşiv adı ve hedef klasör iç bilgidir.
  app.get('/api/backup-status', async (c) => (isAdmin(c) ? c.json(await readBackupStatus(d.backupStatusFile)) : adminOnly(c)))
  // En yeni yedeğin ŞİFRELİ kopyası (age). Sunucuda çözecek anahtar yoktur; yalnız yönetici indirir.
  app.get('/api/backups/latest', async (c) => {
    if (!isAdmin(c)) return adminOnly(c)
    const dl = await latestDownload(d.backupStatusFile)
    if (!dl) return c.json({ error: 'İndirilebilir yedek yok' }, 404)
    return new Response(Readable.toWeb(createReadStream(dl.path)) as ReadableStream, {
      headers: {
        'content-type': 'application/octet-stream',
        'content-length': String(dl.bytes),
        'content-disposition': `attachment; filename="${dl.name}"`,
        'x-backup-sha256': dl.sha256,
        'cache-control': 'no-store',
      },
    })
  })

  app.get('/api/settings', (c) => (d.settings ? c.json(d.settings.public()) : c.json({ error: 'Ayarlar bu sunucuda kapalı' }, 404)))
  app.put('/api/settings', async (c) => {
    if (!isAdmin(c)) return adminOnly(c)
    if (!d.settings) return c.json({ error: 'Ayarlar bu sunucuda kapalı' }, 404)
    const parsed = SettingsUpdate.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Geçersiz ayar' }, 400)
    return c.json(await d.settings.update(parsed.data))
  })
  // E-posta hesabı: yalnız yönetici; şifre hiçbir yanıtta dönmez.
  app.use('/api/settings/mail', async (c, next) => (!isAdmin(c) ? adminOnly(c) : d.settings ? next() : c.json({ error: 'Ayarlar bu sunucuda kapalı' }, 404)))
  app.use('/api/settings/mail/*', async (c, next) => (!isAdmin(c) ? adminOnly(c) : d.settings ? next() : c.json({ error: 'Ayarlar bu sunucuda kapalı' }, 404)))
  const mailView = () => ({ ...d.settings!.mail(), alertError: watcher.error })
  app.get('/api/settings/mail', (c) => c.json(mailView()))
  app.put('/api/settings/mail', async (c) => {
    const parsed = MailUpdate.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Geçersiz ayar' }, 400)
    const problem = await d.settings!.updateMail(parsed.data)
    return problem ? c.json({ error: problem }, 400) : c.json(mailView())
  })
  app.put('/api/settings/mail/alerts', async (c) => {
    const parsed = MailAlerts.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Geçersiz istek' }, 400)
    if (parsed.data.to && !mailReady()) return c.json({ error: 'Önce e-posta hesabını kaydedin.' }, 400)
    await d.settings!.updateAlerts(parsed.data.to)
    return c.json(mailView())
  })
  app.post('/api/settings/mail/test', async (c) => {
    const parsed = MailTest.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Geçersiz istek' }, 400)
    try { await sendMail(d.settings!.get().smtp, parsed.data.to, 'deneme', { manageUrl: `${studioUrl}/ayarlar` }) } catch (e) { return c.json({ error: (e as Error).message }, 502) }
    return c.json({ ok: true })
  })
  app.post('/api/settings/test', async (c) => {
    if (!isAdmin(c)) return adminOnly(c)
    if (!d.settings) return c.json({ error: 'Ayarlar bu sunucuda kapalı' }, 404)
    const parsed = SettingsUpdate.safeParse(await c.req.json().catch(() => ({})))
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Geçersiz ayar' }, 400)
    // Boş anahtar denemede "kayıtlı anahtarı kullan" demektir.
    const u = parsed.data
    const trial = merge(d.settings.get(), { ...u, gatewayKey: u.gatewayKey || undefined })
    return c.json(await testConnection(trial, d.fetchImpl))
  })

  // OpenRouter kataloğu: yönetici model seçerken. 10 dakika önbellekte.
  let openrouterCache: { at: number; models: OpenrouterModel[] } | undefined
  app.get('/api/settings/openrouter/models', async (c) => {
    if (!isAdmin(c)) return adminOnly(c)
    if (!openrouterCache || Date.now() - openrouterCache.at > 600_000) {
      try { openrouterCache = { at: Date.now(), models: await openrouterCatalog(d.fetchImpl) } } catch (e) { return c.json({ error: (e as Error).message }, 502) }
    }
    return c.json({ models: openrouterCache.models })
  })

  // Bilge (TÜBİTAK BİLGEM) çevirisi. Model Gateway üzerinden, yerel Ollama'da çalışır.
  const bilgeModel = d.bilge?.model ?? BILGE_DEFAULT_MODEL
  const bilgeFeedback = d.bilge?.feedback ?? FeedbackStore.memory()
  app.get('/api/bilge', async (c) => {
    if (!d.settings) return c.json({ model: bilgeModel, available: false, message: 'Ayarlar bu sunucuda kapalı' })
    const s = d.settings.get()
    try {
      const r = await (d.fetchImpl ?? fetch)(`${s.gatewayUrl.replace(/\/$/, '')}/models`, {
        headers: { authorization: `Bearer ${s.gatewayKey}` }, signal: AbortSignal.timeout(5000),
      })
      if (!r.ok) return c.json({ model: bilgeModel, available: false, message: `Gateway yanıtı: HTTP ${r.status}` })
      const ids = (((await r.json()) as { data?: Array<{ id?: unknown }> }).data ?? []).map((m) => m.id)
      return ids.includes(bilgeModel)
        ? c.json({ model: bilgeModel, available: true, message: 'Hazır' })
        : c.json({ model: bilgeModel, available: false, message: 'Model Ollama\'da yüklü değil' })
    } catch {
      return c.json({ model: bilgeModel, available: false, message: 'Gateway\'e ulaşılamadı' })
    }
  })
  app.post('/api/bilge/translate', async (c) => {
    if (!d.settings) return c.json({ error: 'Ayarlar bu sunucuda kapalı' }, 404)
    const parsed = BilgeTranslateRequest.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Geçersiz istek' }, 400)
    const started = Date.now()
    try {
      const output = await bilgeTranslate(d.settings.get(), bilgeModel, parsed.data.text, parsed.data.target, {
        ...(d.fetchImpl ? { fetchImpl: d.fetchImpl } : {}), signal: c.req.raw.signal,
      })
      return c.json({ model: bilgeModel, output, ms: Date.now() - started })
    } catch (e) {
      const status = e instanceof BilgeError ? e.status : 502
      const code = status === 429 ? 429 : status === 503 ? 503 : status === 499 ? 400 : 502
      return c.json({ error: e instanceof BilgeError ? e.message : 'Çeviri başarısız' }, code)
    }
  })
  app.get('/api/bilge/feedback', (c) => c.json(bilgeFeedback.list()))
  app.post('/api/bilge/feedback', async (c) => {
    const parsed = BilgeFeedbackInput.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Geçersiz değerlendirme' }, 400)
    return c.json(await bilgeFeedback.add(parsed.data), 201)
  })
  // Maskeli rapor; kullanıcı kendisi paylaşır. Varsayılan yalnız hatalı bulunanlar.
  app.get('/api/bilge/feedback/export', (c) => {
    const md = exportMarkdown(bilgeFeedback.list().reverse(), c.req.query('all') !== '1')
    return c.body(md, 200, { 'content-type': 'text/markdown; charset=utf-8', 'content-disposition': 'attachment; filename="bilge-geri-bildirim.md"' })
  })

  return { app, store, scheduler, newsRunner, blogRunner, watcher, messengerTick, inboxTick }
}
