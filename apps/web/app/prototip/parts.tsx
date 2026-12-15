'use client'
// İş görünümünün parçaları: kenar çubuğu, akış satırları, onay kartı, plan, çıktı paneli.
import { useState, type ReactNode } from 'react'
import {
  BookOpen, Check, CheckCircle2, ChevronRight, Circle, CircleDashed, FileJson, FolderKanban, Inbox, LayoutGrid,
  Loader2, MoreHorizontal, Plus, Search, ShieldAlert, ShieldCheck, Sparkles, Upload, Wallet, X,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Kbd } from '@/components/ui/kbd'
import { Progress } from '@/components/ui/progress'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarMenu,
  SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarRail,
} from '@/components/ui/sidebar'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { LISTING, money, type FeedItem, type Plan, type StepIcon } from './scenario'

export type RunState = 'running' | 'approval' | 'done' | 'cancelled'

export const STATE_LABEL: Record<RunState, string> = {
  running: 'Çalışıyor', approval: 'Onay bekliyor', done: 'Tamamlandı', cancelled: 'Durduruldu',
}

export function StateDot({ state, className }: { state: RunState | 'idle'; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-block size-2 shrink-0 rounded-full',
        state === 'running' && 'bg-info motion-safe:animate-pulse',
        state === 'approval' && 'bg-warning',
        state === 'done' && 'bg-success',
        (state === 'cancelled' || state === 'idle') && 'bg-muted-foreground/50',
        className,
      )}
    />
  )
}

export function StateBadge({ state }: { state: RunState }) {
  return (
    <Badge variant="outline" className="gap-1.5 font-normal">
      <StateDot state={state} />
      {STATE_LABEL[state]}
    </Badge>
  )
}

/* ---------- Kenar çubuğu ---------- */

