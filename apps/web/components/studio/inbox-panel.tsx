'use client'
// Ayarlar > Posta kutuları: Set'in okuduğu kutular. Şifre yalnız yazılır, geri gösterilmez.
import { useEffect, useState } from 'react'
import { Loader2, Pencil, Plus, Power, Trash2 } from 'lucide-react'
import type { InboxAccount } from '@setustu/shared'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Field, Status, type Msg } from './mail-panel'

type Form = Omit<InboxAccount, 'id' | 'on' | 'checkedAt' | 'error' | 'imapPort' | 'smtpPort'> & { imapPort: string; smtpPort: string }
const NEW: Form = { address: '', mode: 'watch', imapHost: 'imap.hostinger.com', imapPort: '993', smtpHost: 'smtp.hostinger.com', smtpPort: '465', user: '' }
const MODES = [
  { mode: 'reply', title: 'Set yanıtlar', text: 'Yanıtı hazırlar, size sorar. Siz Gönder deyince gider.' },
  { mode: 'watch', title: 'Set yalnız izler', text: 'Önemli maili haber verir. Göndermez, silmez, okundu işaretlemez.' },
] as const
const when = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short', timeStyle: 'short' })

export function InboxPanel() {
  const [list, setList] = useState<InboxAccount[] | null>(null)
  const [f, setF] = useState<Form | null>(null)
  const [editing, setEditing] = useState(false)
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [sure, setSure] = useState<string | null>(null)
  const [msg, setMsg] = useState<Msg>(null)

  useEffect(() => { api.inboxes().then(setList, (e: Error) => setMsg({ ok: false, text: e.message })) }, [])
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF((x) => x && { ...x, [k]: e.target.value })
  const close = () => { setF(null); setPass(''); setEditing(false) }

  async function run(id: string, act: () => Promise<InboxAccount[]>, ok: string) {
    setBusy(id); setMsg(null)
    try { setList(await act()); setMsg({ ok: true, text: ok }); setSure(null); return true } catch (e) { setMsg({ ok: false, text: (e as Error).message }); return false } finally { setBusy(null) }
  }
  async function save() {
    if (!f) return
    const input = { ...f, address: f.address.trim(), user: f.user.trim() || f.address.trim(), imapPort: Number(f.imapPort), smtpPort: Number(f.smtpPort), ...(pass ? { pass } : {}) }
    if (await run('save', () => api.saveInbox(input), 'Bağlantı denendi ve kaydedildi. Set bundan sonra gelen mailleri okuyacak.')) close()
  }

  return (
    <div className="grid gap-4">
      {list?.length === 0 && !f && <p className="text-sm text-muted-foreground">Bağlı kutu yok.</p>}
      {!!list?.length && (
        <ul className="divide-y rounded-lg border">
          {list.map((a) => (
            <li key={a.id} className="grid gap-3 p-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium [overflow-wrap:anywhere]">{a.address}<Badge variant="secondary">{a.on ? (a.mode === 'reply' ? 'Yanıtlar' : 'İzler') : 'Kapalı'}</Badge></p>
                  <p className={cn('text-xs', a.on && a.error ? 'text-destructive' : 'text-muted-foreground')}>{!a.on ? 'Set bu kutuyu okumuyor' : a.error ?? (a.checkedAt ? `Son bakış: ${when.format(new Date(a.checkedAt))}` : 'Birazdan ilk kez bakılacak')}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void run(a.id, () => api.switchInbox(a.id, !a.on), a.on ? 'Kutu kapatıldı.' : 'Kutu açıldı. Kapalıyken gelen mailler okunmaz.')}>{busy === a.id ? <Loader2 className="animate-spin" /> : <Power />}{a.on ? 'Kapat' : 'Aç'}</Button>
                  <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => { setMsg(null); setEditing(true); setPass(''); setF({ address: a.address, mode: a.mode, imapHost: a.imapHost, imapPort: String(a.imapPort), smtpHost: a.smtpHost, smtpPort: String(a.smtpPort), user: a.user }) }}><Pencil />Düzenle</Button>
                  <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => setSure(a.id)}><Trash2 />Kaldır</Button>
                </div>
              </div>
              {sure === a.id && (
                <div className="grid gap-3 rounded-lg border border-destructive/40 p-3 text-sm">
                  <p>{a.address} bağlantısı, şifresi ve mail özetleri Studio’dan silinsin mi? Kutudaki maillere dokunulmaz.</p>
                  <div className="flex gap-2">
                    <Button variant="destructive" size="sm" disabled={busy !== null} onClick={() => void run(a.id, () => api.removeInbox(a.id), 'Kutu kaldırıldı.')}>Kaldır</Button>
                    <Button variant="outline" size="sm" onClick={() => setSure(null)}>Vazgeç</Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {f ? (
        <form className="grid gap-4 rounded-lg border p-4" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="i-address" label="E-posta adresi"><Input id="i-address" required type="email" readOnly={editing} value={f.address} onChange={set('address')} placeholder="ad@ornek.com" autoComplete="off" /></Field>
            <Field id="i-pass" label="Şifre" hint="Sunucuda saklanır, tarayıcıya geri gönderilmez."><Input id="i-pass" type="password" required={!editing} value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="new-password" placeholder={editing ? 'Kayıtlı, değiştirmek için yazın' : ''} /></Field>
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Set bu kutuda ne yapsın?</legend>
            {MODES.map((o) => (
              <label key={o.mode} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 has-checked:border-primary has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50">
                <input type="radio" name="i-mode" className="mt-0.5 size-4 accent-primary outline-none" checked={f.mode === o.mode} onChange={() => setF({ ...f, mode: o.mode })} />
                <span><span className="block text-sm font-medium">{o.title}</span><span className="block text-xs text-muted-foreground">{o.text}</span></span>
              </label>
            ))}
          </fieldset>
          <details className="group">
            <summary className="cursor-pointer text-sm text-muted-foreground">Sunucu ayarları (Hostinger için hazır)</summary>
            <div className="mt-4 grid gap-4">
              <Field id="i-user" label="Kullanıcı adı" hint="Boş bırakırsanız e-posta adresi kullanılır."><Input id="i-user" value={f.user} onChange={set('user')} autoComplete="off" spellCheck={false} autoCapitalize="none" /></Field>
              <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
                <Field id="i-imap" label="Gelen posta (IMAP)"><Input id="i-imap" required value={f.imapHost} onChange={set('imapHost')} spellCheck={false} autoCapitalize="none" /></Field>
                <Field id="i-imap-port" label="Bağlantı noktası"><Input id="i-imap-port" required type="number" min={1} max={65535} value={f.imapPort} onChange={set('imapPort')} className="tabular-nums" /></Field>
                <Field id="i-smtp" label="Giden posta (SMTP)"><Input id="i-smtp" required value={f.smtpHost} onChange={set('smtpHost')} spellCheck={false} autoCapitalize="none" /></Field>
                <Field id="i-smtp-port" label="Bağlantı noktası"><Input id="i-smtp-port" required type="number" min={1} max={65535} value={f.smtpPort} onChange={set('smtpPort')} className="tabular-nums" /></Field>
              </div>
            </div>
          </details>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={busy !== null}>{busy === 'save' && <Loader2 className="animate-spin" />}Dene ve kaydet</Button>
            <Button type="button" variant="outline" disabled={busy !== null} onClick={close}>Vazgeç</Button>
          </div>
        </form>
      ) : list && <Button variant="outline" className="justify-self-start" onClick={() => { setMsg(null); setF(NEW) }}><Plus />Kutu ekle</Button>}
      <Status msg={msg} />
      <p className="text-xs text-muted-foreground">Maillerin metni özetlenmek için yapay zekâ servisine gider, Studio’da yalnız kısa özeti kalır. Banka, giriş kodu ve şifre mailleri gönderilmeden ayıklanır; bu süzgeç hepsini yakalayamayabilir.</p>
    </div>
  )
}
