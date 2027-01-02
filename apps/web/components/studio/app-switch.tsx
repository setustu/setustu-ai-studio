'use client'
// Setüstü uygulamaları arasında geçiş: Project | Studio. Adres sunucudan gelir; SETPROJECT bağlı değilse görünmez.
// Sayfadan çıkan düz bağlantılardır, bu yüzden ARIA sekmesi değil gezinme öğesidir.
import { cn } from '@/lib/utils'
import { useMe } from './use-can-work'

export function AppSwitch({ className }: { className?: string }) {
  const url = useMe()?.setprojectUrl
  if (!url) return null
  const items = [{ href: url, label: 'Project', current: false }, { href: '/', label: 'Studio', current: true }]
  return (
    <nav aria-label="Uygulamalar" className={className}>
      <ul className="flex h-8 w-full items-center rounded-lg bg-muted p-0.5">
        {items.map((i) => (
          <li key={i.label} className="flex-1">
            <a
              href={i.href} {...(i.current ? { 'aria-current': 'true' as const } : {})}
              className={cn(
                'flex h-7 items-center justify-center rounded-md px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50',
                i.current ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {i.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
