'use client'
// Canlı stüdyo: sunucu API'sine bağlı iş ekranı.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { Moon, MoreHorizontal, PanelRight, RefreshCw, ShieldCheck, Sun, Users, WifiOff } from 'lucide-react'
import { createClient, JobEvent, type FileEntry, type Job, type SkillSummary, type Tier } from '@setustu/shared'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Separator } from '@/components/ui/separator'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useIsMobile } from '@/hooks/use-mobile'
import { Composer } from './composer'
import { buildDistribution, deptName, Distribution } from './distribution'
import { Feed, PlanCard } from './feed'
import { EMPTY, lastScript, pendingApproval, reduce, totalCost, type JobView } from './job-view'
import { OutputPanel } from './output-panel'
import { AppSidebar } from './sidebar'
import { isBusy, money, StatusBadge } from './status'

const API = process.env.NEXT_PUBLIC_STUDIO_API ?? 'http://127.0.0.1:8787'
const api = createClient(API)
const EVENT_TYPES = JobEvent.options.map((o) => o.shape.type.value)
const TERMINAL = new Set(['done', 'failed', 'cancelled'])

type Action = { type: 'reset' } | { type: 'event'; e: JobEvent }

export function StudioApp() {
  const [jobs, setJobs] = useState<Job[] | null>(null)
  const [skills, setSkills] = useState<SkillSummary[]>([])
  const [offline, setOffline] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [task, setTask] = useState<string>('')
  const [view, dispatch] = useReducer((v: JobView, a: Action) => (a.type === 'reset' ? EMPTY : reduce(v, a.e)), EMPTY)
  const [files, setFiles] = useState<FileEntry[]>([])
  const [selected, setSelected] = useState<{ path: string; version: number } | null>(null)
  const [panel, setPanel] = useState<'output' | 'team'>('output')
  const [panelOpen, setPanelOpen] = useState(true)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [deciding, setDeciding] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [dark, setDark] = useState(false)
  const isMobile = useIsMobile()
  const source = useRef<EventSource | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const lastStatus = useRef<string | null>(null)
  useEffect(() => { lastStatus.current = view.status }, [view.status])

  const refreshJobs = useCallback(async () => {
    try {
      setJobs(await api.jobs(30))
      setOffline(false)
    } catch {
      setOffline(true)
      setJobs((j) => j ?? [])
    }
  }, [])

  // İlk yükleme: skill'ler, işler, adresteki iş.
  useEffect(() => {
    void refreshJobs()
    api.skills().then(setSkills).catch(() => setOffline(true))
    const id = new URLSearchParams(window.location.search).get('job')
    if (id) setActiveId(id)
    setDark(document.documentElement.classList.contains('dark'))
  }, [refreshJobs])

  // Kenar çubuğundaki durumlar için seyrek yenileme.
  useEffect(() => {
    const t = setInterval(() => void refreshJobs(), isBusy(view.status) ? 4000 : 15000)
    return () => clearInterval(t)
  }, [refreshJobs, view.status])

  const connect = useCallback((id: string) => {
    source.current?.close()
    const es = new EventSource(api.eventsUrl(id))
    source.current = es
    // Sunucu bağlanınca tüm geçmişi yeniden gönderir: görünüm sıfırdan kurulur.
    es.onopen = () => dispatch({ type: 'reset' })
    const onEvent = (m: MessageEvent<string>) => {
      // Sunucunun 'error' olayı EventSource'un bağlantı hatası olayıyla aynı adı taşır; verisiz olanı atla.
      if (typeof m.data !== 'string') return
      let data: unknown
      try { data = JSON.parse(m.data) } catch { return }
      const parsed = JobEvent.safeParse(data)
      if (parsed.success) dispatch({ type: 'event', e: parsed.data })
    }
    for (const t of EVENT_TYPES) es.addEventListener(t, onEvent as EventListener)
    es.onerror = () => {
      // Sunucu bitmiş işin akışını kapatır; yeniden bağlanıp geçmişi tekrar istemeyelim.
      if (es.readyState === EventSource.CLOSED || lastStatus.current === null || TERMINAL.has(lastStatus.current)) es.close()
    }
  }, [])

  // Etkin iş değişince: adres, görev metni, olay akışı.
  useEffect(() => {
    source.current?.close()
    dispatch({ type: 'reset' })
    setFiles([])
    setSelected(null)
    setNotice(null)
    const url = new URL(window.location.href)
    if (activeId) url.searchParams.set('job', activeId)
    else url.searchParams.delete('job')
    window.history.replaceState(null, '', url)
    if (!activeId) { setTask(''); return }
    api.job(activeId).then((j) => setTask(j.task)).catch(() => setNotice('İş bulunamadı ya da sunucuya ulaşılamıyor.'))
    connect(activeId)
    return () => source.current?.close()
  }, [activeId, connect])

  // Dosya olayı gelince çıktı listesini yenile ve son yazılanı aç.
  useEffect(() => {
    if (!activeId || !view.fileTick) return
    api.files(activeId).then(setFiles).catch(() => {})
    if (view.lastFile) setSelected(view.lastFile)
  }, [activeId, view.fileTick, view.lastFile])

  // Yeni öğe gelince yalnız dikey kaydır.
  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [view.feed.length, view.status])

  // Kısayollar: ⌘⇧O yeni iş.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); setActiveId(null) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const approval = pendingApproval(view)
  const cost = totalCost(view.runs)
  const running = view.status === 'running' || view.status === 'queued'
  const team = useMemo(() => buildDistribution(view.feed, skills).lanes, [view.feed, skills])
  const mode = !activeId ? 'new' : isBusy(view.status) ? 'steer' : 'continue'

  async function submit(text: string, opts: { tier: Tier; skill: string | null }): Promise<boolean> {
    setNotice(null)
    try {
      if (!activeId) {
        const job = await api.createJob({ task: text, tier: opts.tier, ...(opts.skill ? { skill: opts.skill } : {}) })
        setActiveId(job.id)
        void refreshJobs()
        return true
      }
      const r = await api.send(activeId, { content: text, ...(mode === 'continue' ? { tier: opts.tier } : {}) })
      if (r.mode === 'continued') connect(activeId)
      void refreshJobs()
      return true
    } catch (e) {
      setNotice(`Gönderilemedi: ${String(e)}`)
      return false
    }
  }

  async function stop() {
    if (!activeId) return
    try { await api.stop(activeId) } catch (e) { setNotice(`Durdurulamadı: ${String(e)}`) }
  }

  async function decide(id: string, approved: boolean) {
    setDeciding(true)
    try { await api.decide(id, { approved }) } catch (e) { setNotice(`Karar kaydedilemedi: ${String(e)}`) }
    setDeciding(false)
  }

  function openFile(path: string, version: number) {
    setSelected({ path, version })
    setPanel('output')
    if (isMobile) setSheetOpen(true)
    else setPanelOpen(true)
  }

  function toggleDark() {
    const next = !dark
    document.documentElement.classList.toggle('dark', next)
    setDark(next)
  }

  const side = (
    <Tabs value={panel} onValueChange={(v) => setPanel(v as 'output' | 'team')} className="flex h-full min-h-0 flex-col gap-0">
      <div className="flex h-12 shrink-0 items-center border-b px-3 pr-12 lg:pr-3">
        <TabsList>
          <TabsTrigger value="output">Çıktı{files.length > 0 && <Badge variant="secondary" className="ml-1 h-4 px-1 text-[10px]">{files.length}</Badge>}</TabsTrigger>
          <TabsTrigger value="team">İş dağılımı</TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="output" className="min-h-0 flex-1">
        <OutputPanel files={files} selected={selected} onSelect={(path, version) => setSelected({ path, version })}
          fileUrl={(p, v) => api.fileUrl(activeId ?? '', p, v)} script={lastScript(view)} />
      </TabsContent>
      <TabsContent value="team" className="min-h-0 flex-1 overflow-y-auto">
        <Distribution feed={view.feed} skills={skills} />
      </TabsContent>
    </Tabs>
  )

  return (
    <SidebarProvider>
      <AppSidebar jobs={jobs} activeId={activeId} onSelect={setActiveId} onNew={() => setActiveId(null)} />
      <SidebarInset className="h-svh overflow-hidden">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
          <SidebarTrigger aria-label="Kenar çubuğunu aç/kapat" />
          <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
          <h1 className="min-w-0 truncate text-sm font-medium">{activeId ? task || 'İş' : 'Yeni iş'}</h1>
          {view.status && <StatusBadge status={view.status} />}
          <div className="ml-auto flex items-center gap-1">
            {activeId && team.length > 1 && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2"
                    onClick={() => { setPanel('team'); if (isMobile) setSheetOpen(true); else setPanelOpen(true) }}>
                    <Users className="size-4" aria-hidden />
                    <span className="hidden text-xs sm:inline">{team.length} taraf</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{team.map((t) => t.label).join(' · ')}</TooltipContent>
              </Tooltip>
            )}
            {activeId && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="hidden px-2 font-mono text-xs tabular-nums text-muted-foreground sm:inline" tabIndex={0}>{money(cost)}</span>
                </TooltipTrigger>
                <TooltipContent>Bu işin model maliyeti{view.runs.length > 1 ? `, ${view.runs.length} çalıştırma` : ''}</TooltipContent>
              </Tooltip>
            )}
            <Button variant="ghost" size="icon" className="size-8" onClick={toggleDark} aria-label={dark ? 'Açık tema' : 'Koyu tema'}>
              {dark ? <Sun /> : <Moon />}
            </Button>
            <Button variant="ghost" size="icon" className="size-8" aria-label="Yan paneli aç/kapat" aria-pressed={isMobile ? sheetOpen : panelOpen}
              onClick={() => (isMobile ? setSheetOpen(true) : setPanelOpen((o) => !o))}>
              <PanelRight />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="size-8" aria-label="Diğer işlemler"><MoreHorizontal /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => activeId && connect(activeId)} disabled={!activeId}><RefreshCw />Akışı yeniden yükle</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setActiveId(null)}>Yeni iş</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {offline && (
          <div role="alert" className="flex items-center gap-2 border-b bg-warning-soft px-4 py-2 text-sm">
            <WifiOff className="size-4 shrink-0 text-warning" aria-hidden />
            <span className="min-w-0">Sunucuya ulaşılamıyor ({API}). Sunucu açılınca liste kendiliğinden yenilenir.</span>
          </div>
        )}

        <div className="flex min-h-0 flex-1">
          <section className="flex min-w-0 flex-1 flex-col" aria-label="İş akışı">
            <div ref={scroller} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
              {activeId ? (
                <div className="mx-auto grid w-full max-w-3xl grid-cols-[minmax(0,1fr)] gap-5 px-4 pt-6 pb-8 md:px-8">
                  {task && <div className="flex justify-end"><div className="max-w-[85%] rounded-2xl rounded-br-md bg-secondary px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap">{task}</div></div>}
                  {view.plan.length > 0 && <PlanCard plan={view.plan} />}
                  <Feed feed={dropFirstUser(view.feed, task)} onOpenFile={openFile} onDecide={(id, a) => void decide(id, a)} deciding={deciding} />
                  {running && !approval && (
                    <div className="flex items-center gap-2 pl-9 text-sm text-muted-foreground" role="status">
                      <span className="flex gap-1" aria-hidden>
                        {[0, 150, 300].map((d) => <span key={d} className="size-1.5 rounded-full bg-muted-foreground/60 motion-safe:animate-bounce" style={{ animationDelay: `${d}ms` }} />)}
                      </span>
                      Ajan çalışıyor
                    </div>
                  )}
                  {notice && <p role="alert" className="text-sm text-destructive">{notice}</p>}
                </div>
              ) : (
                <Welcome skills={skills} />
              )}
            </div>
            <div className="shrink-0 px-4 pb-3 md:px-8">
              <div className="mx-auto w-full max-w-3xl">
                {!activeId && notice && <p role="alert" className="mb-2 text-sm text-destructive">{notice}</p>}
                <Composer mode={mode} skills={skills} busy={offline || !!approval} canStop={running} onSubmit={submit} onStop={() => void stop()} />
                <p className="mt-2 flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
                  <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
                  {approval ? 'Ajan onayınızı bekliyor; yukarıdaki kartı yanıtlayın.' : 'Para harcayan, gönderen ve yayınlayan her adım onayınızı bekler.'}
                </p>
              </div>
            </div>
          </section>

          {!isMobile && panelOpen && activeId && (
            <aside className="hidden w-[42%] max-w-[640px] min-w-[360px] border-l lg:block" aria-label="Yan panel">{side}</aside>
          )}
        </div>
      </SidebarInset>

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-lg">
          <SheetHeader className="sr-only"><SheetTitle>Yan panel</SheetTitle><SheetDescription>Çıktılar ve iş dağılımı</SheetDescription></SheetHeader>
          {side}
        </SheetContent>
      </Sheet>
    </SidebarProvider>
  )
}

