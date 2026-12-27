'use client'
// Set'in sohbetindeki mail kartı: önemli mail haberi, onay bekleyen yanıt ve kullanıcının kendi göndereceği taslak.
import { useState } from 'react'
import { Check, Copy, Loader2, Mail, PenLine, SendHorizontal, ThumbsDown, ThumbsUp } from 'lucide-react'
import type { MessengerMessage } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'

const domain = (a: string) => a.split('@')[1] ?? ''

export function MailCard({ x, room, busy, run }: { x: MessengerMessage; room: string; busy: boolean; run(f: () => Promise<unknown>): void }) {
  const [doing, setDoing] = useState<'yes' | 'no' | 'draft' | null>(null)
  const [copied, setCopied] = useState(false)
  const { mail } = x
  if (!mail) return null
  const open = x.state === 'open'
  const act = (which: NonNullable<typeof doing>, f: () => Promise<unknown>) => { setDoing(which); run(f) }
  const decide = (accept: boolean) => act(accept ? 'yes' : 'no', () => api.messengerDecide(room, x.id, accept))
  const spin = (which: typeof doing) => busy && doing === which
  const copy = () => navigator.clipboard.writeText(mail.body ?? '').then(() => { setCopied(true); setTimeout(() => setCopied(false), 2_000) })
  const title = mail.type === 'alert' ? 'Önemli mail' : mail.type === 'draft' ? 'Yanıt taslağı'
    : open ? 'Böyle yanıtlayayım mı?' : x.state === 'declined' ? 'Yanıt gönderilmedi' : x.state === 'expired' ? 'Eski taslak'
      : mail.result === 'sent' ? 'Yanıt gönderildi' : mail.result === 'unsure' ? 'Gittiği kesin değil' : 'Gönderiliyor…'
  return (
    <div className="grid w-full max-w-md gap-3 self-start rounded-2xl border bg-card p-4">
      <h3 className="flex items-center gap-2 font-semibold"><Mail className="size-4 shrink-0 text-primary" aria-hidden />{title}</h3>
      <div className="grid gap-0.5 [overflow-wrap:anywhere]">
        <p className="font-medium">{mail.subject}</p>
        <p className="text-sm text-muted-foreground">{mail.from !== mail.address && `${mail.from}, `}{mail.address}</p>
        <p className="text-sm text-muted-foreground">Gelen kutusu: {mail.box}</p>
      </div>
      <p className="[overflow-wrap:anywhere]">{mail.summary}</p>
      {mail.body && (
        <div className="grid gap-1.5">
          <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">Kime: {mail.to}</p>
          <p className="rounded-lg bg-secondary p-3 whitespace-pre-wrap [overflow-wrap:anywhere]">{mail.body}</p>
        </div>
      )}
      {open && mail.type === 'reply' && mail.to && domain(mail.to) !== domain(mail.address) && (
        <p className="rounded-lg bg-warning-soft p-3 text-sm">Yanıt, maili gönderenden farklı bir adrese gidecek. Göndermeden önce adresi denetle.</p>
      )}
      {open && mail.type === 'reply' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Button className="h-11" disabled={busy} onClick={() => decide(true)}>{spin('yes') ? <Loader2 className="motion-safe:animate-spin" /> : <SendHorizontal />}Gönder</Button>
            <Button className="h-11" variant="outline" disabled={busy} onClick={() => decide(false)}>Gönderme</Button>
          </div>
          <p className="text-sm text-muted-foreground">Değiştirmek için ne istediğini mesaj olarak yaz.</p>
        </>
      )}
      {mail.type === 'alert' && (
        <>
          {mail.canReply && <Button className="h-11" disabled={busy} onClick={() => act('draft', () => api.mailDraft(mail.item))}>{spin('draft') ? <Loader2 className="motion-safe:animate-spin" /> : <PenLine />}{spin('draft') ? 'Yazılıyor…' : 'Yanıt taslağı yaz'}</Button>}
          {open
            ? (
              <div className="grid grid-cols-2 gap-2">
                <Button className="h-11" variant="outline" disabled={busy} onClick={() => decide(true)}><ThumbsUp />Önemli</Button>
                <Button className="h-11" variant="outline" disabled={busy} onClick={() => decide(false)}><ThumbsDown />Önemsiz</Button>
              </div>
            )
            : <p className="text-sm text-muted-foreground">{x.state === 'accepted' ? 'Önemli dedin, Set seçerken bunu dikkate alacak' : 'Önemsiz dedin, Set seçerken bunu dikkate alacak'}</p>}
        </>
      )}
      {mail.type === 'draft' && (
        <>
          <Button className="h-11" variant="outline" onClick={() => void copy()}>{copied ? <Check /> : <Copy />}{copied ? 'Kopyalandı' : 'Metni kopyala'}</Button>
          <p className="text-sm text-muted-foreground">Set bu kutudan mail gönderemez. Yanıtı mail uygulamandan sen gönder.</p>
        </>
      )}
      {mail.result === 'unsure' && <p className="text-sm">Gönderim sırasında bağlantı koptu. Yeniden göndermeden önce kutunun Gönderilmiş klasörüne bak.</p>}
      {x.state === 'expired' && <p className="text-sm text-muted-foreground">Yerine yeni bir taslak geldi</p>}
    </div>
  )
}
