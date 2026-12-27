'use client'
// Giriş: e-posta ve parola. Kayıt yok; kullanıcıyı sunucu yöneticisi açar.
// Geniş ekranda solda maskot ve marka paneli, sağda form; dar ekranda maskot formun üstüne küçülür.
import { useEffect, useState, type FormEvent } from 'react'
import { AlertCircle, ArrowRight, Download, Eye, EyeOff, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { API, login, me } from '@/lib/api'

/** Yalnız site içi yola dönülür (açık yönlendirmeye karşı). */
function safeNext(): string {
  const n = new URLSearchParams(window.location.search).get('next') ?? '/'
  return n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/giris') ? n : '/'
}

function Mascot({ className }: { className?: string }) {
  return (
    // Saydam zeminli yatay görsel; açık ve koyu temada aynı dosya. Işık telleri kenarda kesilmesin diye yanlar yumuşar.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/tahttaki-cin.webp"
      alt=""
      width={1402}
      height={1122}
      decoding="async"
      className={`select-none object-contain [mask-image:linear-gradient(to_right,transparent,black_16%,black_84%,transparent)] ${className ?? ''}`}
      draggable={false}
    />
  )
}

export function LoginForm() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [setproject, setSetproject] = useState(false)

  // Zaten oturum varsa ya da giriş kapalıysa doğrudan içeri.
  useEffect(() => {
    void me().then((m) => {
      if (m && (!m.auth || m.email)) window.location.replace(safeNext())
      else setSetproject(!!m?.setproject)
    })
    if (new URLSearchParams(window.location.search).get('hata') === 'setproject') {
      setError('SETPROJECT ile giriş tamamlanamadı. Studio\'ya yalnız Setüstü ekibi girebilir. Yeniden dene ya da e-postanla giriş yap.')
    }
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const r = await login(email.trim(), password)
    if (r.ok) { window.location.replace(safeNext()); return }
    setError(r.error)
    setBusy(false)
  }

  return (
    <main className="grid min-h-dvh bg-background lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      {/* Marka paneli (geniş ekran) */}
      <section
        aria-hidden
        className="relative hidden overflow-hidden bg-[oklch(0.975_0.008_25)] lg:flex lg:flex-col lg:justify-between lg:p-12 dark:bg-[oklch(0.21_0.02_20)]"
      >
        <div className="flex items-center gap-2.5 text-sm font-medium text-foreground/80">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/icon-128.png" alt="" width={28} height={28} className="size-7 rounded-md" />
          Setüstü AI Studio
        </div>

        <div className="mx-auto grid w-full max-w-2xl place-items-center">
          <div className="pointer-events-none absolute left-1/2 top-1/2 size-[36rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,oklch(0.93_0.04_25/0.55),transparent)] dark:bg-[radial-gradient(closest-side,oklch(0.35_0.08_25/0.35),transparent)]" />
          <Mascot className="relative h-auto max-h-[58dvh] w-auto max-w-full" />
        </div>

        <div className="relative max-w-md">
          <p className="font-heading text-3xl font-semibold leading-tight tracking-tight text-balance">
            Skill'lerin, ajanların ve modellerin tek çalışma alanı.
          </p>
          <figure className="mt-3 text-sm leading-relaxed text-muted-foreground">
            <blockquote className="text-pretty">“Yeterince gelişmiş bir teknoloji büyüden ayırt edilemez.”</blockquote>
            <figcaption className="mt-1">Arthur C. Clarke</figcaption>
          </figure>
        </div>
      </section>

      {/* Form */}
      <section className="flex flex-col px-6 py-10 sm:px-10">
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center">
          <Mascot className="mx-auto mb-6 h-auto w-full max-w-80 lg:hidden" />

          <div className="mb-8 grid gap-2">
            <h1 className="font-heading text-2xl font-semibold tracking-tight">Tekrar hoş geldin</h1>
            <p className="text-sm text-muted-foreground">Studio hesabınla giriş yap.</p>
          </div>

          {setproject && (
            <>
              <Button asChild size="lg" variant="outline" className="h-11">
                <a href={`${API}/api/auth/setproject/start?next=${encodeURIComponent(safeNext())}`}>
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

          <p className="mt-6 text-sm text-muted-foreground">
            Hesabın yok mu? Studio yöneticisinden hesap açmasını iste.
          </p>
        </div>

        <footer className="mx-auto mt-10 flex w-full max-w-sm items-center justify-between text-xs text-muted-foreground">
          <span>© Setüstü</span>
          <a href="/indir" className="inline-flex items-center gap-1.5 rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Download className="size-3.5" aria-hidden />
            Masaüstü uygulaması
          </a>
        </footer>
      </section>
    </main>
  )
}
