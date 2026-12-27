import { Suspense } from 'react'
import { MessengerApp } from '@/components/messenger/messenger-app'

export default function MessengerPage() {
  return <Suspense><MessengerApp /></Suspense>
}
