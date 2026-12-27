// Telefona kurulum ve bildirim aboneliği: tarayıcı farkları yalnız burada.
import { api } from '@/lib/api'

interface InstallPrompt extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let offer: InstallPrompt | null = null
const listeners = new Set<() => void>()
const changed = () => { for (const l of listeners) l() }
if (typeof window !== 'undefined') {
  // Chrome kurulum teklifini sayfa açılır açılmaz verir; ekran hazır olana kadar burada bekler.
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e as InstallPrompt; changed() })
  window.addEventListener('appinstalled', () => { offer = null; changed() })
}

export const watchInstall = (l: () => void): (() => void) => { listeners.add(l); return () => { listeners.delete(l) } }

const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
export const installed = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

/** button: tarayıcı kurulum penceresini açabilir. ios, android: elle kurulum anlatılır. */
export type InstallWay = 'installed' | 'button' | 'ios' | 'android' | 'none'
export function installWay(): InstallWay {
  if (installed()) return 'installed'
  if (offer) return 'button'
  if (ios()) return 'ios'
  return /Android/.test(navigator.userAgent) ? 'android' : 'none'
}
export async function install(): Promise<void> {
  const o = offer
  if (!o) return
  await o.prompt()
  await o.userChoice
  // Aynı teklif ikinci kez açılamaz.
  offer = null
  changed()
}

/** needs-install: iPhone bildirimi yalnız ana ekrana eklenen uygulamada verir. */
export type PushState = 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on'

const registration = async () => (await navigator.serviceWorker.getRegistration('/mesajlar')) ?? navigator.serviceWorker.register('/sw.js', { scope: '/mesajlar' })
export function registerWorker(): void {
  if ('serviceWorker' in navigator) void registration().catch((e) => console.warn('Servis çalışanı:', e))
}
export async function subscription(): Promise<PushSubscription | null> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null
  return (await navigator.serviceWorker.getRegistration('/mesajlar'))?.pushManager.getSubscription() ?? null
}

export async function pushState(): Promise<PushState> {
  if (/Electron/.test(navigator.userAgent)) return 'unsupported'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return ios() && !installed() ? 'needs-install' : 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  return Notification.permission === 'granted' && (await subscription()) ? 'on' : 'off'
}

const input = (s: PushSubscription) => s.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } }
const keyBytes = (k: string) => Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

/** Düğmeye basınca çağrılır: izin penceresi yalnız kullanıcı hareketiyle açılır. */
export async function enablePush(key: string): Promise<PushState> {
  if ((await Notification.requestPermission()) !== 'granted') return pushState()
  await registration()
  const reg = await navigator.serviceWorker.ready
  let s = await reg.pushManager.getSubscription()
  // Sunucunun anahtarı değiştiyse eski abonelik işe yaramaz.
  if (s && !sameKey(s, key)) { await s.unsubscribe(); s = null }
  s ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) })
  await api.pushSubscribe(input(s))
  return 'on'
}

function sameKey(s: PushSubscription, key: string): boolean {
  const have = s.options.applicationServerKey
  if (!have) return true
  const want = keyBytes(key), got = new Uint8Array(have)
  return want.length === got.length && want.every((b, i) => b === got[i])
}

export async function disablePush(): Promise<void> {
  const s = await subscription()
  if (!s) return
  await api.pushUnsubscribe(s.endpoint).catch(() => {})
  await s.unsubscribe()
}

/** Yeniden giriş yapıldığında ya da abonelik yenilendiğinde sunucudaki kaydı bu oturuma bağlar. */
export async function syncPush(key: string): Promise<void> {
  if ((await pushState()) !== 'on') return
  const s = await subscription()
  if (s && sameKey(s, key)) await api.pushSubscribe(input(s))
  else await enablePush(key)
}

/** Ekranda okunan sohbetin bildirimi telefonda durmasın. */
export async function clearNotices(chief: string): Promise<void> {
  if (!('serviceWorker' in navigator)) return
  const reg = await navigator.serviceWorker.getRegistration('/mesajlar')
  for (const n of await reg?.getNotifications?.() ?? []) if (n.tag === `sef-${chief}` || n.tag === 'toplu') n.close()
}

export function showBadge(n: number): void {
  const nav = navigator as Navigator & { setAppBadge?(n: number): Promise<void>; clearAppBadge?(): Promise<void> }
  void (n ? nav.setAppBadge?.(n) : nav.clearAppBadge?.())?.catch(() => {})
}