/** İlk kullanıcı mesajı görevin kendisidir; başlıkta ayrıca gösterildiği için akıştan düşülür. */
function dropFirstUser(feed: JobView['feed'], task: string) {
  const i = feed.findIndex((f) => f.k === 'user')
  if (i === -1 || feed[i]!.k !== 'user' || (feed[i] as { text: string }).text !== task) return feed
  return [...feed.slice(0, i), ...feed.slice(i + 1)]
}

function Welcome({ skills }: { skills: SkillSummary[] }) {
  const groups = [...new Set(skills.map((s) => s.group))]
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-[12vh] pb-8 md:px-8">
      <div className="grid gap-2">
        <h2 className="text-2xl font-semibold tracking-tight">Ne yaptırmak istersiniz?</h2>
        <p className="text-muted-foreground">
          Görevi yazın; ajan uygun departmanın skill'ini yükler, adımlarını gösterir ve geri alınamayan her işte size sorar.
        </p>
      </div>
      {groups.length > 0 && (
        <div className="grid gap-2">
          <span className="text-xs text-muted-foreground">Çalışabilen departmanlar · {skills.length} skill</span>
          <div className="flex flex-wrap gap-1.5">
            {groups.map((g) => (
              <Badge key={g} variant="outline" className="font-normal">
                {deptName(g)} <span className="text-muted-foreground">{skills.filter((s) => s.group === g).length}</span>
              </Badge>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
