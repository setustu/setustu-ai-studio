'use client'
// Giriş alanları: Studio ve mesajlaşma giriş ekranları aynı hesabı ve aynı formu kullanır.
import { useEffect, useState, type FormEvent } from 'react'
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { API, login, me } from '@/lib/api'
import { safeNext } from '@/lib/login-path'

/** home: dönülecek sayfa belirtilmemişse girişten sonra açılan yer. */
export function LoginFields({ home = '/' }: { home?: string }) {
  const next = () => safeNext(window.location.search, home)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [setproject, setSetproject] = useState(false)

  // Zaten oturum varsa ya da giriş kapalıysa doğrudan içeri.
  useEffect(() => {
    void me().then((m) => {
      if (m && (!m.auth || m.email)) window.location.replace(next())
      else setSetproject(!!m?.setproject)
    })
    if (new URLSearchParams(window.location.search).get('hata') === 'setproject') {
      setError('SETPROJECT ile giriş tamamlanamadı. Studio\'ya yalnız Setüstü ekibi girebilir. Yeniden dene ya da e-postanla giriş yap.')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const r = await login(email.trim(), password)
    if (r.ok) { window.location.replace(next()); return }
    setError(r.error)
    setBusy(false)
  }

  return (
    <>
      {setproject && (
        <>
          <Button asChild size="lg" variant="outline" className="h-11">
            <a href={`${API}/api/auth/setproject/start?next=${encodeURIComponent(next())}`}>
              SETPROJECT ile giriş yap
              <ArrowRight aria-hidden />
            </a>
          </Button>
          <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground" aria-hidden>
            <span className="h-px flex-1 bg-border" />
            ya da e-postanla
            <span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}

      <form onSubmit={(e) => void submit(e)} className="grid gap-5">
        <div className="grid gap-2">
          <label htmlFor="giris-eposta" className="text-sm font-medium">E-posta</label>
          <Input
            id="giris-eposta"
            type="email"
            inputMode="email"
            autoComplete="username"
            placeholder="ad@setustu.com"
            required
            autoFocus
            className="h-11"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'giris-hata' : undefined}
          />
        </div>

        <div className="grid gap-2">
          <label htmlFor="giris-parola" className="text-sm font-medium">Parola</label>
          <div className="relative">
            <Input
              id="giris-parola"
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              required
              className="h-11 pr-11"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'giris-hata' : undefined}
            />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={show ? 'Parolayı gizle' : 'Parolayı göster'}
              aria-pressed={show}
            >
              {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
            </button>
          </div>
        </div>

        {error && (
          <p id="giris-hata" role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            {error}
          </p>
        )}

        <Button type="submit" size="lg" className="h-11" disabled={busy || !email || !password}>
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {busy ? 'Giriş yapılıyor…' : 'Giriş yap'}
          {!busy && <ArrowRight aria-hidden />}
        </Button>
      </form>
    </>
  )
}