export function AppSidebar({ state, approvals }: { state: RunState; approvals: number }) {
  const jobs: { name: string; state: RunState | 'idle'; active?: boolean }[] = [
    { name: 'Kupa listelemesi', state, active: true },
    { name: 'Kafe logosu', state: 'done' },
    { name: 'Mayıs sosyal medya takvimi', state: 'done' },
    { name: 'Q2 satış sunumu', state: 'cancelled' },
  ]
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent">
              <div className="flex aspect-square size-8 items-center justify-center rounded-md bg-primary text-sm font-semibold text-primary-foreground">S</div>
              <div className="grid flex-1 text-left leading-tight">
                <span className="truncate text-sm font-semibold">Setüstü AI Studio</span>
                <span className="truncate text-xs text-muted-foreground">E-ticaret projesi</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip="Yeni iş" className="border bg-background shadow-xs hover:bg-accent">
              <Plus />
              <span>Yeni iş</span>
              <Kbd className="ml-auto group-data-[collapsible=icon]:hidden">⌘N</Kbd>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip="Ara">
              <Search />
              <span>Ara</span>
              <Kbd className="ml-auto group-data-[collapsible=icon]:hidden">⌘K</Kbd>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip="Onaylar">
              <Inbox />
              <span>Onaylar</span>
            </SidebarMenuButton>
            {approvals > 0 && (
              <SidebarMenuBadge className="bg-warning text-white peer-hover/menu-button:text-white" aria-label={`${approvals} bekleyen onay`}>
                {approvals}
              </SidebarMenuBadge>
            )}
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Son işler</SidebarGroupLabel>
          <SidebarMenu>
            {jobs.map((j) => (
              <SidebarMenuItem key={j.name}>
                <SidebarMenuButton isActive={j.active} tooltip={j.name} {...(j.active ? { 'aria-current': 'page' as const } : {})}>
                  <span className="flex size-4 items-center justify-center"><StateDot state={j.state} /></span>
                  <span className="truncate">{j.name}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Çalışma alanı</SidebarGroupLabel>
          <SidebarMenu>
            <SidebarMenuItem><SidebarMenuButton tooltip="Projeler"><FolderKanban /><span>Projeler</span></SidebarMenuButton></SidebarMenuItem>
            <SidebarMenuItem><SidebarMenuButton tooltip="Skill kataloğu"><LayoutGrid /><span>Skill kataloğu</span></SidebarMenuButton></SidebarMenuItem>
            <SidebarMenuItem><SidebarMenuButton tooltip="Kullanım"><Wallet /><span>Kullanım</span></SidebarMenuButton></SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="group-data-[collapsible=icon]:hidden">
        <div className="rounded-lg border bg-background p-3">
          <div className="flex items-baseline justify-between text-xs">
            <span className="text-muted-foreground">Bu ay</span>
            <span className="font-mono tabular-nums">$4,82 / $50</span>
          </div>
          <Progress value={9.6} className="mt-2 h-1.5" aria-label="Aylık bütçe kullanımı" />
          <p className="mt-2 text-[11px] text-muted-foreground">Örnek veri</p>
        </div>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

/* ---------- Plan ---------- */

export function PlanCard({ plan }: { plan: Plan }) {
  const [open, setOpen] = useState(true)
  const done = plan.filter((p) => p.status === 'completed').length
  const current = plan.find((p) => p.status === 'in_progress')
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <Card className="gap-0 py-0 shadow-none">
        <CollapsibleTrigger className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <span className="text-sm font-medium">Plan</span>
          <span className="truncate text-sm text-muted-foreground">{current ? current.content : done === plan.length ? 'Tüm adımlar tamam' : 'Bekliyor'}</span>
          <span className="ml-auto font-mono text-xs tabular-nums text-muted-foreground">{done}/{plan.length}</span>
          <Progress value={(done / plan.length) * 100} className="h-1.5 w-16" aria-hidden />
          <ChevronRight className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-90')} aria-hidden />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ol className="grid gap-1.5 border-t px-4 py-3" aria-label={`Plan, ${done} / ${plan.length} tamam`}>
            {plan.map((p, i) => (
              <li key={i} className="flex items-center gap-2.5 text-sm">
                {p.status === 'completed' && <CheckCircle2 className="size-4 text-success" aria-label="tamam" />}
                {p.status === 'in_progress' && <Loader2 className="size-4 text-info motion-safe:animate-spin" aria-label="sürüyor" />}
                {p.status === 'pending' && <Circle className="size-4 text-muted-foreground/60" aria-label="bekliyor" />}
                <span className={cn(p.status === 'completed' && 'text-muted-foreground', p.status === 'in_progress' && 'font-medium')}>{p.content}</span>
              </li>
            ))}
          </ol>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  )
}

/* ---------- Akış satırları ---------- */

const ICONS: Record<StepIcon, typeof BookOpen> = { skill: BookOpen, check: ShieldCheck, upload: Upload, info: Sparkles }

export function UserMessage({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-2xl rounded-br-md bg-secondary px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap">{text}</div>
    </div>
  )
}

export function AgentMessage({ text, cost }: { text: string; cost: number }) {
  return (
    <div className="group flex gap-3">
      <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
        <Sparkles className="size-3.5" aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{text}</p>
        <span className="font-mono text-[11px] tabular-nums text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">{money(cost)}</span>
      </div>
    </div>
  )
}

/** Art arda gelen araç adımları tek bir çerçevede, satır satır. */
export function StepGroup({ items, onOpenFile }: { items: FeedItem[]; onOpenFile: (v: 1 | 2) => void }) {
  return (
    <div className="ml-9 divide-y overflow-hidden rounded-lg border bg-card text-sm">
      {items.map((it) => {
        if (it.k === 'file') {
          return (
            <button key={it.id} onClick={() => onOpenFile(it.version)}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-left outline-none hover:bg-accent/60 focus-visible:bg-accent">
              <FileJson className="size-4 text-muted-foreground" aria-hidden />
              <span>listing.json yazıldı</span>
              <Badge variant="secondary" className="font-mono text-[11px]">v{it.version}</Badge>
              <span className="ml-auto text-xs font-medium text-primary">Aç</span>
            </button>
          )
        }
        if (it.k !== 'tool') return null
        const Icon = it.tone === 'warn' ? ShieldAlert : ICONS[it.icon]
        return (
          <Collapsible key={it.id}>
            <CollapsibleTrigger className="group/step flex w-full items-center gap-2.5 px-3 py-2 text-left outline-none hover:bg-accent/60 focus-visible:bg-accent">
              <Icon className={cn('size-4 text-muted-foreground', it.tone === 'ok' && 'text-success', it.tone === 'warn' && 'text-warning')} aria-hidden />
              <span className="truncate">{it.title}</span>
              {it.cost ? <span className="ml-auto font-mono text-[11px] tabular-nums text-muted-foreground">{money(it.cost)}</span> : <span className="ml-auto" />}
              {it.detail && <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]/step:rotate-90" aria-hidden />}
            </CollapsibleTrigger>
            {it.detail && (
              <CollapsibleContent>
                <pre className="border-t bg-muted/40 px-3 py-2 pl-9 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{it.detail}</pre>
              </CollapsibleContent>
            )}
          </Collapsible>
        )
      })}
    </div>
  )
}

export function ApprovalCard({ onDecide }: { onDecide: (approved: boolean) => void }) {
  return (
    <Card role="group" aria-labelledby="ap-title" className="ml-9 gap-0 overflow-hidden border-warning/50 py-0 shadow-sm">
      <div className="flex items-center gap-2.5 border-b border-warning/30 bg-warning-soft px-4 py-2.5">
        <ShieldAlert className="size-4 text-warning" aria-hidden />
        <h3 id="ap-title" className="text-sm font-medium">Onayınız gerekiyor</h3>
        <span className="ml-auto text-xs text-muted-foreground">Geri alınamaz</span>
      </div>
      <div className="grid gap-4 px-4 py-4">
        <p className="text-[15px] font-medium">listing.json v2'yi Trendyol mağazasına yükle</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">Etki</dt><dd>1 ürün mağazada yayına girer</dd>
          <dt className="text-muted-foreground">Denetim</dt><dd className="flex items-center gap-1.5"><ShieldCheck className="size-3.5 text-success" aria-hidden />Geçti, 14 kural</dd>
          <dt className="text-muted-foreground">Geri alma</dt><dd>Yükleme geri alınamaz; ürün sonradan elle kaldırılabilir</dd>
        </dl>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => onDecide(true)}><Upload />Onayla ve yükle</Button>
          <Button variant="outline" onClick={() => onDecide(false)}>Reddet</Button>
          <span className="ml-auto text-xs text-muted-foreground">Karar iş kaydına yazılır</span>
        </div>
      </div>
    </Card>
  )
}

export function DecisionRow({ approved }: { approved: boolean }) {
  return (
    <div className="ml-9 flex items-center gap-2.5 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">
      {approved ? <Check className="size-4 text-success" aria-hidden /> : <X className="size-4" aria-hidden />}
      Trendyol'a yükleme {approved ? 'onaylandı' : 'reddedildi'}
    </div>
  )
}

/* ---------- Çıktı paneli ---------- */

export function OutputPanel({ version, maxVersion, onVersion, inSheet = false }: { version: 1 | 2 | null; maxVersion: 1 | 2 | null; onVersion: (v: 1 | 2) => void; inSheet?: boolean }) {
  if (!version || !maxVersion) {
    return (
      <div className="flex h-full flex-col gap-4 p-6">
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><CircleDashed className="size-4" aria-hidden />Çıktı bekleniyor</div>
        <div className="grid gap-3" aria-hidden>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-24 w-full" />
        </div>
        <p className="text-sm text-muted-foreground">Ajan bir dosya yazınca burada açılır; her yeni yazım ayrı bir sürüm olarak saklanır.</p>
      </div>
    )
  }
  const l = LISTING[version]
  const ok = l.check.tone === 'ok'
  const json = JSON.stringify({ title: l.title, price: { amount: 349, currency: 'TRY' }, volume_ml: 350, material: l.material || null, care: 'dishwasher_safe' }, null, 2)
  return (
    <div className="flex h-full flex-col">
      <div className={cn('flex h-12 shrink-0 items-center gap-2 border-b px-4', inSheet && 'pr-12')}>
        <FileJson className="size-4 text-muted-foreground" aria-hidden />
        <span className="font-mono text-sm font-medium">listing.json</span>
        <Select value={String(version)} onValueChange={(v) => onVersion(Number(v) as 1 | 2)}>
          <SelectTrigger size="sm" className="ml-1 h-7 w-auto gap-1 px-2 text-xs" aria-label="Sürüm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {([1, 2] as const).filter((v) => v <= maxVersion).map((v) => (
              <SelectItem key={v} value={String(v)}>Sürüm {v}{v === maxVersion ? ' · güncel' : ''}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="sm">Düzenle</Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Diğer işlemler"><MoreHorizontal /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem>İndir</DropdownMenuItem>
              <DropdownMenuItem>Kopyala</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem>Sürümleri karşılaştır</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="grid gap-5 p-5">
          <div role="status" className={cn('flex items-center gap-3 rounded-lg border px-4 py-3', ok ? 'border-success/30 bg-success-soft' : 'border-warning/40 bg-warning-soft')}>
            {ok ? <ShieldCheck className="size-5 text-success" aria-hidden /> : <ShieldAlert className="size-5 text-warning" aria-hidden />}
            <div className="grid">
              <span className="text-sm font-medium">{l.check.text}</span>
              <span className="text-xs text-muted-foreground">listing_check · sürüm {version} · {l.check.detail}</span>
            </div>
          </div>

          <Tabs defaultValue="preview">
            <TabsList>
              <TabsTrigger value="preview">Önizleme</TabsTrigger>
              <TabsTrigger value="json">JSON</TabsTrigger>
            </TabsList>
            <TabsContent value="preview" className="mt-3">
              <dl className="divide-y rounded-lg border">
                <Field label="Başlık" aside={<span className={cn('font-mono tabular-nums', l.title.length > 100 && 'text-warning')}>{l.title.length}/100</span>}>
                  <span className={cn(l.title.length > 100 && 'underline decoration-warning decoration-wavy underline-offset-4')}>{l.title}</span>
                </Field>
                <Field label="Fiyat"><span className="tabular-nums">349,00 ₺</span></Field>
                <Field label="Hacim">350 ml</Field>
                <Field label="Malzeme">{l.material || <span className="text-warning">Boş · zorunlu alan</span>}</Field>
                <Field label="Bakım">Bulaşık makinesinde yıkanabilir</Field>
                <Field label="Açıklama">Lale desenli seramik kupa; sabah kahvesi ve çay için 350 ml hacimde.</Field>
              </dl>
            </TabsContent>
            <TabsContent value="json" className="mt-3">
              <pre className="overflow-x-auto rounded-lg border bg-muted/40 p-4 font-mono text-xs leading-relaxed">{json}</pre>
            </TabsContent>
          </Tabs>
          <p className="text-xs text-muted-foreground">Örnek veri: ürün ve metin prototip için uydurulmuştur.</p>
        </div>
      </div>
    </div>
  )
}

function Field({ label, aside, children }: { label: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-1 px-4 py-3">
      <dt className="flex items-center justify-between text-xs text-muted-foreground">{label}{aside}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}
