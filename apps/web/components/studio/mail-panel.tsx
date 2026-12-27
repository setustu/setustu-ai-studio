'use client'
// Ayarlar > E-posta: Studio'nun SMTP hesabı. Şifre yalnız yazılır, geri gösterilmez.
import { useEffect, useState, type ReactNode } from 'react'
import { Loader2, Send } from 'lucide-react'
import type { MailSettings } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'

export type Msg = { ok: boolean; text: string } | null
export const Status = ({ msg }: { msg: Msg }) => msg && <span role="status" className={cn('text-xs', msg.ok ? 'text-success' : 'text-destructive')}>{msg.text}</span>
export const Field = ({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) => (
  <div className="grid content-start gap-1.5"><label htmlFor={id} className="text-sm font-medium">{label}</label>{children}{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
)

export function MailPanel() {
  const [saved, setSaved] = useState<MailSettings | null>(null)
  const [f, setF] = useState({ host: '', port: '465', user: '', fromName: '', fromAddress: '' })
  const [pass, setPass] = useState('')
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState<'save' | 'test' | 'alerts' | null>(null)
  const [msg, setMsg] = useState<Msg>(null)
  const [testMsg, setTestMsg] = useState<Msg>(null)
  const [alertTo, setAlertTo] = useState('')
  const [alertMsg, setAlertMsg] = useState<Msg>(null)

  const take = (s: MailSettings) => { setSaved(s); setF({ host: s.host, port: String(s.port), user: s.user, fromName: s.fromName, fromAddress: s.fromAddress }); setPass('') }
  useEffect(() => { api.mail().then((s) => { take(s); setAlertTo(s.alertTo) }, (e: Error) => setMsg({ ok: false, text: e.message })) }, [])
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))
  const dirty = !!saved && (!!pass || f.host !== saved.host || f.port !== String(saved.port) || f.user !== saved.user || f.fromName !== saved.fromName || f.fromAddress !== saved.fromAddress)

  async function save() {
    setBusy('save'); setMsg(null); setTestMsg(null)
    try {
      take(await api.updateMail({ ...f, port: Number(f.port), ...(pass ? { pass } : {}) }))
      setMsg({ ok: true, text: 'Kaydedildi.' })
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }) } finally { setBusy(null) }
  }
  async function saveAlerts() {
    setBusy('alerts'); setAlertMsg(null)
    try {
      const s = await api.updateAlerts(alertTo.trim())
      setSaved(s); setAlertTo(s.alertTo)
      setAlertMsg({ ok: true, text: s.alertTo ? 'Kaydedildi. Sorunlar bu adrese bildirilecek.' : 'Bildirimler kapatıldı.' })
    } catch (e) { setAlertMsg({ ok: false, text: (e as Error).message }) } finally { setBusy(null) }
  }
  async function test() {
    setBusy('test'); setTestMsg(null)
    try { await api.testMail(to.trim()); setTestMsg({ ok: true, text: 'Gönderildi. Gelen kutusunu ve istenmeyen klasörünü denetleyin.' }) }
    catch (e) { setTestMsg({ ok: false, text: (e as Error).message }) } finally { setBusy(null) }
  }

  return (
    <div className="grid gap-6">
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
          <Field id="m-host" label="SMTP sunucusu"><Input id="m-host" required value={f.host} onChange={set('host')} placeholder="smtp.ornek.com" spellCheck={false} autoCapitalize="none" /></Field>
          <Field id="m-port" label="Bağlantı noktası" hint="465 ya da 587"><Input id="m-port" required type="number" min={1} max={65535} value={f.port} onChange={set('port')} className="tabular-nums" /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="m-user" label="Kullanıcı adı"><Input id="m-user" value={f.user} onChange={set('user')} autoComplete="off" spellCheck={false} autoCapitalize="none" /></Field>
          <Field id="m-pass" label="Şifre" hint="Sunucuda saklanır, tarayıcıya geri gönderilmez."><Input id="m-pass" type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="new-password" placeholder={saved?.hasPass ? 'Kayıtlı, değiştirmek için yazın' : ''} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="m-name" label="Gönderen adı"><Input id="m-name" required maxLength={100} value={f.fromName} onChange={set('fromName')} /></Field>
          <Field id="m-from" label="Gönderen adresi"><Input id="m-from" required type="email" value={f.fromAddress} onChange={set('fromAddress')} /></Field>
        </div>
        <div className="flex flex-wrap items-center gap-3"><Button type="submit" disabled={!dirty || busy !== null}>{busy === 'save' && <Loader2 className="animate-spin" />}Kaydet</Button><Status msg={msg} /></div>
      </form>
      <form className="grid gap-3 border-t pt-4" onSubmit={(e) => { e.preventDefault(); void test() }}>
        <Field id="m-to" label="Deneme e-postası" hint={dirty ? 'Önce değişiklikleri kaydedin.' : undefined}>
          <div className="flex gap-2"><Input id="m-to" required type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="ad@ornek.com" className="sm:max-w-sm" />
            <Button type="submit" variant="outline" disabled={!saved?.host || dirty || busy !== null}>{busy === 'test' ? <Loader2 className="animate-spin" /> : <Send />}Gönder</Button></div>
        </Field>
        <Status msg={testMsg} />
      </form>
      <form className="grid gap-3 border-t pt-4" onSubmit={(e) => { e.preventDefault(); void saveAlerts() }}>
        <Field id="m-alert" label="Sorun bildirimleri" hint="Haber ya da blog akışı durunca, 36 saat haber çıkmayınca, zamanlanmış görev başarısız olunca ya da onayınızı bekleyince, yedekte sorun çıkınca ve Claude ya da ChatGPT bağlantısı kopunca bu adrese e-posta gider. Boş bırakırsanız bildirim gönderilmez.">
          <div className="flex gap-2"><Input id="m-alert" type="email" value={alertTo} onChange={(e) => setAlertTo(e.target.value)} placeholder="ad@ornek.com" className="sm:max-w-sm" />
            <Button type="submit" variant="outline" disabled={!saved || (!saved.host && !!alertTo.trim()) || alertTo.trim() === saved.alertTo || busy !== null}>{busy === 'alerts' && <Loader2 className="animate-spin" />}Kaydet</Button></div>
        </Field>
        {saved && !saved.host && <p className="text-xs text-muted-foreground">Önce yukarıdaki e-posta hesabını kaydedin.</p>}
        <Status msg={alertMsg ?? (saved?.alertError ? { ok: false, text: `Son bildirim gönderilemedi: ${saved.alertError}` } : null)} />
      </form>
    </div>
  )
}
