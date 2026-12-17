'use client'
// Masaüstü uygulamasının sürümü ve otomatik güncelleme durumu. Web'de hiçbir şey göstermez.
import { useEffect, useState } from 'react'
import { Download, Loader2, RefreshCw, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { desktopBridge, type UpdateState } from '@/lib/desktop'
import { stamp } from './time-stamp'

/** Mac paketi Apple Developer ID ile imzalı değil; macOS kendi kendine güncellemeyi reddeder.
 *  Orada "yeniden başlat" hiçbir şey yapmaz, bu yüzden yeni sürüm indirme sayfasından elle kurulur. */
export const manualMacUpdate = () => desktopBridge()?.platform === 'darwin'
/** İndirme sayfasını sistem tarayıcısında açar (uygulama penceresi indirmeyi engeller). */
export const openDownloadPage = () => { window.open(`${window.location.origin}/indir`, '_blank', 'noopener') }
const MAC_STEPS = 'İndirdiğin dosyayı aç, Setüstü AI Studio\'yu Uygulamalar klasörüne sürükleyip eskisinin yerine koy, sonra uygulamayı yeniden aç.'

export function useAppUpdate(): UpdateState | null {
  const [st, setSt] = useState<UpdateState | null>(null)
  useEffect(() => {
    const u = desktopBridge()?.update
    if (!u) return
    void u.state().then((s) => { if (s) setSt(s) })
    return u.onState(setSt)
  }, [])
  return st
}

/** Ayarlar > Uygulama bölümü. */
export function AppUpdatePanel() {
  const st = useAppUpdate()
  const [busy, setBusy] = useState(false)
  const u = desktopBridge()?.update
  if (!u || !st) return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">Studio'yu Windows ve Mac'te ayrı bir uygulama olarak da kullanabilirsin. Masaüstü uygulaması yeni sürümleri kendisi kurar.</p>
      <div><Button asChild variant="outline" size="sm"><a href="/indir"><Download aria-hidden />Masaüstü uygulamasını indir</a></Button></div>
    </div>
  )
  const checked = st.checkedAt ? stamp(st.checkedAt) : null
  async function check() { setBusy(true); await u!.check(); setBusy(false) }
  return (
    <div className="grid gap-3">
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[10rem_1fr]">
        <dt className="text-muted-foreground">Sürüm</dt>
        <dd className="tabular-nums">{st.version}</dd>
        <dt className="text-muted-foreground">Güncelleme</dt>
        <dd role="status" aria-live="polite" className="flex flex-wrap items-center gap-1.5">
          {(st.status === 'checking' || st.status === 'downloading') && <Loader2 className="size-4 animate-spin" aria-hidden />}
          <span>
            {st.status === 'downloading' && st.percent != null ? `${st.next ?? 'Yeni sürüm'} indiriliyor (%${st.percent})` : st.status === 'ready' ? `${st.next} hazır. ${st.message}` : st.message || 'Henüz denetlenmedi'}
          </span>
          {checked && st.status !== 'disabled' && <span className="text-muted-foreground" title={checked.full}>· {checked.short}</span>}
        </dd>
      </dl>
      <div className="flex flex-wrap gap-2">
        {st.status === 'ready' && manualMacUpdate() ? (
          <Button size="sm" onClick={openDownloadPage}><Download aria-hidden />Yeni sürümü indir</Button>
        ) : st.status === 'ready' ? (
          <Button size="sm" onClick={() => void u.install()}><RotateCw aria-hidden />Yeniden başlat ve güncelle</Button>
        ) : (
          <Button variant="outline" size="sm" onClick={() => void check()} disabled={busy || st.status === 'disabled' || st.status === 'checking' || st.status === 'downloading'}>
            <RefreshCw aria-hidden />Güncellemeleri denetle
          </Button>
        )}
      </div>
      {manualMacUpdate() && <p className="text-xs text-muted-foreground">Mac sürümü imzasız olduğu için kendini kuramıyor. Yeni sürüm çıkınca burada haber verilir. {MAC_STEPS}</p>}
    </div>
  )
}

/** Kenar çubuğu altında, yeni sürüm indiğinde görünen kısa bildirim. */
export function UpdateReadyNotice() {
  const st = useAppUpdate()
  if (st?.status !== 'ready') return null
  return (
    <div role="status" className="mx-2 mb-2 grid gap-2 rounded-lg border bg-card p-3 text-xs group-data-[collapsible=icon]:hidden">
      <p className="flex items-center gap-1.5 font-medium"><Download className="size-3.5" aria-hidden />Yeni sürüm hazır ({st.next})</p>
      {manualMacUpdate() ? (
        <>
          <p className="text-muted-foreground">{MAC_STEPS}</p>
          <Button size="sm" className="h-7" onClick={openDownloadPage}>İndirme sayfasını aç</Button>
        </>
      ) : (
        <Button size="sm" className="h-7" onClick={() => void desktopBridge()?.update?.install()}>Yeniden başlat</Button>
      )}
    </div>
  )
}
