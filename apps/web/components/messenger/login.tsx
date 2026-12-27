'use client'
// Mesajlaşmanın giriş ekranı. Hesap Studio ile aynıdır; görünüm uygulama simgesinden gelir.
import { MESSENGER_NAME } from '@setustu/shared'
import { LoginFields } from '@/components/studio/login-fields'
import { MESSENGER_PATH } from '@/lib/login-path'

export function MessengerLogin() {
  return (
    <main className="flex min-h-dvh flex-col bg-[radial-gradient(circle_at_50%_25%,#eafaf4,#8fd3bf)] lg:grid lg:grid-cols-2 dark:bg-[radial-gradient(circle_at_50%_25%,#1f6f60,#0b2b26)]">
      <div className="flex min-h-56 flex-1 flex-col items-center justify-end px-6 pt-[max(1.5rem,env(safe-area-inset-top))] lg:h-dvh lg:px-12">
        {/* Omuzlar görselin kenarında kesilir; yanlar yumuşayarak zemine karışır. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/mesajlar/cin.webp" alt="" draggable={false} className="h-auto max-h-[34dvh] w-auto max-w-full select-none object-contain [mask-image:linear-gradient(to_right,transparent,black_14%,black_88%,transparent)] lg:max-h-[78dvh]" />
      </div>

      <section className="rounded-t-3xl bg-background px-6 pt-8 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-10 lg:m-6 lg:flex lg:flex-col lg:justify-center lg:rounded-3xl">
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-7 grid gap-1.5">
            <h1 className="font-heading text-3xl font-semibold tracking-tight">{MESSENGER_NAME}</h1>
            <p className="text-sm text-muted-foreground">Şeflerinle yazışmak için giriş yap.</p>
          </div>
          <LoginFields home={MESSENGER_PATH} />
          <p className="mt-6 text-sm text-muted-foreground">Setüstü AI Studio hesabınla girersin.</p>
        </div>
      </section>
    </main>
  )
}
