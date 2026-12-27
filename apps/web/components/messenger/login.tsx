// Mesajlaşmanın giriş ekranı. Hesap Studio ile aynıdır. Görsel koyu olduğu için ekran temadan bağımsız koyudur:
// telefonda dikey görselin üstüne, geniş ekranda yatay görselin boş sağ yanına form gelir.
import { MESSENGER_NAME } from '@setustu/shared'
import { LoginFields } from '@/components/studio/login-fields'
import { MESSENGER_PATH } from '@/lib/login-path'

export function MessengerLogin() {
  return (
    <main className="dark relative isolate flex min-h-dvh flex-col justify-end overflow-hidden bg-[#10141a] text-foreground lg:landscape:grid lg:landscape:grid-cols-[53%_1fr] lg:landscape:items-center">
      <picture className="absolute inset-0 -z-10">
        <source media="(min-width: 1024px) and (orientation: landscape)" srcSet="/brand/mesajlar/giris-yatay.webp" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/mesajlar/giris-dikey.webp" alt="" draggable={false} className="-mt-[12vw] h-auto w-full select-none lg:landscape:mt-0 lg:landscape:h-full lg:landscape:object-cover lg:landscape:object-[25%_50%]" />
      </picture>

      <section className="bg-linear-to-t from-[#10141a] from-85% to-transparent px-6 pt-24 pb-[max(1.5rem,env(safe-area-inset-bottom))] lg:landscape:col-start-2 lg:landscape:bg-none lg:landscape:px-10 lg:landscape:py-10">
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-6 grid gap-1.5">
            <h1 className="font-heading text-3xl font-semibold tracking-tight">{MESSENGER_NAME}</h1>
            <p className="text-sm text-muted-foreground">Ekip liderlerinle yazışmak için giriş yap!</p>
          </div>
          <LoginFields home={MESSENGER_PATH} />
          <p className="mt-4 text-sm text-muted-foreground">Setüstü AI Studio hesabınla girersin.</p>
        </div>
      </section>
    </main>
  )
}
