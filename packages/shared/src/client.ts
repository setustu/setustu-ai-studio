// Üç istemcinin de kullandığı API istemcisi. Yalnız fetch kullanır (tarayıcı, React Native, Node).
import { z } from 'zod'
import {
  ApprovalDecision, CompanyInfo, SetprojectLink, BilgeFeedback, BilgeFeedbackInput, BilgeStatus, BilgeTranslateRequest, BilgeTranslation, type BilgeTarget, MemoryFact, OpenrouterModel, BrowsePage, type Permission, BrowseRequest, ConnectionTest, CreateJobRequest, CreateProject, ModelList, UpdateJobRequest, FileEntry, Job, Project, SendMessageRequest, SendMessageResult, Schedule, ScheduleInput, type UpdateSchedule, Settings, Upload, SettingsUpdate, SkillDetail, SkillSummary, UpdateProject, MailSettings, type MailUpdate,
} from './schemas.ts'
import { BlogState, type BlogTopicInput, type BlogUpdate } from './blog.ts'
import { AccountDevice, InboxAccount, type InboxInput, MessengerMeeting, MessengerMessage, MessengerOverview, MessengerPage, MessengerSettings, type MeetingInput, type MessengerPrefs, type MessengerSend, type PushSubscriptionInput } from './messenger.ts'
import { NewsState, type NewsUpdate } from './news.ts'
import { SocialState, type SocialAccountInput, type SocialAccountUpdate } from './social.ts'

