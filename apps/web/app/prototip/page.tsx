'use client'
// İş görünümü prototipi (docs/design/DESIGN_BRIEF.md). Sunucuya bağlanmaz; örnek bir işi oynatır.
import { useEffect, useRef, useState } from 'react'
import { ArrowUp, AtSign, Moon, MoreHorizontal, PanelRight, RotateCcw, Slash, Square, Sun } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Kbd } from '@/components/ui/kbd'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import {
  AgentMessage, AppSidebar, ApprovalCard, DecisionRow, OutputPanel, PlanCard, StateBadge, StepGroup, UserMessage,
  type RunState,
} from './parts'
import { SCRIPT, SKILLS, money, plan as makePlan, type FeedItem, type Plan, type Step } from './scenario'

export default function Prototip() {
  const [feed, setFeed] = useState<FeedItem[]>([])
  const [plan, setPlan] = useState<Plan>([])
  const [cursor, setCursor] = useState(0)
  const [cost, setCost] = useState(0)
  const [state, setState] = useState<RunState>('running')
  const [version, setVersion] = useState<1 | 2 | null>(null)
  const [maxVersion, setMaxVersion] = useState<1 | 2 | null>(null)
  const [draft, setDraft] = useState('')
  const [tier, setTier] = useState('d')
  const [panelOpen, setPanelOpen] = useState(true)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [dark, setDark] = useState(false)
  const nextId = useRef(0)
  const bottom = useRef<HTMLDivElement>(null)

  const push = (s: Step) => setFeed((f) => [...f, { ...s, id: nextId.current++ } as FeedItem])
  const addCost = (n?: number) => { if (n) setCost((c) => c + n) }

  useEffect(() => { document.documentElement.classList.toggle('dark', dark) }, [dark])

  // Senaryoyu oynat; onay adımında durur.
  useEffect(() => {
    if (state !== 'running' || cursor >= SCRIPT.length) return
    const step = SCRIPT[cursor]!
    const t = setTimeout(() => {
      if (step.k === 'plan') setPlan(step.items)
      else push(step)
      if (step.k === 'say' || step.k === 'tool') addCost(step.cost)
      if (step.k === 'file') { setVersion(step.version); setMaxVersion(step.version) }
      if (step.k === 'approval') setState('approval')
      setCursor((c) => c + 1)
    }, cursor === 0 ? 250 : 1000)
    return () => clearTimeout(t)
  }, [cursor, state])

  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }) }, [feed.length])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && (state === 'running' || state === 'approval')) stop() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  function restart() {
    setFeed([]); setPlan([]); setCursor(0); setCost(0); setVersion(null); setMaxVersion(null); setState('running')
  }

  function stop() {
    setState('cancelled')
    setPlan((p) => p.map((x) => (x.status === 'in_progress' ? { ...x, status: 'pending' } : x)))
    push({ k: 'tool', icon: 'info', title: 'İş durduruldu', detail: 'Bekleyen onay reddedildi. Yazılan dosyalar duruyor.' })
  }

  function decide(approved: boolean) {
    setFeed((f) => f.map((x): FeedItem => (x.k === 'approval' && !x.decided ? { ...x, decided: approved ? 'approved' : 'rejected' } : x)))
    setPlan(makePlan(['completed', 'completed', 'completed', approved ? 'completed' : 'pending']))
    if (approved) push({ k: 'tool', icon: 'upload', title: 'Trendyol\'a yüklendi (prototipte gerçekleşmez)', tone: 'ok' })
    const text = approved
      ? 'Tamamlandı. listing.json v2 denetimden geçti ve yüklendi.\nAçık kalan: malzeme bilgisi varsayımdı, ürün sayfasında kontrol edin.'
      : 'Yükleme atlandı. listing.json v2 hazır; istediğinizde yüklemeyi yeniden isteyebilirsiniz.'
    push({ k: 'say', text, cost: 0.003 })
    addCost(0.003)
    setState('done')
  }

  function send(e?: React.FormEvent) {
    e?.preventDefault()
    const text = draft.trim()
    if (!text) return
    push({ k: 'user', text })
    setDraft('')
    if (state === 'done' || state === 'cancelled') {
      setState('running')
      setCursor(SCRIPT.length)
      setTimeout(() => {
        push({ k: 'say', text: 'Örnek yanıt: gerçek uygulamada iş aynı konuşmayla yeniden çalışır ve yeni bir sürüm yazar.', cost: 0.002 })
        addCost(0.002)
        setState('done')
      }, 800)
    } else {
      setTimeout(() => push({ k: 'tool', icon: 'info', title: 'Yönlendirme alındı', detail: 'Mesaj ajanın bir sonraki adımına eklendi.' }), 300)
    }
  }

  function openFile(v: 1 | 2) {
    setVersion(v)
    setPanelOpen(true)
    if (window.matchMedia('(max-width: 1023px)').matches) setSheetOpen(true)
  }

  const busy = state === 'running' || state === 'approval'
  const approvals = state === 'approval' ? 1 : 0
  const slash = draft.startsWith('/') && !draft.includes(' ') ? SKILLS.filter((s) => s.name.startsWith(draft.slice(1).toLowerCase())) : []

  // Art arda gelen araç ve dosya adımlarını tek grupta topla.
  const blocks: { key: number; node: React.ReactNode }[] = []
  for (let i = 0; i < feed.length; i++) {
    const it = feed[i]!
    if (it.k === 'tool' || it.k === 'file') {
      const group: FeedItem[] = []
      while (i < feed.length && (feed[i]!.k === 'tool' || feed[i]!.k === 'file')) group.push(feed[i++]!)
      i--
      blocks.push({ key: it.id, node: <StepGroup items={group} onOpenFile={openFile} /> })
    } else if (it.k === 'user') blocks.push({ key: it.id, node: <UserMessage text={it.text} /> })
    else if (it.k === 'say') blocks.push({ key: it.id, node: <AgentMessage text={it.text} cost={it.cost} /> })
    else if (it.k === 'approval') {
      blocks.push({ key: it.id, node: it.decided ? <DecisionRow approved={it.decided === 'approved'} /> : <ApprovalCard onDecide={decide} /> })
    }
  }

  return (
    <SidebarProvider>
      <AppSidebar state={state} approvals={approvals} />
      <SidebarInset className="h-svh overflow-hidden">
        {/* Üst çubuk */}
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
          <SidebarTrigger aria-label="Kenar çubuğunu aç/kapat" />
          <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
          <Breadcrumb className="min-w-0">
            <BreadcrumbList className="flex-nowrap">
              <BreadcrumbItem className="hidden md:inline-flex"><BreadcrumbLink href="#">İşler</BreadcrumbLink></BreadcrumbItem>
              <BreadcrumbSeparator className="hidden md:block" />
              <BreadcrumbItem><BreadcrumbPage className="truncate">Kupa listelemesi</BreadcrumbPage></BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
          <div className="ml-2 hidden sm:block"><StateBadge state={state} /></div>
          <div className="ml-auto flex items-center gap-1">
            <Badge variant="secondary" className="hidden font-normal text-muted-foreground md:inline-flex">Prototip · örnek veri</Badge>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="hidden px-2 font-mono text-sm tabular-nums sm:inline" aria-label={`Bu işin maliyeti ${money(cost)}`}>{money(cost)}</span>
              </TooltipTrigger>
              <TooltipContent>Bu işin şimdiye kadarki maliyeti</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-sm" onClick={() => setDark((d) => !d)} aria-label={dark ? 'Açık tema' : 'Koyu tema'}>
                  {dark ? <Sun /> : <Moon />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{dark ? 'Açık tema' : 'Koyu tema'}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-pressed={panelOpen}
                  onClick={() => (window.matchMedia('(max-width: 1023px)').matches ? setSheetOpen(true) : setPanelOpen((o) => !o))}
                  aria-label="Çıktı panelini aç/kapat">
                  <PanelRight />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Çıktı paneli</TooltipContent>
            </Tooltip>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="İş işlemleri"><MoreHorizontal /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={restart}><RotateCcw />Baştan oynat</DropdownMenuItem>
                <DropdownMenuItem>Farklı katmanla yeniden çalıştır</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem>Paylaş</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <div className="flex min-h-0 flex-1">
          {/* Konuşma */}
          <section className="flex min-w-0 flex-1 flex-col" aria-label="İş akışı">
            <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
              <div className="mx-auto grid w-full max-w-3xl grid-cols-[minmax(0,1fr)] gap-5 px-4 pt-6 pb-8 md:px-8">
                {plan.length > 0 && <PlanCard plan={plan} />}
                <div className="grid grid-cols-[minmax(0,1fr)] gap-5" aria-live="polite">
                  {blocks.map((b) => (
                    <div key={b.key} className="min-w-0 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-300">{b.node}</div>
                  ))}
                  {state === 'running' && (
                    <div className="ml-9 flex items-center gap-2 text-sm text-muted-foreground">
                      <span className="flex gap-1" aria-hidden>
                        <span className="size-1.5 rounded-full bg-muted-foreground/60 motion-safe:animate-bounce" />
                        <span className="size-1.5 rounded-full bg-muted-foreground/60 motion-safe:animate-bounce [animation-delay:120ms]" />
                        <span className="size-1.5 rounded-full bg-muted-foreground/60 motion-safe:animate-bounce [animation-delay:240ms]" />
                      </span>
                      Çalışıyor
                    </div>
                  )}
                </div>
                <div ref={bottom} />
              </div>
            </div>

            {/* Yazma alanı */}
            <div className="shrink-0 px-4 pb-4 md:px-8">
              <form onSubmit={send} className="relative mx-auto max-w-3xl">
                {slash.length > 0 && (
                  <div role="listbox" aria-label="Skill seç" className="absolute bottom-full mb-2 w-full overflow-hidden rounded-xl border bg-popover p-1 shadow-lg">
                    <div className="px-2 py-1.5 text-xs text-muted-foreground">Skill'ler</div>
                    {slash.map((s) => (
                      <button key={s.name} type="button" role="option" aria-selected={false} onClick={() => setDraft(`/${s.name} `)}
                        className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent">
                        <span className="font-mono">/{s.name}</span>
                        <span className="truncate text-muted-foreground">{s.desc}</span>
                      </button>
                    ))}
                  </div>
                )}
                <div className="rounded-2xl border bg-card shadow-sm transition-shadow focus-within:border-ring/60 focus-within:ring-[3px] focus-within:ring-ring/15">
                  <label htmlFor="composer" className="sr-only">Mesaj</label>
                  <Textarea
                    id="composer" value={draft} rows={2}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }}
                    placeholder={busy ? 'Yön verin: "başlıkta marka adı geçmesin"…' : 'Devam edin ya da düzeltme isteyin…'}
                    className="max-h-48 min-h-[52px] resize-none border-0 bg-transparent px-4 pt-3 text-[15px] shadow-none focus-visible:ring-0 dark:bg-transparent"
                  />
                  <div className="flex items-center gap-1 px-2 pb-2">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label="Skill ekle" onClick={() => setDraft('/')}><Slash /></Button>
                      </TooltipTrigger>
                      <TooltipContent>Skill seç <Kbd>/</Kbd></TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label="Dosya veya iş an" onClick={() => setDraft((d) => d + '@')}><AtSign /></Button>
                      </TooltipTrigger>
                      <TooltipContent>Dosya, proje veya önceki iş an <Kbd>@</Kbd></TooltipContent>
                    </Tooltip>
                    <Select value={tier} onValueChange={setTier}>
                      <SelectTrigger size="sm" className="h-8 gap-1 border-0 px-2 text-xs text-muted-foreground shadow-none hover:bg-accent" aria-label="Katman">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">Otomatik</SelectItem>
                        <SelectItem value="e">Ekonomik</SelectItem>
                        <SelectItem value="d">Dengeli</SelectItem>
                        <SelectItem value="g">Güçlü</SelectItem>
                      </SelectContent>
                    </Select>
                    <div className="ml-auto flex items-center gap-2">
                      {busy && (
                        <Button type="button" variant="outline" size="sm" onClick={stop} className="gap-1.5">
                          <Square className="size-3 fill-current" />Durdur<Kbd className="hidden sm:inline-flex">Esc</Kbd>
                        </Button>
                      )}
                      <Button type="submit" size="icon-sm" className="rounded-full" disabled={!draft.trim()} aria-label="Gönder">
                        <ArrowUp />
                      </Button>
                    </div>
                  </div>
                </div>
                <p className="mt-2 text-center text-xs text-muted-foreground">
                  Para harcayan, gönderen ve yayınlayan her adım onayınızı bekler.
                </p>
              </form>
            </div>
          </section>

          {/* Çıktı paneli: geniş ekranda yanda, dar ekranda çekmece */}
          <aside aria-label="Çıktı" className={cn('hidden w-[44%] max-w-2xl min-w-[380px] border-l bg-background lg:block', !panelOpen && 'lg:hidden')}>
            <OutputPanel version={version} maxVersion={maxVersion} onVersion={setVersion} />
          </aside>
          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-lg">
              <SheetHeader className="sr-only">
                <SheetTitle>Çıktı</SheetTitle>
                <SheetDescription>İşin ürettiği dosya ve denetim sonucu</SheetDescription>
              </SheetHeader>
              <OutputPanel version={version} maxVersion={maxVersion} onVersion={setVersion} inSheet />
            </SheetContent>
          </Sheet>
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
