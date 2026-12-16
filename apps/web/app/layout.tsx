import type { ReactNode } from 'react'
import { Barlow, Geist, Geist_Mono } from 'next/font/google'
import Script from 'next/script'
import { THEME_SCRIPT } from '@/lib/theme'
import './globals.css'

const sans = Geist({ subsets: ['latin', 'latin-ext'], variable: '--font-geist-sans' })
// Başlıklar Barlow, gövde Geist. Barlow değişken font değil: kullanılan ağırlıklar açıkça yüklenir.
const heading = Barlow({ subsets: ['latin', 'latin-ext'], weight: ['500', '600', '700'], variable: '--font-barlow' })
const mono = Geist_Mono({ subsets: ['latin', 'latin-ext'], variable: '--font-geist-mono' })

export const metadata = { title: 'Setüstü AI Studio' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr" className={`${sans.variable} ${heading.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        {/* Tema ilk boyamadan önce uygulanır (koyu temada beyaz yanıp sönme olmasın). */}
        <Script id="tema" strategy="beforeInteractive">{THEME_SCRIPT}</Script>
      </head>
      {/* Tarayıcı eklentileri (ör. ColorZilla) body’ye öznitelik ekler; uyuşmazlık uyarısı onlardan gelir. */}
      <body className="font-sans" suppressHydrationWarning>{children}</body>
    </html>
  )
}
