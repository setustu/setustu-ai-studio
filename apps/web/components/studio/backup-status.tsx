'use client'
// Gecelik yedeğin durumu: sorun varsa yöneticiye kenar çubuğunda uyarı, Ayarlar'da ayrıntı.
// Amaç kimsenin log okumasına gerek kalmaması: yedek alınamazsa ya da gece hiç çalışmazsa uygulama söyler.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { CircleAlert, CircleCheck, Download, FolderOpen, FolderInput, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { backupApi, me, type BackupStatus } from '@/lib/api'
import { desktopBridge, type LocalBackupBridge, type LocalBackupState } from '@/lib/desktop'

const REFRESH_MS = 30 * 60 * 1000

/** Yönetici değilse ya da yedek düzeni yoksa null; hata durumunda da sessiz kalır. */
function useBackupStatus(): BackupStatus | null {
  const [status, setStatus] = useState<BackupStatus | null>(null)
  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setInterval> | undefined
    void me().then((m) => {
      if (!alive || !m || (m.auth && m.admin !== true)) return
      const load = () => backupApi.status().then((s) => { if (alive) setStatus(s) }, () => {})
      void load()
      timer = setInterval(load, REFRESH_MS)
    })
    return () => { alive = false; if (timer) clearInterval(timer) }
  }, [])
  return status
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }) : 'yok')

/** Masaüstünde bilgisayara kaydın durumu; web'de ya da yönetici değilse null. */
function useLocalBackup(): LocalBackupState | null {
  const [st, setSt] = useState<LocalBackupState | null>(null)
  useEffect(() => {
    const b = desktopBridge()?.backup
    if (!b) return
    void b.state().then(setSt)
    return b.onState(setSt)
  }, [])
  return st
}

/** Bilgisayardaki kayıt sorunluysa okunur metin; değilse null. */
function localProblem(st: LocalBackupState | null): string | null {
  if (!st || st.status === 'not-admin' || st.status === 'none' || st.status === 'idle' || st.status === 'checking') return null
  if (st.status === 'error') return `Bu bilgisayara yedek kaydedilemedi: ${st.message}`
  if (!st.lastSaved || Date.now() - Date.parse(st.lastSaved.at) > LOCAL_STALE_MS) return 'Bu bilgisayara 2 günden uzun süredir yedek kaydedilmedi.'
  return null
}

export function BackupNotice() {
  const s = useBackupStatus()
  const local = localProblem(useLocalBackup())
  const first = s?.state === 'problem' ? s.problems[0] : local
  if (!first) return null
  return (
    <div role="alert" className="mx-2 mb-2 grid gap-1.5 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs group-data-[collapsible=icon]:hidden">
      <p className="flex items-center gap-1.5 font-medium text-destructive"><CircleAlert className="size-3.5 shrink-0" aria-hidden />Yedekte sorun var</p>
      <p className="text-muted-foreground">{first}</p>
      <Link href="/ayarlar#yedekler" className="font-medium underline underline-offset-2">Ayrıntılar</Link>
    </div>
  )
}

export function BackupPanel() {
  const s = useBackupStatus()
  if (!s) return <p className="text-sm text-muted-foreground">Yedek durumu yükleniyor…</p>
  if (s.state === 'off') return <p className="text-sm text-muted-foreground">Bu sunucuda gecelik yedek düzeni yok (yerel geliştirme).</p>
  return (
    <div className="grid gap-3 text-sm">
      {s.state === 'ok'
        ? <p className="flex items-center gap-1.5 font-medium"><CircleCheck className="size-4 text-emerald-600" aria-hidden />Yedekler düzenli alınıyor</p>
        : (
          <ul role="alert" className="grid gap-1 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-destructive">
            {s.problems.map((p) => <li key={p} className="flex gap-1.5"><CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{p}</li>)}
          </ul>
        )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
        <dt className="text-muted-foreground">Son başarılı yedek</dt><dd>{when(s.lastSuccess)}</dd>
        <dt className="text-muted-foreground">Geri yükleme denemesi</dt><dd>{s.drill ? `Geçti (${s.drill})` : 'Geçmedi'}</dd>
        <dt className="text-muted-foreground">Sunucudaki yedekler</dt><dd>{s.localCount}</dd>
        <dt className="text-muted-foreground">Drive kopyası</dt>
        <dd>{s.remote.enabled ? `${when(s.remote.lastSuccess)} · ${s.remote.count} kopya` : 'Kapalı'}</dd>
      </dl>
      <p className="text-xs text-muted-foreground">Yedek her gece alınır, hemen ardından geri yüklenebilirliği denenir ve şifreli kopyası Drive'a gider. Bir şey ters giderse bu sayfada ve kenar çubuğunda uyarı çıkar.</p>
      {s.download && (
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <a href={backupApi.downloadUrl} download={s.download.name}><Download aria-hidden />Son yedeği indir</a>
          </Button>
          <span className="text-xs text-muted-foreground">{when(s.download.createdAt)} · {kb(s.download.bytes)} · şifreli</span>
        </div>
      )}
      <LocalBackupSection />
    </div>
  )
}

const kb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
/** Bilgisayardaki son kayıt bu kadar eskiyse uyarı (uygulama birkaç gün açılmamış olabilir). */
const LOCAL_STALE_MS = 48 * 60 * 60 * 1000

/** Masaüstünde: şifreli yedeğin bu bilgisayara otomatik kaydı. Web'de yalnız bilgi notu. */
function LocalBackupSection() {
  const [bridge, setBridge] = useState<LocalBackupBridge | null>(null)
  const live = useLocalBackup()
  const [st, setSt] = useState<LocalBackupState | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { setBridge(desktopBridge()?.backup ?? null) }, [])
  useEffect(() => { if (live) setSt(live) }, [live])
  if (!bridge) {
    return <p className="text-xs text-muted-foreground">Masaüstü uygulaması bu yedeği her gün seçtiğin bir klasöre kendiliğinden kaydeder.</p>
  }
  if (!st) return null
  const act = async (fn: () => Promise<LocalBackupState | null>) => {
    setBusy(true)
    try { const r = await fn(); if (r) setSt(r) } finally { setBusy(false) }
  }
  const problem = localProblem(st)
  return (
    <div className="grid gap-3 border-t pt-3">
      <p className="font-medium">Bu bilgisayardaki yedekler</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
        <dt className="text-muted-foreground">Klasör</dt><dd className="break-all">{st.dir}</dd>
        <dt className="text-muted-foreground">Son kayıt</dt><dd>{st.lastSaved ? when(st.lastSaved.at) : 'Henüz yok'}</dd>
        <dt className="text-muted-foreground">Klasördeki yedekler</dt><dd>{st.count} (en fazla 30 tutulur)</dd>
      </dl>
      {problem
        ? <p role="alert" className="flex gap-1.5 text-destructive"><CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{problem}</p>
        : <p className="text-xs text-muted-foreground" aria-live="polite">{st.message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void act(() => bridge.choose())}><FolderInput aria-hidden />Klasör seç</Button>
        <Button variant="outline" size="sm" onClick={() => void bridge.reveal()}><FolderOpen aria-hidden />Klasörü aç</Button>
        <Button variant="outline" size="sm" disabled={busy || st.status === 'checking'} onClick={() => void act(() => bridge.run())}>
          {busy || st.status === 'checking' ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />}Şimdi kaydet
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Uygulama açıkken altı saatte bir yeni yedek var mı bakılır, varsa bu klasöre kaydedilir. Dosyalar şifrelidir; yalnız yedek anahtarıyla açılır.</p>
    </div>
  )
}
