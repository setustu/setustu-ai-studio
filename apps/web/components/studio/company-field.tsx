'use client'
// Şirket bilgileri: kullanıcının yazdığı metin, bütün ekip liderlerine her sohbette ve işte verilir.
import { useEffect, useId, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { COMPANY_MAX } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'

const EXAMPLE = 'Örneğin:\nNe yapıyoruz: …\nHizmetler ve fiyatlar: …\nÖdeme yapan müşteri sayısı: …\nEkip: …\nHedef müşteri: …'

export function CompanyField() {
  const id = useId()
  const [saved, setSaved] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null)
  useEffect(() => { api.company().then((t) => { setSaved(t); setText(t) }).catch(() => setNote({ text: 'Şirket bilgileri yüklenemedi. Sayfayı yenile.', bad: true })) }, [])
  async function save() {
    setBusy(true); setNote(null)
    try { await api.saveCompany(text); setSaved(text.trim()); setNote({ text: 'Kaydedildi. Ekip liderleri bir sonraki mesajdan itibaren biliyor.', bad: false }) } catch (e) { setNote({ text: (e as Error).message || 'Kaydedilemedi.', bad: true }) }
    setBusy(false)
  }
  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="text-sm text-muted-foreground">Bütün ekip liderlerinin baştan bilmesini istediklerin. Şifre ve müşterilerin kişisel bilgilerini yazma.</label>
      <textarea id={id} rows={7} value={text} maxLength={COMPANY_MAX} disabled={saved === null} placeholder={EXAMPLE} onChange={(e) => { setText(e.target.value); setNote(null) }}
        className="min-h-40 w-full resize-y rounded-xl border bg-transparent px-3.5 py-2.5 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50" />
      <div className="flex flex-wrap items-center gap-3">
        <Button className="h-11" disabled={busy || saved === null || text.trim() === saved} onClick={() => void save()}>{busy && <Loader2 className="motion-safe:animate-spin" />}Kaydet</Button>
        <p role="status" className={note?.bad ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>{note?.text}</p>
      </div>
    </div>
  )
}
