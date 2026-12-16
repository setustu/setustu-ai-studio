'use client'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { MessageCircle, FolderKanban, Inbox, Languages, LayoutGrid, Plus, Settings, Wallet } from 'lucide-react'
import type { Job } from '@setustu/shared'
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarMenu,
  SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarRail, useSidebar,
} from '@/components/ui/sidebar'
import { SidebarResizeHandle } from './resize'
import { StatusDot } from './status'
import { UpdateReadyNotice } from './app-update'

interface Props {
  jobs: Job[] | null
  activeId: string | null
  onSelect(id: string): void
  onNew(): void
  /** Bulunulan sayfa menüde işaretlenir. */
  current?: NavPage
}

export type NavPage = 'settings' | 'projects' | 'catalog' | 'usage' | 'bilge'

const NAV: { id: NavPage; href: string; label: string; icon: typeof Settings }[] = [
  { id: 'projects', href: '/projeler', label: 'Projeler', icon: FolderKanban },
  { id: 'catalog', href: '/katalog', label: 'Skill kataloğu', icon: LayoutGrid },
  { id: 'usage', href: '/kullanim', label: 'Kullanım', icon: Wallet },
  { id: 'bilge', href: '/bilge', label: 'Bilge çeviri', icon: Languages },
]

export function AppSidebar({ jobs, activeId, onSelect, onNew, current }: Props) {
  const { state } = useSidebar()
  // ⌘⇧O (Windows/Linux: Ctrl+Shift+O) her sayfada yeni iş açar.
  const newRef = useRef(onNew)
  newRef.current = onNew
  const [mac, setMac] = useState(true)
  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent))
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'o') { e.preventDefault(); newRef.current() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const waiting = jobs?.filter((j) => j.status === 'needs_approval') ?? []

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" onClick={onNew} aria-label="Setüstü AI Studio ana sayfa">
              {/* Uygulama ikonu; kenar çubuğu daraldığında tek başına görünür. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/icon-128.png" alt="" width={32} height={32} className="aspect-square size-8 shrink-0 rounded-md" />
              <div className="grid flex-1 text-left leading-tight">
                <span className="truncate text-sm font-semibold">Setüstü AI Studio</span>
                <span className="truncate text-xs text-muted-foreground">Çalışma alanı</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip={mac ? 'Yeni iş (⌘⇧O)' : 'Yeni iş (Ctrl+Shift+O)'} onClick={onNew} aria-keyshortcuts={mac ? 'Meta+Shift+O' : 'Control+Shift+O'}
              className="border bg-background shadow-xs hover:bg-accent">
              <Plus />
              <span>Yeni iş</span>
              <KbdGroup className="ml-auto group-data-[collapsible=icon]:hidden" aria-hidden>
                {mac ? <><Kbd>⌘</Kbd><Kbd>⇧</Kbd><Kbd>O</Kbd></> : <><Kbd>Ctrl</Kbd><Kbd>⇧</Kbd><Kbd>O</Kbd></>}
              </KbdGroup>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip="Onay bekleyen işler" disabled={!waiting.length} onClick={() => waiting[0] && onSelect(waiting[0].id)}>
              <Inbox />
              <span>Onaylar</span>
            </SidebarMenuButton>
            {waiting.length > 0 && (
              <SidebarMenuBadge className="bg-warning text-white peer-hover/menu-button:text-white" aria-label={`${waiting.length} onay bekleyen iş`}>
                {waiting.length}
              </SidebarMenuBadge>
            )}
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Çalışma alanı</SidebarGroupLabel>
          <SidebarMenu>
            {NAV.map((n) => (
              <SidebarMenuItem key={n.id}>
                <SidebarMenuButton asChild tooltip={n.label} isActive={current === n.id} {...(current === n.id ? { 'aria-current': 'page' as const } : {})}>
                  <Link href={n.href}><n.icon /><span>{n.label}</span></Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Son işler</SidebarGroupLabel>
          <SidebarMenu>
            {jobs === null && ['70%', '55%', '80%', '62%'].map((w) => (
              <SidebarMenuItem key={w}><div className="flex h-8 items-center gap-2 px-2" aria-hidden><Skeleton className="size-4 rounded-md" /><Skeleton className="h-4" style={{ width: w }} /></div></SidebarMenuItem>
            ))}
            {jobs?.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">Henüz iş yok.</p>}
            {jobs?.map((j) => (
              <SidebarMenuItem key={j.id}>
                <SidebarMenuButton isActive={j.id === activeId} tooltip={j.task} onClick={() => onSelect(j.id)} {...(j.id === activeId ? { 'aria-current': 'page' as const } : {})}>
                  <span className="flex size-4 items-center justify-center"><StatusDot status={j.status} /></span>
                  <span className="truncate">{j.task}</span>
                  {j.mode === 'chat' && <MessageCircle className="ml-auto size-3.5 shrink-0 text-muted-foreground" aria-label="Sohbet" />}
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <UpdateReadyNotice />
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Ayarlar" isActive={current === 'settings'} {...(current === 'settings' ? { 'aria-current': 'page' as const } : {})}>
              <Link href="/ayarlar"><Settings /><span>Ayarlar</span></Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      {/* Açıkken kenar genişliği sürüklenir; kapalıyken ray açmak için kalır. */}
      {state === 'expanded' ? <SidebarResizeHandle /> : <SidebarRail />}
    </Sidebar>
  )
}