export interface StudioClient {
  skills(): Promise<SkillSummary[]>
  skill(name: string): Promise<SkillDetail>
  /** Sayfayı sunucu üzerinden açar; hata durumunda sunucunun mesajını taşıyan Error fırlatır. */
  browse(url: string): Promise<BrowsePage>
  setPermission(id: string, permission: Permission): Promise<Job>
  projects(): Promise<Project[]>
  createProject(p: z.input<typeof CreateProject>): Promise<Project>
  updateProject(id: string, p: UpdateProject): Promise<Project>
  deleteProject(id: string): Promise<void>
  /** Zamanlanmış görevler. Hata durumunda sunucunun mesajını taşıyan Error fırlatılır. */
  schedules(): Promise<Schedule[]>
  createSchedule(s: ScheduleInput): Promise<Schedule>
  updateSchedule(id: string, u: UpdateSchedule): Promise<Schedule>
  deleteSchedule(id: string): Promise<void>
  /** Takvimi değiştirmeden şimdi bir kez çalıştırır. */
  runSchedule(id: string): Promise<{ jobId: string }>
  /** Haber akışı (yönetici). Hata durumunda sunucunun mesajını taşıyan Error fırlatılır. */
  news(): Promise<NewsState>
  social(): Promise<SocialState>
  createSocialAccount(a: SocialAccountInput): Promise<SocialState>
  updateSocialAccount(id: string, u: SocialAccountUpdate): Promise<SocialState>
  deleteSocialAccount(id: string): Promise<SocialState>
  runSocialAccount(id: string): Promise<{ jobId: string }>
  updateNews(u: NewsUpdate): Promise<NewsState>
  /** Takvimi beklemeden bir tur başlatır. */
  runNews(count: number): Promise<{ jobId: string }>
  /** Blog akışı (yönetici). */
  blog(): Promise<BlogState>
  updateBlog(u: BlogUpdate): Promise<BlogState>
  /** Haftanın konularını hemen belirler. */
  planBlog(): Promise<{ jobId: string }>
  addBlogTopic(t: BlogTopicInput): Promise<BlogState>
  updateBlogTopic(id: string, t: BlogTopicInput): Promise<BlogState>
  removeBlogTopic(id: string): Promise<BlogState>
  /** Gününü beklemeden bu konuyu yazdırır. */
  writeBlogTopic(id: string): Promise<{ jobId: string }>
  /** Mesajlaşma: sohbetler ve sohbetten başlatılan işler. Hata durumunda sunucunun mesajını taşıyan Error fırlatılır. */
  messenger(): Promise<MessengerOverview>
  /** Sohbetin en yeni mesajları; before verilirse o sıradan öncekiler. */
  messengerPage(chief: string, before?: number): Promise<MessengerPage>
  messengerSend(chief: string, m: MessengerSend): Promise<MessengerMessage>
  messengerRead(chief: string, seq: number): Promise<void>
  /** Gelemeyen yanıtı yeniden ister. */
  messengerRetry(chief: string): Promise<void>
  /** İş önerisini başlatır ya da geri çevirir. */
  messengerDecide(chief: string, messageId: string, accept: boolean): Promise<void>
  /** Sohbeti kalıcı siler; başlatılmış işler kalır. */
  messengerClear(chief: string): Promise<void>
  /** Mail kartındaki "Taslak yaz": taslak yeni kart olarak gelir. */
  mailDraft(item: string): Promise<void>
  /** Set'in okuduğu posta kutuları; kişiye özeldir. */
  inboxes(): Promise<InboxAccount[]>
  saveInbox(i: InboxInput): Promise<InboxAccount[]>
  switchInbox(id: string, on: boolean): Promise<InboxAccount[]>
  removeInbox(id: string): Promise<InboxAccount[]>
  messengerMeet(m: MeetingInput): Promise<MessengerMeeting>
  /** round: herkes bir kez söz alır. end: özet ve iş dağılımı yazılır. */
  messengerMeeting(id: string, action: 'round' | 'end'): Promise<void>
  messengerEventsUrl(): string
  messengerSettings(): Promise<MessengerSettings>
  messengerSavePrefs(p: MessengerPrefs): Promise<MessengerSettings>
  messengerDropReminder(id: string): Promise<void>
  /** Bu cihazın bildirim aboneliği. */
  pushSubscribe(s: PushSubscriptionInput): Promise<void>
  pushUnsubscribe(endpoint: string): Promise<void>
  /** Bu cihaza deneme bildirimi yollar. */
  pushTest(endpoint: string): Promise<void>
  /** Hesabın açık olduğu cihazlar; giriş kapalıysa boş. */
  devices(): Promise<AccountDevice[]>
  /** Cihazın oturumunu kapatır; bildirimleri de kesilir. */
  closeDevice(id: string): Promise<void>
  createJob(req: z.input<typeof CreateJobRequest>): Promise<Job>
  job(id: string): Promise<Job>
  /** En yeni işler; project verilirse yalnız o projenin işleri, q verilirse başlık ve konuşmada arama. */
  jobs(limit?: number, project?: string, q?: string): Promise<Job[]>
  /** İşi kalıcı siler (konuşma, dosyalar). */
  deleteJob(id: string): Promise<void>
  /** Ad ve model değişikliği. */
  updateJob(id: string, u: UpdateJobRequest): Promise<Job>
  /** Seçilebilir modeller (ağ geçidinden). */
  models(): Promise<ModelList>
  /** Mesaja eklenecek metin dosyasını yükler; hata durumunda sunucunun mesajını taşıyan Error fırlatır. */
  upload(file: Blob, name: string): Promise<Upload>
  /** Gönderilmemiş eki bırakır. */
  dropUpload(id: string): Promise<void>
  /** Çalışan işe yön verir ya da bitmiş işi sürdürür. */
  send(jobId: string, req: SendMessageRequest): Promise<SendMessageResult>
  stop(jobId: string): Promise<void>
  files(jobId: string): Promise<FileEntry[]>
  fileUrl(jobId: string, path: string, version?: number): string
  decide(approvalId: string, decision: ApprovalDecision): Promise<void>
  eventsUrl(jobId: string): string
  settings(): Promise<Settings>
  updateSettings(u: SettingsUpdate): Promise<Settings>
  /** E-posta (SMTP) hesabı; yönetici. */
  mail(): Promise<MailSettings>
  updateMail(u: MailUpdate): Promise<MailSettings>
  /** Sorun bildirimlerinin adresi; boş metin bildirimi kapatır. */
  updateAlerts(to: string): Promise<MailSettings>
  /** Kayıtlı ayarlarla deneme e-postası gönderir. */
  testMail(to: string): Promise<void>
  /** OpenRouter kataloğu (yönetici); ücretsizler önce, ucuzdan pahalıya. */
  openrouterModels(): Promise<OpenrouterModel[]>
  /** Kaydedilmiş ayarları, verilen değişikliklerle birlikte (kaydetmeden) dener. */
  testConnection(u?: SettingsUpdate): Promise<ConnectionTest>
  bilgeStatus(): Promise<BilgeStatus>
  /** Hafıza haritası: önem sırasına göre. */
  memory(): Promise<MemoryFact[]>
  company(): Promise<string>
  saveCompany(text: string): Promise<void>
  setprojectLink(): Promise<SetprojectLink>
  setprojectDisconnect(): Promise<void>
  deleteMemory(id: string): Promise<void>
  clearMemory(): Promise<void>
  /** Hata durumunda sunucunun mesajını taşıyan Error fırlatır. */
  bilgeTranslate(text: string, target: BilgeTarget, signal?: AbortSignal): Promise<BilgeTranslation>
  bilgeFeedback(): Promise<BilgeFeedback[]>
  addBilgeFeedback(f: BilgeFeedbackInput): Promise<BilgeFeedback>
  /** Maskeli Markdown rapor adresi; all: iyi bulunanlar da. */
  bilgeExportUrl(all?: boolean): string
}

