'use client'
import Link from 'next/link'
import { MessageCircle, FolderKanban, Inbox, LayoutGrid, Plus, Settings, Wallet } from 'lucide-react'
import type { Job } from '@setustu/shared'
import { Kbd } from '@/components/ui/kbd'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarMenu,
  SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarRail, useSidebar,
} from '@/components/ui/sidebar'
import { SidebarResizeHandle } from './resize'
import { StatusDot } from './status'

interface Props {
  jobs: Job[] | null
  activeId: string | null
  onSelect(id: string): void
  onNew(): void
  /** Bulunulan sayfa menüde işaretlenir. */
  current?: NavPage
}

export type NavPage = 'settings' | 'projects' | 'catalog' | 'usage'

const NAV: { id: NavPage; href: string; label: string; icon: typeof Settings }[] = [
  { id: 'projects', href: '/projeler', label: 'Projeler', icon: FolderKanban },
  { id: 'catalog', href: '/katalog', label: 'Skill kataloğu', icon: LayoutGrid },
  { id: 'usage', href: '/kullanim', label: 'Kullanım', icon: Wallet },
]

export function AppSidebar({ jobs, activeId, onSelect, onNew, current }: Props) {
  const { state } = useSidebar()
  const waiting = jobs?.filter((j) => j.status === 'needs_approval') ?? []

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" onClick={onNew} aria-label="Setüstü AI Studio ana sayfa">
              <div className="flex aspect-square size-8 items-center justify-center rounded-md bg-primary text-sm font-semibold text-primary-foreground">S</div>
              <div className="grid flex-1 text-left leading-tight">
                <span className="truncate text-sm font-semibold">Setüstü AI Studio</span>
                <span className="truncate text-xs text-muted-foreground">Çalışma alanı</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip="Yeni iş" onClick={onNew} className="border bg-background shadow-xs hover:bg-accent">
              <Plus />
              <span>Yeni iş</span>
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
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Ayarlar" isActive={current === 'settings'} {...(current === 'settings' ? { 'aria-current': 'page' as const } : {})}>
              <Link href="/ayarlar"><Settings /><span>Ayarlar</span></Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <div className="group-data-[collapsible=icon]:hidden flex flex-col gap-2">
        <p className="px-1 text-[11px] text-muted-foreground">Yeni iş <Kbd>⌘</Kbd><Kbd>⇧</Kbd><Kbd>O</Kbd></p>
        </div>
      </SidebarFooter>
      {/* Açıkken kenar genişliği sürüklenir; kapalıyken ray açmak için kalır. */}
      {state === 'expanded' ? <SidebarResizeHandle /> : <SidebarRail />}
    </Sidebar>
  )
}
