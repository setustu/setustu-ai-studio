'use client'
// Gecelik yedeğin durumu: sorun varsa yöneticiye kenar çubuğunda uyarı, Ayarlar'da ayrıntı.
// Amaç kimsenin log okumasına gerek kalmaması: yedek alınamazsa ya da gece hiç çalışmazsa uygulama söyler.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { CircleAlert, CircleCheck } from 'lucide-react'
import { backupApi, me, type BackupStatus } from '@/lib/api'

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

export function BackupNotice() {
  const s = useBackupStatus()
  if (s?.state !== 'problem') return null
  return (
    <div role="alert" className="mx-2 mb-2 grid gap-1.5 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs group-data-[collapsible=icon]:hidden">
      <p className="flex items-center gap-1.5 font-medium text-destructive"><CircleAlert className="size-3.5 shrink-0" aria-hidden />Yedekte sorun var</p>
      <p className="text-muted-foreground">{s.problems[0]}</p>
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
    </div>
  )
}
