// Giriş sayfasının yolu: mesajlaşmanın kendi giriş ekranı vardır, öbür sayfalar Studio'nunkini kullanır.
export const MESSENGER_PATH = '/mesajlar'
const MESSENGER_LOGIN = '/mesajlar/giris'

export const loginPath = (pathname: string) => (pathname === MESSENGER_PATH || pathname.startsWith(`${MESSENGER_PATH}/`) ? MESSENGER_LOGIN : '/giris')
export const isLogin = (pathname: string) => pathname.startsWith('/giris') || pathname.startsWith(MESSENGER_LOGIN)

/** Yalnız site içi yola dönülür (açık yönlendirmeye karşı). */
export function safeNext(search: string, home: string): string {
  const n = new URLSearchParams(search).get('next') ?? home
  return n.startsWith('/') && !/^\/[\/\\]/.test(n) && !isLogin(n) ? n : home
}
