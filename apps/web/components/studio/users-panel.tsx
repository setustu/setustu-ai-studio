'use client'
// Ayarlar > Kullanıcılar (yalnız yönetici) ve Ayarlar > Hesabım (parola değiştirme).
// Her kullanıcı yalnız kendi işlerini, projelerini ve hafızasını görür.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Loader2, ShieldCheck, Trash2, UserPlus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { usersApi, type StudioUser } from '@/lib/api'

const MIN = 10

export function UsersPanel({ self }: { self: string }) {
  const [users, setUsers] = useState<StudioUser[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [admin, setAdmin] = useState(false)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [reset, setReset] = useState<{ email: string; password: string } | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const load = useCallback(() => { usersApi.list().then(setUsers).catch((e: Error) => setError(e.message)) }, [])
  useEffect(load, [load])

  async function act(key: string, f: () => Promise<unknown>, done?: string) {
    setBusy(key); setError(null); setNote(null)
    try { await f(); load(); if (done) setNote(done) } catch (e) { setError((e as Error).message) }
    setBusy(null)
  }

  async function add(e: FormEvent) {
    e.preventDefault()
    await act('add', () => usersApi.create(email, password, admin), `${email} eklendi. Geçici parolayı kendisine ilet; girişten sonra Ayarlar > Hesabım'dan değiştirebilir.`)
    setEmail(''); setPassword(''); setAdmin(false)
  }

  return (
    <div className="flex flex-col gap-4">
      {!users && !error && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden />Yükleniyor</p>}
      {users && (
        <ul className="divide-y rounded-lg border">
          {users.map((u) => (
            <li key={u.email} className="flex flex-wrap items-center gap-2 px-3 py-2.5 text-sm">
              <span className="min-w-0 flex-1 truncate">{u.email}{u.email === self && <span className="text-muted-foreground"> (sen)</span>}</span>
              {u.admin && <Badge variant="secondary"><ShieldCheck aria-hidden />Yönetici</Badge>}
              {u.email !== self && (
                <>
                  <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void act(u.email, () => usersApi.setAdmin(u.email, !u.admin))}>
                    {u.admin ? 'Yöneticiliği kaldır' : 'Yönetici yap'}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setReset({ email: u.email, password: '' })}>Parola sıfırla</Button>
                  {confirm === u.email ? (
                    <>
                      <Button size="sm" variant="destructive" disabled={!!busy} onClick={() => void act(u.email, () => usersApi.remove(u.email)).then(() => setConfirm(null))}>
                        {busy === u.email && <Loader2 className="animate-spin" />}Sil
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>Vazgeç</Button>
                    </>
                  ) : (
                    <Button size="icon" variant="ghost" aria-label={`${u.email} kullanıcısını sil`} disabled={!!busy} onClick={() => setConfirm(u.email)}><Trash2 /></Button>
                  )}
                </>
              )}
              {reset?.email === u.email && (
                <form
                  className="flex w-full flex-wrap items-center gap-2 pt-2"
                  onSubmit={(e) => { e.preventDefault(); void act(u.email, () => usersApi.reset(u.email, reset.password), `${u.email} için yeni parola kaydedildi; açık oturumları kapandı.`).then(() => setReset(null)) }}
                >
                  <Input
                    type="password" autoComplete="new-password" aria-label="Yeni parola" placeholder={`Yeni parola (en az ${MIN} karakter)`}
                    value={reset.password} onChange={(e) => setReset({ ...reset, password: e.target.value })} className="max-w-xs"
                  />
                  <Button size="sm" type="submit" disabled={reset.password.length < MIN || !!busy}>Kaydet</Button>
                  <Button size="sm" variant="ghost" type="button" onClick={() => setReset(null)}>Vazgeç</Button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
      {confirm && <p className="text-xs text-muted-foreground">Kullanıcı silinince oturumu kapanır. İşleri ve hafızası silinmez, ama kimse göremez.</p>}

      <form onSubmit={(e) => void add(e)} className="flex flex-col gap-3 rounded-lg border p-3">
        <p className="text-sm font-medium">Kullanıcı ekle</p>
        <div className="flex flex-wrap gap-2">
          <Input type="email" required autoComplete="off" aria-label="E-posta" placeholder="ad@sirket.com" value={email} onChange={(e) => setEmail(e.target.value)} className="min-w-52 flex-1" />
          <Input
            type="password" required autoComplete="new-password" aria-label="Geçici parola" placeholder={`Geçici parola (en az ${MIN} karakter)`}
            value={password} onChange={(e) => setPassword(e.target.value)} className="min-w-52 flex-1"
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={admin} onChange={(e) => setAdmin(e.target.checked)} className="size-4 accent-primary" />
          Yönetici (ayarları, model hesaplarını ve kullanıcıları yönetebilir)
        </label>
        <div>
          <Button size="sm" type="submit" disabled={!email || password.length < MIN || !!busy}>
            {busy === 'add' ? <Loader2 className="animate-spin" /> : <UserPlus />}Ekle
          </Button>
        </div>
      </form>
      <div aria-live="polite">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
      </div>
    </div>
  )
}

export function PasswordPanel() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const mismatch = again.length > 0 && next !== again

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setMsg(null)
    try {
      await usersApi.changeOwn(current, next)
      setMsg({ ok: true, text: 'Parolan değişti. Diğer cihazlardaki oturumların kapandı.' })
      setCurrent(''); setNext(''); setAgain('')
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }) }
    setBusy(false)
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex max-w-sm flex-col gap-2">
      <Input type="password" autoComplete="current-password" aria-label="Mevcut parola" placeholder="Mevcut parola" value={current} onChange={(e) => setCurrent(e.target.value)} />
      <Input type="password" autoComplete="new-password" aria-label="Yeni parola" placeholder={`Yeni parola (en az ${MIN} karakter)`} value={next} onChange={(e) => setNext(e.target.value)} />
      <Input
        type="password" autoComplete="new-password" aria-label="Yeni parola (tekrar)" placeholder="Yeni parola (tekrar)" value={again} onChange={(e) => setAgain(e.target.value)}
        aria-invalid={mismatch} {...(mismatch ? { 'aria-describedby': 'pw-mismatch' } : {})}
      />
      {mismatch && <p id="pw-mismatch" className="text-xs text-destructive">Parolalar aynı değil.</p>}
      <div>
        <Button size="sm" type="submit" disabled={busy || !current || next.length < MIN || next !== again}>
          {busy && <Loader2 className="animate-spin" />}Parolayı değiştir
        </Button>
      </div>
      <p aria-live="polite" className={msg?.ok === false ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>{msg?.text}</p>
    </form>
  )
}
