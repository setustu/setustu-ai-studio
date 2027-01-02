'use client'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { BookOpenText, CalendarClock, Newspaper, MessageCircle, MessagesSquare, FolderKanban, Inbox, Languages, LayoutGrid, MoreHorizontal, Pencil, Plus, Search, Settings, Share2, Trash2, Wallet, X } from 'lucide-react'
import { api } from '@/lib/api'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { jobTitle, MESSENGER_NAME, type Job } from '@setustu/shared'
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarMenu,
  SidebarInput, SidebarMenuAction, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarRail, useSidebar,
} from '@/components/ui/sidebar'
import { SidebarResizeHandle } from './resize'
import { StatusDot } from './status'
import { UpdateReadyNotice } from './app-update'
import { BackupNotice } from './backup-status'
import { AppSwitch } from './app-switch'
import { useCanWork } from './use-can-work'

interface Props {
  jobs: Job[] | null
  activeId: string | null
  onSelect(id: string): void
  onNew(): void
  /** İş silindikten sonra (etkin işse sayfa yeni işe döner). */
  onDeleted?(id: string): void
  /** Ad değişince güncel iş. */
  onUpdated?(job: Job): void
  /** Bulunulan sayfa menüde işaretlenir. */
  current?: NavPage
}

export type NavPage = 'settings' | 'projects' | 'schedules' | 'social' | 'news' | 'blog' | 'catalog' | 'usage' | 'bilge'

const NAV: { id: NavPage | 'messenger'; href: string; label: string; icon: typeof Settings }[] = [
  { id: 'messenger', href: '/mesajlar', label: MESSENGER_NAME, icon: MessagesSquare },
  { id: 'projects', href: '/projeler', label: 'Projeler', icon: FolderKanban },
  { id: 'schedules', href: '/zamanlanmis', label: 'Zamanlanmış görevler', icon: CalendarClock },
  { id: 'social', href: '/sosyal-medya', label: 'Sosyal medya', icon: Share2 },
  { id: 'news', href: '/haber-akisi', label: 'Haber akışı', icon: Newspaper },
  { id: 'blog', href: '/blog-akisi', label: 'Blog akışı', icon: BookOpenText },
  { id: 'catalog', href: '/katalog', label: 'Skill kataloğu', icon: LayoutGrid },
  { id: 'usage', href: '/kullanim', label: 'Kullanım', icon: Wallet },
  { id: 'bilge', href: '/bilge', label: 'Bilge çeviri', icon: Languages },
]

