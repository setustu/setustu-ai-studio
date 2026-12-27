'use client'
// Giriş: e-posta ve parola. Kayıt yok; kullanıcıyı sunucu yöneticisi açar.
// Geniş ekranda solda maskot ve marka paneli, sağda form; dar ekranda maskot formun üstüne küçülür.
import { Download } from 'lucide-react'
import { LoginFields } from './login-fields'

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

          <LoginFields />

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