const Ok = z.object({ ok: z.literal(true) })

export function createClient(baseUrl: string, fetchImpl: typeof fetch = fetch): StudioClient {
  const base = baseUrl.replace(/\/$/, '')
  const chat = (chief: string) => `/api/messenger/chats/${encodeURIComponent(chief)}`
  const job = (id: string) => `/api/jobs/${encodeURIComponent(id)}`
  async function call<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
    const res = await fetchImpl(base + path, {
      ...init,
      headers: { 'content-type': 'application/json', ...init?.headers },
    })
    if (!res.ok) throw new Error(`${init?.method ?? 'GET'} ${path}: ${res.status}`)
    return schema.parse(await res.json())
  }
  /** call gibi, ama sunucunun kullanıcıya dönük hata metnini taşır. */
  async function say<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
    const res = await fetchImpl(base + path, { ...init, headers: { 'content-type': 'application/json' } })
    const data: unknown = await res.json().catch(() => null)
    const message = (data as { error?: unknown } | null)?.error
    if (!res.ok) throw new Error(typeof message === 'string' ? message : `Sunucu hatası (${res.status})`)
    return schema.parse(data)
  }
  const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) })
  return {
    skills: () => call('/api/skills', z.array(SkillSummary)),
    skill: (name) => call(`/api/skills/${encodeURIComponent(name)}`, SkillDetail),
    browse: async (url) => {
      const res = await fetchImpl(`${base}/api/browse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(BrowseRequest.parse({ url })) })
      const data: unknown = await res.json().catch(() => null)
      if (!res.ok) throw new Error((data as { error?: string } | null)?.error ?? `Sayfa açılamadı (${res.status})`)
      return BrowsePage.parse(data)
    },
    setPermission: (id, permission) => call(`/api/jobs/${encodeURIComponent(id)}/permission`, Job, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ permission }) }),
    projects: () => call('/api/projects', z.array(Project)),
    createProject: (p) => call('/api/projects', Project, post(CreateProject.parse(p))),
    updateProject: (id, p) => call(`/api/projects/${encodeURIComponent(id)}`, Project, { method: 'PATCH', body: JSON.stringify(UpdateProject.parse(p)) }),
    deleteProject: async (id) => { await call(`/api/projects/${encodeURIComponent(id)}`, Ok, { method: 'DELETE' }) },
    news: () => say('/api/news', NewsState),
    social: () => say('/api/social', SocialState),
    createSocialAccount: (a) => say('/api/social/accounts', SocialState, post(a)),
    updateSocialAccount: (id, u) => say(`/api/social/accounts/${encodeURIComponent(id)}`, SocialState, { method: 'PATCH', body: JSON.stringify(u) }),
    deleteSocialAccount: (id) => say(`/api/social/accounts/${encodeURIComponent(id)}`, SocialState, { method: 'DELETE' }),
    runSocialAccount: (id) => say(`/api/social/accounts/${encodeURIComponent(id)}/run`, z.object({ jobId: z.string() }), post({})),
    updateNews: (u) => say('/api/news', NewsState, { method: 'PATCH', body: JSON.stringify(u) }),
    runNews: (count) => say('/api/news/run', z.object({ jobId: z.string() }), post({ count })),
    blog: () => say('/api/blog', BlogState),
    updateBlog: (u) => say('/api/blog', BlogState, { method: 'PATCH', body: JSON.stringify(u) }),
    planBlog: () => say('/api/blog/plan', z.object({ jobId: z.string() }), post({})),
    addBlogTopic: (t) => say('/api/blog/topics', BlogState, post(t)),
    updateBlogTopic: (id, t) => say(`/api/blog/topics/${encodeURIComponent(id)}`, BlogState, { method: 'PUT', body: JSON.stringify(t) }),
    removeBlogTopic: (id) => say(`/api/blog/topics/${encodeURIComponent(id)}`, BlogState, { method: 'DELETE' }),
    writeBlogTopic: (id) => say(`/api/blog/topics/${encodeURIComponent(id)}/run`, z.object({ jobId: z.string() }), post({})),
    schedules: () => say('/api/schedules', z.array(Schedule)),
    createSchedule: (s) => say('/api/schedules', Schedule, post(s)),
    updateSchedule: (id, u) => say(`/api/schedules/${encodeURIComponent(id)}`, Schedule, { method: 'PATCH', body: JSON.stringify(u) }),
    deleteSchedule: async (id) => { await say(`/api/schedules/${encodeURIComponent(id)}`, Ok, { method: 'DELETE' }) },
    runSchedule: (id) => say(`/api/schedules/${encodeURIComponent(id)}/run`, z.object({ jobId: z.string() }), post({})),
    messenger: () => say('/api/messenger', MessengerOverview),
    messengerPage: (chief, before) => say(`${chat(chief)}${before ? `?before=${before}` : ''}`, MessengerPage),
    messengerSend: (chief, m) => say(chat(chief), MessengerMessage, post(m)),
    messengerRead: async (chief, seq) => { await say(`${chat(chief)}/read`, Ok, post({ seq })) },
    messengerRetry: async (chief) => { await say(`${chat(chief)}/retry`, Ok, post({})) },
    messengerDecide: async (chief, id, accept) => { await say(`${chat(chief)}/proposals/${encodeURIComponent(id)}`, Ok, post({ accept })) },
    messengerClear: async (chief) => { await say(chat(chief), Ok, { method: 'DELETE' }) },
    mailDraft: async (item) => { await say(`/api/inboxes/mails/${encodeURIComponent(item)}/draft`, Ok, post({})) },
    inboxes: () => say('/api/inboxes', InboxAccount.array()),
    saveInbox: (i) => say('/api/inboxes', InboxAccount.array(), { method: 'PUT', body: JSON.stringify(i) }),
    switchInbox: (id, on) => say(`/api/inboxes/${encodeURIComponent(id)}/power`, InboxAccount.array(), post({ on })),
    removeInbox: (id) => say(`/api/inboxes/${encodeURIComponent(id)}`, InboxAccount.array(), { method: 'DELETE' }),
    messengerMeet: (m) => say('/api/messenger/meetings', MessengerMeeting, post(m)),
    messengerMeeting: async (id, action) => { await say(`/api/messenger/meetings/${encodeURIComponent(id)}/${action}`, Ok, post({})) },
    messengerEventsUrl: () => `${base}/api/messenger/events`,
    messengerSettings: () => say('/api/messenger/settings', MessengerSettings),
    messengerSavePrefs: (p) => say('/api/messenger/settings', MessengerSettings, { method: 'PUT', body: JSON.stringify(p) }),
    messengerDropReminder: async (id) => { await say(`/api/messenger/reminders/${encodeURIComponent(id)}`, Ok, { method: 'DELETE' }) },
    pushSubscribe: async (s) => { await say('/api/messenger/push', Ok, post(s)) },
    pushUnsubscribe: async (endpoint) => { await say('/api/messenger/push', Ok, { method: 'DELETE', body: JSON.stringify({ endpoint }) }) },
    pushTest: async (endpoint) => { await say('/api/messenger/push/test', Ok, post({ endpoint })) },
    devices: () => say('/api/messenger/devices', AccountDevice.array()),
    closeDevice: async (id) => { await say(`/api/messenger/devices/${encodeURIComponent(id)}`, Ok, { method: 'DELETE' }) },
    createJob: (req) => call('/api/jobs', Job, post(CreateJobRequest.parse(req))),
    job: (id) => call(job(id), Job),
    jobs: (limit, project, search) => {
      const q = new URLSearchParams()
      if (limit) q.set('limit', String(limit))
      if (project) q.set('project', project)
      if (search) q.set('q', search)
      return call(`/api/jobs${q.size ? `?${q}` : ''}`, z.array(Job))
    },
    deleteJob: async (id) => { await call(job(id), Ok, { method: 'DELETE' }) },
    updateJob: (id, u) => call(job(id), Job, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(u) }),
    models: () => call('/api/models', ModelList),
    upload: async (file, name) => {
      const fd = new FormData()
      fd.append('file', file, name)
      // Çok parçalı gövde: content-type'ı tarayıcı (sınırla birlikte) koyar.
      const res = await fetchImpl(`${base}/api/uploads`, { method: 'POST', body: fd })
      const data: unknown = await res.json().catch(() => null)
      if (!res.ok) throw new Error((data as { error?: string } | null)?.error ?? `Dosya yüklenemedi (${res.status})`)
      return Upload.parse(data)
    },
    dropUpload: async (id) => { await call(`/api/uploads/${encodeURIComponent(id)}`, Ok, { method: 'DELETE' }) },
    send: (id, req) => call(`${job(id)}/messages`, SendMessageResult, post(SendMessageRequest.parse(req))),
    stop: async (id) => { await call(`${job(id)}/stop`, Ok, post({})) },
    files: (id) => call(`${job(id)}/files`, z.array(FileEntry)),
    fileUrl: (id, path, version) =>
      `${base}${job(id)}/files/${path.split('/').map(encodeURIComponent).join('/')}${version ? `?v=${version}` : ''}`,
    decide: async (approvalId, decision) => {
      await call(`/api/approvals/${encodeURIComponent(approvalId)}`, Ok, post(ApprovalDecision.parse(decision)))
    },
    eventsUrl: (id) => `${base}${job(id)}/events`,
    settings: () => call('/api/settings', Settings),
    mail: () => say('/api/settings/mail', MailSettings),
    updateMail: (u) => say('/api/settings/mail', MailSettings, { method: 'PUT', body: JSON.stringify(u) }),
    updateAlerts: (to) => say('/api/settings/mail/alerts', MailSettings, { method: 'PUT', body: JSON.stringify({ to }) }),
    testMail: async (to) => { await say('/api/settings/mail/test', z.object({ ok: z.boolean() }), post({ to })) },
    updateSettings: (u) => call('/api/settings', Settings, { method: 'PUT', body: JSON.stringify(SettingsUpdate.parse(u)) }),
    openrouterModels: async () => (await call('/api/settings/openrouter/models', z.object({ models: z.array(OpenrouterModel) }))).models,
    testConnection: (u) => call('/api/settings/test', ConnectionTest, post(SettingsUpdate.parse(u ?? {}))),
    bilgeStatus: () => call('/api/bilge', BilgeStatus),
    company: async () => (await call('/api/company', CompanyInfo)).text,
    saveCompany: async (text) => { await call('/api/company', CompanyInfo, { method: 'PUT', body: JSON.stringify({ text }) }) },
    setprojectLink: () => call('/api/setproject', SetprojectLink),
    setprojectDisconnect: async () => { await call('/api/setproject', Ok, { method: 'DELETE' }) },
    memory: () => call('/api/memory', z.array(MemoryFact)),
    deleteMemory: async (id) => { await call(`/api/memory/${encodeURIComponent(id)}`, Ok, { method: 'DELETE' }) },
    clearMemory: async () => { await call('/api/memory', Ok, { method: 'DELETE' }) },
    bilgeTranslate: async (text, target, signal) => {
      const res = await fetchImpl(`${base}/api/bilge/translate`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(BilgeTranslateRequest.parse({ text, target })), ...(signal ? { signal } : {}),
      })
      const data: unknown = await res.json().catch(() => null)
      if (!res.ok) throw new Error((data as { error?: string } | null)?.error ?? `Çeviri başarısız (${res.status})`)
      return BilgeTranslation.parse(data)
    },
    bilgeFeedback: () => call('/api/bilge/feedback', z.array(BilgeFeedback)),
    addBilgeFeedback: (f) => call('/api/bilge/feedback', BilgeFeedback, post(BilgeFeedbackInput.parse(f))),
    bilgeExportUrl: (all) => `${base}/api/bilge/feedback/export${all ? '?all=1' : ''}`,
  }
}