export function AppSidebar({ jobs, activeId, onSelect, onNew, onDeleted, onUpdated, current }: Props) {
  const { state } = useSidebar()
  // Haber ve blog akışını, sosyal medyayı yalnız yönetici görür; giriş kapalıysa (yerel) tek kullanıcı yöneticidir.
  const canWork = useCanWork()
  const admin = canWork === true
  const newLabel = canWork === false ? 'Yeni sohbet' : 'Yeni iş'
  // Arama: başlıkta ve konuşma içeriğinde; yazmayı bırakınca sorgulanır.
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Job[] | null>(null)
  const [searchError, setSearchError] = useState(false)
  useEffect(() => {
    const q = query.trim()
    if (!q) { setFound(null); setSearchError(false); return }
    let live = true
    const t = setTimeout(() => {
      api.jobs(50, undefined, q).then((r) => { if (live) { setFound(r); setSearchError(false) } }).catch(() => { if (live) setSearchError(true) })
    }, 250)
    return () => { live = false; clearTimeout(t) }
  }, [query])
  // Silinenler hemen listeden düşer; liste yenilenene kadar gizli kalır.
  const [hidden, setHidden] = useState<Set<string>>(() => new Set())
  const [confirming, setConfirming] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  async function remove(id: string) {
    setDeleteError(null)
    try {
      await api.deleteJob(id)
      setHidden((h) => new Set(h).add(id))
      onDeleted?.(id)
    } catch { setDeleteError('İş silinemedi. Bağlantıyı denetleyip yeniden dene.') }
    setConfirming(null)
  }
  const searching = query.trim().length > 0
  // Yeniden adlandırma: kayıt gelene kadar yeni ad hemen görünür.
  const [editing, setEditing] = useState<string | null>(null)
  const editingRef = useRef<string | null>(null)
  const [renamed, setRenamed] = useState<Record<string, string | null>>({})
  async function rename(j: Job, value: string) {
    setEditing(null)
    editingRef.current = null
    const title = value.trim() || null
    if (title === (j.title ?? null) || (title && title === j.task && !j.title)) return
    setRenamed((r) => ({ ...r, [j.id]: title }))
    try {
      const updated = await api.updateJob(j.id, { title })
      onUpdated?.(updated)
      setDeleteError(null)
    } catch (e) {
      setRenamed((r) => { const { [j.id]: _, ...rest } = r; return rest })
      setDeleteError(`Ad değiştirilemedi: ${(e as Error).message}`)
    }
  }
  const nameOf = (j: Job) => (j.id in renamed ? renamed[j.id] || j.task : jobTitle(j))
  const list = (searching ? found : jobs)?.filter((j) => !hidden.has(j.id)) ?? null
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
        {/* Dar ekranda üst çubukta yer yok. */}
        <AppSwitch className="group-data-[collapsible=icon]:hidden lg:hidden" />
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip={`${newLabel} ${mac ? '(⌘⇧O)' : '(Ctrl+Shift+O)'}`} onClick={onNew} aria-keyshortcuts={mac ? 'Meta+Shift+O' : 'Control+Shift+O'}
              className="border bg-background shadow-xs hover:bg-accent">
              <Plus />
              <span>{newLabel}</span>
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
        <SidebarGroup className="shrink-0">
          <SidebarGroupLabel>Çalışma alanı</SidebarGroupLabel>
          <SidebarMenu>
            {NAV.filter((n) => (n.id !== 'news' && n.id !== 'blog' && n.id !== 'social') || admin).map((n) => (
              <SidebarMenuItem key={n.id}>
                <SidebarMenuButton asChild tooltip={n.label} isActive={current === n.id} {...(current === n.id ? { 'aria-current': 'page' as const } : {})}>
                  <Link href={n.href}><n.icon /><span>{n.label}</span></Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
        {/* Yalnız iş listesi kayar; menü, başlık ve arama yerinde kalır. Çok kısa ekranda bütün içerik kayar. */}
        <SidebarGroup className="min-h-48 flex-1">
          <SidebarGroupLabel>{searching ? 'Arama sonuçları' : 'Son işler'}</SidebarGroupLabel>
          <div role="search" className="relative mb-1 group-data-[collapsible=icon]:hidden">
            <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <SidebarInput
              type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="İşlerde ara" aria-label="İşlerde ara"
              onKeyDown={(e) => { if (e.key === 'Escape') setQuery('') }} className="h-8 pr-7 pl-7"
            />
            {searching && (
              <button type="button" onClick={() => setQuery('')} aria-label="Aramayı temizle"
                className="absolute top-1/2 right-1 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
                <X className="size-3.5" aria-hidden />
              </button>
            )}
          </div>
          <SidebarMenu aria-live={searching ? 'polite' : undefined} className="-mx-2 min-h-0 w-auto flex-1 overflow-y-auto overscroll-contain px-2 py-0.5">
            {list === null && !searchError && ['70%', '55%', '80%', '62%'].map((w) => (
              <SidebarMenuItem key={w}><div className="flex h-8 items-center gap-2 px-2" aria-hidden><Skeleton className="size-4 rounded-md" /><Skeleton className="h-4" style={{ width: w }} /></div></SidebarMenuItem>
            ))}
            {searchError && <p className="px-2 py-1 text-xs text-destructive group-data-[collapsible=icon]:hidden">Arama yapılamadı.</p>}
            {list?.length === 0 && (
              <p className="px-2 py-1 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">{searching ? 'Eşleşen iş yok.' : 'Henüz iş yok.'}</p>
            )}
            {list?.map((j) => (
              <SidebarMenuItem key={j.id}>
                {editing === j.id ? (
                  <RenameInput initial={nameOf(j)} onDone={(v) => void (v === null ? (setEditing(null), editingRef.current = null) : rename(j, v))} />
                ) : (
                <SidebarMenuButton isActive={j.id === activeId} tooltip={nameOf(j)} onClick={() => onSelect(j.id)}
                  onDoubleClick={() => { editingRef.current = j.id; setEditing(j.id) }} {...(j.id === activeId ? { 'aria-current': 'page' as const } : {})}>
                  <span className="flex size-4 items-center justify-center"><StatusDot status={j.status} /></span>
                  <span className="truncate">{nameOf(j)}</span>
                  {j.mode === 'chat' && <MessageCircle className="ml-auto size-3.5 shrink-0 text-muted-foreground group-hover/menu-item:hidden" aria-label="Sohbet" />}
                </SidebarMenuButton>
                )}
                {editing !== j.id && <DropdownMenu onOpenChange={(open) => { if (!open) setConfirming(null) }}>
                  <DropdownMenuTrigger asChild>
                    <SidebarMenuAction showOnHover aria-label={`${nameOf(j)}: işlemler`}><MoreHorizontal /></SidebarMenuAction>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent side="right" align="start" className="w-56" onCloseAutoFocus={(e) => { if (editingRef.current) e.preventDefault() }}>
                    {confirming !== j.id && (
                      <DropdownMenuItem onSelect={() => { editingRef.current = j.id; setEditing(j.id) }}><Pencil />Yeniden adlandır</DropdownMenuItem>
                    )}
                    {confirming === j.id ? (
                      <>
                        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Konuşma ve dosyaları kalıcı olarak silinir. Geri alınamaz.</DropdownMenuLabel>
                        <DropdownMenuItem variant="destructive" onSelect={() => void remove(j.id)}><Trash2 />Kalıcı olarak sil</DropdownMenuItem>
                      </>
                    ) : (
                      <DropdownMenuItem variant="destructive" onSelect={(e) => { e.preventDefault(); setConfirming(j.id) }}><Trash2 />İşi sil</DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>}
              </SidebarMenuItem>
            ))}
            {deleteError && <p role="alert" className="px-2 py-1 text-xs text-destructive group-data-[collapsible=icon]:hidden">{deleteError}</p>}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <BackupNotice />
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

/** Satır içi ad alanı: Enter ve odak kaybı kaydeder, Esc vazgeçer (null). */
function RenameInput({ initial, onDone }: { initial: string; onDone(value: string | null): void }) {
  const ref = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    el.select()
  }, [])
  const finish = (v: string | null) => { if (done.current) return; done.current = true; onDone(v) }
  return (
    <SidebarInput
      ref={ref} defaultValue={initial} maxLength={200} aria-label="İşin yeni adı"
      className="h-8"
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); finish(e.currentTarget.value) }
        if (e.key === 'Escape') { e.preventDefault(); finish(null) }
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  )
}
