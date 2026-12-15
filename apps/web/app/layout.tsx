import type { ReactNode } from 'react'
import './globals.css'

export const metadata = { title: 'Setüstü Studio' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  )
}
