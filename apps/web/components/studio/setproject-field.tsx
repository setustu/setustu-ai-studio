'use client'
// SETPROJECT bağlantısı: ekip liderleri müşteri, proje, iş ve finans verisini kişinin oradaki yetkisiyle okur.
import { useEffect, useRef, useState } from 'react'
import { Link2, Loader2, Unlink } from 'lucide-react'
import type { SetprojectLink } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { API, api } from '@/lib/api'

const DAY = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long' })

/** studioUrl: Mesajlar'da verilir. İzin ekranı yalnız Studio adresine döndüğü için bağlama orada yapılır. */
export function SetprojectField({ studioUrl }: { studioUrl?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [link, setLink] = useState<SetprojectLink | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null)
  useEffect(() => {
    api.setprojectLink().then(setLink).catch(() => setNote({ text: 'Bağlantı durumu okunamadı. Sayfayı yenile.', bad: true }))
    const result = new URLSearchParams(window.location.search).get('baglanti')
    if (result) {
      setNote(result === 'tamam' ? { text: 'Bağlandı. Ekip liderleri bir sonraki mesajdan itibaren okuyabilir.', bad: false } : { text: 'Bağlanamadı. Yeniden dene.', bad: true })
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.hash)
    }
  }, [])
  const shown = !!link && link.state !== 'unavailable'
  // Bölüm veriler gelince çizilir; tarayıcının kendi kaydırması o ana yetişmez.
  useEffect(() => { if (shown && window.location.hash === '#setproject') box.current?.scrollIntoView({ block: 'center' }) }, [shown])

  async function disconnect() {
    setBusy(true); setNote(null)
    try { await api.setprojectDisconnect(); setLink(await api.setprojectLink()); setNote({ text: 'Bağlantı kaldırıldı.', bad: false }) } catch (e) { setNote({ text: (e as Error).message || 'Kaldırılamadı.', bad: true }) }
    setBusy(false)
  }

  if (link?.state === 'unavailable') return null
  if (!link) return note && <p role="alert" className="text-sm text-destructive">{note.text}</p>
  const on = link.state === 'on'
  return (
    <div ref={box} id="setproject" className="grid gap-3 rounded-xl border p-4">
      <div className="grid gap-1">
        <h3 className="font-medium">{link.host} bağlantısı</h3>
        <p className="text-sm text-muted-foreground">
          {on ? `${link.email} hesabıyla bağlı, ${DAY.format(new Date(link.until!))} tarihine kadar geçerli.`
            : link.state === 'expired' ? 'Bağlantının süresi doldu ya da izin kaldırıldı. Yeniden bağla.'
              : 'Bağlarsan ekip liderleri "kaç müşterimiz var" gibi soruları oradaki güncel kayıttan yanıtlar.'}
        </p>
        <p className="text-sm text-muted-foreground">Yalnız senin orada görebildiğini okurlar, hiçbir şeyi değiştiremezler. Okunan bilgi yapay zekâ sağlayıcısına gider.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {on ? <Button variant="outline" className="h-11" disabled={busy} onClick={() => void disconnect()}>{busy ? <Loader2 className="motion-safe:animate-spin" /> : <Unlink />}Bağlantıyı kaldır</Button>
          : <Button asChild className="h-11"><a href={studioUrl === undefined ? `${API}/api/auth/setproject/start?baglan=1` : `${studioUrl}/ayarlar#setproject`}><Link2 />{studioUrl === undefined ? 'Bağla' : 'Studio\'da bağla'}</a></Button>}
        <p role="status" className={note?.bad ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>{note?.text}</p>
      </div>
    </div>
  )
}
