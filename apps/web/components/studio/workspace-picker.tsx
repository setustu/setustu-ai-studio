'use client'
// Yeni iş için çalışma alanı seçimi: iş sunucudaki iş klasöründe ya da kullanıcının bilgisayarındaki bir
// klasörde yürür. Klasörler masaüstü uygulamasından eklenir; uygulama açıkken web'den de seçilebilir.
import { useCallback, useEffect, useState } from 'react'
import { Check, ChevronDown, Cloud, FolderOpen, FolderPlus, HardDrive, Trash2 } from 'lucide-react'
import type { Workspace } from '@setustu/shared'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { workspacesApi } from '@/lib/api'
import { desktopBridge, type BridgeStatus } from '@/lib/desktop'
import { cn } from '@/lib/utils'

const KEY = 'setustu-workspace'

/** Sunucunun bildiği alanlar ve bu bilgisayarın köprü durumu. */
export function useWorkspaces() {
  const [list, setList] = useState<Workspace[]>([])
  const [status, setStatus] = useState<BridgeStatus | null>(null)
  const [own, setOwn] = useState<Set<string>>(new Set())
  // Masaüstü köprüsü yalnız tarayıcıda okunur; sunucu çiziminde seçici görünmez (hydration uyuşmazlığı olmasın).
  const [mounted, setMounted] = useState(false)
  const refresh = useCallback(async () => {
    const ws = desktopBridge()?.workspaces
    const local = ws ? await ws.list() : null
    if (local) { setOwn(new Set(local.workspaces.map((w) => w.id))); setStatus(local.status) }
    try { setList(await workspacesApi.list()) } catch { /* sunucu eski sürüm ya da çevrimdışı */ }
  }, [])
  useEffect(() => {
    setMounted(true)
    const ws = desktopBridge()?.workspaces
    // Sayfa açıldıysa oturum vardır: köprü beklemeden bağlansın.
    void ws?.reconnect()
    void refresh()
    const off = ws?.onStatus((s) => { setStatus(s); if (s === 'online') void refresh() })
    const t = setInterval(() => void refresh(), 20_000)
    return () => { off?.(); clearInterval(t) }
  }, [refresh])
  return { list, status, own, refresh, mounted }
}

export function WorkspacePicker({ value, onChange, ws }: { value: string | null; onChange(id: string | null): void; ws: ReturnType<typeof useWorkspaces> }) {
  const { list, status, own, refresh, mounted } = ws
  const bridge = mounted ? desktopBridge()?.workspaces : undefined
  const selected = value ? list.find((w) => w.id === value) : undefined

  // Hatırlanan seçim artık yoksa (klasör kaldırıldı) sunucuya dön.
  useEffect(() => {
    if (value && list.length && !list.some((w) => w.id === value)) onChange(null)
  }, [value, list, onChange])

  if (!bridge && !list.length) return null

  async function add() {
    const w = await bridge?.add()
    if (!w) return
    // Sunucuya bildirim birkaç yüz ms sürer; liste gelince seçili olsun.
    setTimeout(() => void refresh(), 400)
    onChange(w.id)
  }

  async function remove(id: string) {
    await bridge?.remove(id)
    onChange(null)
    void refresh()
  }

  const label = selected ? selected.name : 'Sunucuda'
  const offline = selected && !selected.online
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn('inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border bg-background px-2.5 text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
          offline && 'border-warning text-warning')}
        aria-label={`Çalışma yeri: ${label}`}>
        {selected ? <HardDrive className="size-3.5 shrink-0 text-muted-foreground" aria-hidden /> : <Cloud className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
        <span className="text-muted-foreground">Çalışma yeri:</span>
        <span className="truncate">{label}</span>
        {offline && <span>(uygulama kapalı)</span>}
        <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80">
        <DropdownMenuItem onSelect={() => onChange(null)} className="items-start gap-2">
          <Cloud className="mt-0.5 size-4" aria-hidden />
          <span className="grid gap-0.5">
            <span>Sunucuda</span>
            <span className="text-xs text-muted-foreground">Ayrı iş klasörü; komutlar yalıtılmış ortamda.</span>
          </span>
          {!value && <Check className="ml-auto size-4" aria-hidden />}
        </DropdownMenuItem>
        {list.length > 0 && <DropdownMenuSeparator />}
        {list.length > 0 && <DropdownMenuLabel className="text-xs text-muted-foreground">Bilgisayardaki klasörler</DropdownMenuLabel>}
        {list.map((w) => (
          <DropdownMenuItem key={w.id} onSelect={() => onChange(w.id)} className="items-start gap-2" disabled={!w.online && !own.has(w.id)}>
            <HardDrive className="mt-0.5 size-4" aria-hidden />
            <span className="grid min-w-0 gap-0.5">
              <span className="truncate">{w.name}</span>
              <span className="truncate text-xs text-muted-foreground" title={w.path}>
                {own.has(w.id) ? 'Bu bilgisayar' : w.deviceName || 'Başka bilgisayar'} · {w.online ? w.path : 'uygulama kapalı'}
              </span>
            </span>
            {value === w.id && <Check className="ml-auto size-4 shrink-0" aria-hidden />}
          </DropdownMenuItem>
        ))}
        {bridge && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void add()} className="gap-2"><FolderPlus className="size-4" aria-hidden />Klasör ekle…</DropdownMenuItem>
            {selected && own.has(selected.id) && (
              <>
                <DropdownMenuItem onSelect={() => void bridge.reveal(selected.id)} className="gap-2"><FolderOpen className="size-4" aria-hidden />Klasörü aç</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void remove(selected.id)} className="gap-2 text-destructive focus:text-destructive">
                  <Trash2 className="size-4" aria-hidden />Listeden kaldır
                </DropdownMenuItem>
              </>
            )}
            {status && status !== 'online' && (
              <p className="px-2 py-1.5 text-xs text-muted-foreground" role="status">
                {status === 'signed-out' ? 'Uygulama sunucuya giriş yapamadı; sayfayı yenileyin.' : 'Sunucuyla bağlantı kuruluyor…'}
              </p>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function rememberedWorkspace(): string | null {
  return typeof window === 'undefined' ? null : localStorage.getItem(KEY)
}
export function rememberWorkspace(id: string | null): void {
  if (id) localStorage.setItem(KEY, id)
  else localStorage.removeItem(KEY)
}
