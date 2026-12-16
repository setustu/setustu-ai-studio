// Otomatik güncelleme: electron-updater'ı saran, test edilebilir durum makinesi.
// Açılıştan kısa süre sonra ve düzenli aralıklarla denetler, yeni sürümü arka planda indirir;
// kullanıcı "Yeniden başlat" deyince kurar (ya da uygulama kapanırken kendiliğinden kurulur).
export type UpdateStatus = 'disabled' | 'idle' | 'checking' | 'downloading' | 'ready' | 'latest' | 'error'

export interface UpdateState {
  status: UpdateStatus
  /** Çalışan sürüm. */
  version: string
  /** İndirilen ya da inen yeni sürüm. */
  next: string | null
  percent: number | null
  message: string
  checkedAt: string | null
}

/** electron-updater autoUpdater'ın kullandığımız yüzü. */
export interface Updater {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  on(event: string, fn: (...a: any[]) => void): unknown
  checkForUpdates(): Promise<unknown>
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void
}

export interface UpdateDeps {
  updater: Updater
  version: string
  /** Neden kapalı olduğu; null ise açık. */
  disabledReason: string | null
  onChange: (s: UpdateState) => void
  now?: () => Date
  setInterval?: (fn: () => void, ms: number) => unknown
  setTimeout?: (fn: () => void, ms: number) => unknown
}

const short = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e)
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|net::ERR/i.test(m)) return 'Güncelleme sunucusuna ulaşılamadı.'
  if (/404/.test(m)) return 'Güncelleme sunucusunda sürüm bilgisi yok.'
  if (/code signature|not signed|Code signing/i.test(m)) return 'Bu sürüm imzasız olduğu için kendini güncelleyemiyor; yeni sürümü indirme sayfasından kur.'
  return m.split('\n')[0]!.slice(0, 200)
}

export class UpdateController {
  private s: UpdateState
  private readonly d: UpdateDeps
  constructor(d: UpdateDeps) {
    this.d = d
    this.s = { status: d.disabledReason ? 'disabled' : 'idle', version: d.version, next: null, percent: null, message: d.disabledReason ?? '', checkedAt: null }
    if (d.disabledReason) return
    const u = d.updater
    u.autoDownload = true
    u.autoInstallOnAppQuit = true
    u.on('checking-for-update', () => this.set({ status: 'checking', message: 'Denetleniyor…' }))
    u.on('update-not-available', () => this.set({ status: 'latest', message: 'Güncel', checkedAt: this.now() }))
    u.on('update-available', (info: { version?: string }) => this.set({ status: 'downloading', next: info?.version ?? null, percent: 0, message: `${info?.version ?? 'Yeni sürüm'} indiriliyor…`, checkedAt: this.now() }))
    u.on('download-progress', (p: { percent?: number }) => {
      // İndirme sürerken gelen ilerleme; hazır olduktan sonra gelirse yok sayılır.
      if (this.s.status === 'downloading') this.set({ percent: Math.round(p?.percent ?? 0) })
    })
    u.on('update-downloaded', (info: { version?: string }) => this.set({ status: 'ready', next: info?.version ?? this.s.next, percent: 100, message: 'Yeniden başlatınca kurulacak.' }))
    u.on('error', (e: unknown) => {
      // Hazır bir güncelleme varken gelen hata onu bozmaz.
      if (this.s.status !== 'ready') this.set({ status: 'error', message: short(e), percent: null, checkedAt: this.now() })
    })
  }

  state(): UpdateState { return { ...this.s } }

  /** İlk denetim gecikmeli, sonra düzenli. */
  start(firstMs = 15_000, everyMs = 4 * 3600_000): void {
    if (this.s.status === 'disabled') return
    ;(this.d.setTimeout ?? setTimeout)(() => void this.check(), firstMs)
    ;(this.d.setInterval ?? setInterval)(() => void this.check(), everyMs)
  }

  async check(): Promise<UpdateState> {
    if (this.s.status === 'disabled' || this.s.status === 'checking' || this.s.status === 'downloading' || this.s.status === 'ready') return this.state()
    // Bekleme sırasında durum değişmiş olabilir (ör. indirme bitti).
    try { await this.d.updater.checkForUpdates() } catch (e) { if ((this.s.status as UpdateStatus) !== 'ready') this.set({ status: 'error', message: short(e), checkedAt: this.now() }) }
    return this.state()
  }

  install(): boolean {
    if (this.s.status !== 'ready') return false
    this.d.updater.quitAndInstall(false, true)
    return true
  }

  private now() { return (this.d.now?.() ?? new Date()).toISOString() }
  private set(p: Partial<UpdateState>) {
    this.s = { ...this.s, ...p }
    this.d.onChange(this.state())
  }
}
