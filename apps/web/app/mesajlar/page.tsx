import { Suspense } from 'react'
import { MESSENGER_NAME } from '@setustu/shared'
import { MessengerApp } from '@/components/messenger/messenger-app'

export const metadata = { title: MESSENGER_NAME }
// viewportFit: çentikli telefonda alt ve üst boşluklar env(safe-area-inset-*) ile hesaplanır.
export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', interactiveWidget: 'resizes-content' }

export default function MessengerPage() {
  return <Suspense><MessengerApp /></Suspense>
}
