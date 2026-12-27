import type { ReactNode } from 'react'
import { MESSENGER_NAME } from '@setustu/shared'

export const metadata = {
  title: MESSENGER_NAME,
  manifest: '/mesajlar.webmanifest',
  appleWebApp: { capable: true, title: MESSENGER_NAME, statusBarStyle: 'default' as const },
  icons: { icon: '/brand/mesajlar/simge-192.png', apple: '/brand/mesajlar/apple-180.png' },
  robots: { index: false, follow: false },
}
// viewportFit: çentikli telefonda alt ve üst boşluklar env(safe-area-inset-*) ile hesaplanır.
export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', interactiveWidget: 'resizes-content' }

export default function MessengerLayout({ children }: { children: ReactNode }) {
  return children
}
