'use client'
// Ana iş ekranı dışındaki sayfaların ortak iskeleti: kenar çubuğu, üst çubuk, kaydırılan içerik.
import { useEffect, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import type { Job } from '@setustu/shared'
import { Separator } from '@/components/ui/separator'
import { SidebarInset, SidebarTrigger } from '@/components/ui/sidebar'
import { api } from '@/lib/api'
import { AppSwitch } from './app-switch'
import { ResizableSidebarProvider } from './resize'
import { AppSidebar, type NavPage } from './sidebar'

export function PageShell({ current, title, actions, children }: { current: NavPage; title: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const router = useRouter()
  const [jobs, setJobs] = useState<Job[] | null>(null)
  useEffect(() => { api.jobs(30).then(setJobs).catch(() => setJobs([])) }, [])
  return (
    <ResizableSidebarProvider>
      <AppSidebar jobs={jobs} activeId={null} current={current} onSelect={(id) => router.push(`/?job=${id}`)} onNew={() => router.push('/')} />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/80">
          <SidebarTrigger aria-label="Kenar çubuğunu aç/kapat" />
          <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
          <AppSwitch className="hidden shrink-0 lg:block" />
          <h1 className="min-w-0 truncate text-sm font-medium">{title}</h1>
          {actions && <div className="ml-auto flex items-center gap-1.5">{actions}</div>}
        </header>
        <main className="min-w-0 flex-1">{children}</main>
      </SidebarInset>
    </ResizableSidebarProvider>
  )
}

/** Sayfa içi hata ya da bağlantı uyarısı. */
export function PageError({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{children}</p>
}
