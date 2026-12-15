'use client'
import { FolderKanban, Inbox, LayoutGrid, Plus, Wallet } from 'lucide-react'
import type { Job } from '@setustu/shared'
import { Kbd } from '@/components/ui/kbd'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarMenu,
  SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarRail,
} from '@/components/ui/sidebar'
import { money, StatusDot } from './status'

interface Props {
  jobs: Job[] | null
  activeId: string | null
  onSelect(id: string): void
  onNew(): void
}

export function AppSidebar({ jobs, activeId, onSelect, onNew }: Props) {
  const waiting = jobs?.filter((j) => j.status === 'needs_approval') ?? []
  const costs = jobs?.map((j) => j.usage.costUsd) ?? []
  const total = costs.some((c) => c === null) ? null : costs.reduce<number>((a, b) => a + (b ?? 0), 0)

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" onClick={onNew} aria-label="Setüstü Studio ana sayfa">
              <div className="flex aspect-square size-8 items-center justify-center rounded-md bg-primary text-sm font-semibold text-primary-foreground">S</div>
              <div className="grid flex-1 text-left leading-tight">
                <span className="truncate text-sm font-semibold">Setüstü Studio</span>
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
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Yakında</SidebarGroupLabel>
          <SidebarMenu>
            <SidebarMenuItem><SidebarMenuButton disabled tooltip="Projeler"><FolderKanban /><span>Projeler</span></SidebarMenuButton></SidebarMenuItem>
            <SidebarMenuItem><SidebarMenuButton disabled tooltip="Skill kataloğu"><LayoutGrid /><span>Skill kataloğu</span></SidebarMenuButton></SidebarMenuItem>
            <SidebarMenuItem><SidebarMenuButton disabled tooltip="Kullanım"><Wallet /><span>Kullanım</span></SidebarMenuButton></SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="group-data-[collapsible=icon]:hidden">
        <div className="flex items-baseline justify-between rounded-lg border bg-background px-3 py-2 text-xs">
          <span className="text-muted-foreground">Listelenen işlerin maliyeti</span>
          <span className="font-mono tabular-nums">{jobs ? money(total) : '…'}</span>
        </div>
        <p className="px-1 text-[11px] text-muted-foreground">Yeni iş <Kbd>⌘</Kbd><Kbd>⇧</Kbd><Kbd>O</Kbd></p>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
