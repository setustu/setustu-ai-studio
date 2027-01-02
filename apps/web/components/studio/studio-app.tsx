'use client'
import Link from 'next/link'
// Canlı stüdyo: sunucu API'sine bağlı iş ekranı.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { FileText, FolderKanban, Globe, HardDrive, Maximize2, Minimize2, Moon, MoreHorizontal, PanelRight, Plus, RefreshCw, ShieldCheck, Sun, TerminalSquare, Users, WifiOff, X } from 'lucide-react'
import { JobEvent, jobTitle, type FileEntry, type Job, type JobMode, type Permission, type Project, type SkillSummary, type Tier } from '@setustu/shared'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuShortcut, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Separator } from '@/components/ui/separator'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { SidebarInset, SidebarTrigger } from '@/components/ui/sidebar'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useIsMobile } from '@/hooks/use-mobile'
import { API, api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { setTheme } from '@/lib/theme'
import { BrowserPanel } from './browser-panel'
import { Composer } from './composer'
import { ModeSwitch } from './mode-switch'
import { useCanWork } from './use-can-work'
import { TerminalPanel } from './terminal-panel'
import { rememberedWorkspace, rememberWorkspace, useWorkspaces, WorkspacePicker } from './workspace-picker'
import { chipClass, ProjectPicker } from './project-picker'
import { desktopBridge } from '@/lib/desktop'
import { ChiefAvatar } from './chief'
import { chiefOf, deptName } from './departments'
import { buildDistribution, Distribution } from './distribution'
import { AgentMessage, Feed, PlanCard, UserMessage } from './feed'
import { EMPTY, lastScript, pendingApproval, reduce, type JobView } from './job-view'
import { OutputPanel } from './output-panel'
import { PANEL_WIDTH, ResizableSidebarProvider, ResizeHandle, useStoredWidth } from './resize'
import { permissionInfo } from './permission-select'
import { AppSwitch } from './app-switch'
import { AppSidebar } from './sidebar'
import { isBusy, StatusBadge } from './status'

const EVENT_TYPES = JobEvent.options.map((o) => o.shape.type.value)
const TERMINAL = new Set(['done', 'failed', 'cancelled'])

type Panel = 'output' | 'team' | 'browser' | 'terminal'
const PANES: { id: Panel; label: string; icon: typeof FileText; key: string }[] = [
  { id: 'output', label: 'Çıktı', icon: FileText, key: '1' },
  { id: 'team', label: 'İş dağılımı', icon: Users, key: '2' },
  { id: 'browser', label: 'Tarayıcı', icon: Globe, key: '3' },
  { id: 'terminal', label: 'Terminal', icon: TerminalSquare, key: '4' },
]
type Action = { type: 'reset' } | { type: 'event'; e: JobEvent }

export function StudioApp() {
  const [jobs, setJobs] = useState<Job[] | null>(null)
  const [skills, setSkills] = useState<SkillSummary[]>([])
  const [offline, setOffline] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [chosenMode, setSwitchTo] = useState<JobMode | null>(null)
  const [draft, setDraft] = useState<{ text: string; n: number } | undefined>()
  const editMessage = useCallback((text: string) => setDraft((d) => ({ text, n: (d?.n ?? 0) + 1 })), [])
  useEffect(() => setSwitchTo(null), [activeId])
  const [task, setTask] = useState<string>('')
  const [view, dispatch] = useReducer((v: JobView, a: Action) => (a.type === 'reset' ? EMPTY : reduce(v, a.e)), EMPTY)
  const [files, setFiles] = useState<FileEntry[]>([])
  const [selected, setSelected] = useState<{ path: string; version: number } | null>(null)
  const [panel, setPanel] = useState<Panel>('output')
  const [openPanes, setOpenPanes] = useState<Panel[]>(['output', 'team'])
  const [panelOpen, setPanelOpen] = useState(true)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [deciding, setDeciding] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [dark, setDark] = useState(false)
  const isMobile = useIsMobile()
  // Yeni iş için seçilen mod; son seçim hatırlanır.
  const [savedMode, setNewMode] = useState<JobMode>('work')
  // Üye yalnız sohbet açar; eski işini de sohbet olarak sürdürür.
  const canWork = useCanWork()
  const chatOnly = canWork === false
  // Sunucudaki tarayıcı da yalnız yöneticiye açıktır.
  const panes = canWork ? PANES : PANES.filter((p) => p.id !== 'browser')
  const newMode: JobMode = chatOnly ? 'chat' : savedMode
  useEffect(() => {
    const m = localStorage.getItem('setustu-mode')
    if (m === 'chat' || m === 'work') setNewMode(m)
  }, [])
  // Projeler ve adresten gelen ön seçimler (katalog: ?skill=&mode=, proje sayfası: ?project=).
  const [projects, setProjects] = useState<Project[]>([])
  const [newProject, setNewProject] = useState<string | null>(null)
  const [presetSkill, setPresetSkill] = useState<string | null>(null)
  const [newPermission, setNewPermission] = useState<Permission>('auto')
  // Yeni işin çalışma yeri: sunucu (null) ya da bilgisayardaki bir klasör; son seçim hatırlanır.
  const workspaces = useWorkspaces()
  const [newWorkspace, setNewWorkspaceState] = useState<string | null>(null)
  useEffect(() => setNewWorkspaceState(rememberedWorkspace()), [])
  const setNewWorkspace = useCallback((id: string | null) => { setNewWorkspaceState(id); rememberWorkspace(id) }, [])
  // Masaüstünde terminal sekmesi baştan açık durur (kendi kabuğunu açmak için).
  useEffect(() => { if (desktopBridge()?.terminal) setOpenPanes((o) => (o.includes('terminal') ? o : [...o, 'terminal'])) }, [])
  useEffect(() => {
    const p = localStorage.getItem('setustu-permission')
    if (p === 'ask' || p === 'auto' || p === 'full') setNewPermission(p)
  }, [])
  const chooseMode = useCallback((m: JobMode) => { setNewMode(m); localStorage.setItem('setustu-mode', m) }, [])
  const panelWidth = useStoredWidth(PANEL_WIDTH)
  // Geniş panel: sohbet gizlenir, panel tüm ana alanı kaplar (sayfayı gerçek boyutunda görmek için).
  const [panelWide, setPanelWide] = useState(false)
  // Panel, ana alanın en çok %75'ini kaplar (sohbete en az %25 kalır).
  const panelLimit = useCallback(() => {
    const gap = document.querySelector('[data-slot="sidebar-gap"]')?.getBoundingClientRect().width ?? 0
    return Math.floor((window.innerWidth - gap) * 0.75)
  }, [])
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
    api.projects().then(setProjects).catch(() => {})
    const params = new URLSearchParams(window.location.search)
    const id = params.get('job')
    if (id) setActiveId(id)
    const m = params.get('mode')
    // Saklanan son seçimin de üstüne yazar (yükleme etkisi sonra çalışsa da aynı değeri okur).
    if (m === 'chat' || m === 'work') chooseMode(m)
    if (params.get('skill')) setPresetSkill(params.get('skill'))
    if (params.get('project')) setNewProject(params.get('project'))
    // Ön seçimler bir kez uygulanır; adreste kalmaz.
    if (m || params.has('skill') || params.has('project')) {
      const url = new URL(window.location.href)
      for (const k of ['mode', 'skill', 'project']) url.searchParams.delete(k)
      window.history.replaceState(null, '', url)
    }
    setDark(document.documentElement.classList.contains('dark'))
  }, [refreshJobs, chooseMode])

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
    es.onerror = (ev) => {
      // Sunucunun 'error' adlı olayı da buraya düşer: veri taşıyorsa bağlantı hatası değildir.
      // (Hızlı başarısız olan işte bu, durum gelmeden akışı kapatıp işi "Çalışıyor"da bırakıyordu.)
      if ((ev as MessageEvent).data !== undefined) return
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
    api.job(activeId).then((j) => setTask(j.task)).catch((e) => {
      // Sunucu yeniden başlayınca bellekteki iş silinmiş olabilir: yeni işe dön, nedenini söyle.
      if (/: 404$/.test(String(e))) {
        setJobs((list) => list?.filter((j) => j.id !== activeId) ?? list)
        setActiveId(null)
        setNotice('Bu iş artık sunucuda yok (sunucu yeniden başlamış olabilir). Yeni bir iş başlatabilirsin.')
      } else setNotice('Sunucuya ulaşılamıyor.')
    })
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

  // Yanıt akarken: kullanıcı alttaysa alta yapışık kal (yukarı kaydırdıysa dokunma).
  useEffect(() => {
    const el = scroller.current
    if (el && view.draft && el.scrollHeight - el.scrollTop - el.clientHeight < 160) el.scrollTop = el.scrollHeight
  }, [view.draft])

  /** Paneli açar (yoksa sekme ekler) ve öne getirir. */
  const showPane = useCallback((p: Panel) => {
    setOpenPanes((o) => (o.includes(p) ? o : [...o, p]))
    setPanel(p)
    if (isMobile) setSheetOpen(true)
    else setPanelOpen(true)
  }, [isMobile])

  // Tarayıcı oturumu: açık işte işin oturumu (ajan oradan çalışır), yoksa kullanıcının kendisi.
  const ownSid = useRef('')
  if (!ownSid.current && typeof crypto !== 'undefined') ownSid.current = crypto.randomUUID()
  const browserSid = activeId ? `job-${activeId}` : ownSid.current
  const agentBrowsing = view.feed.some((it) => it.k === 'tool' && it.tool.startsWith('browser_'))
  // Ajan bu işte tarayıcıyı ilk kez kullanınca Tarayıcı sekmesi açılır ve öne gelir.
  const browsingShown = useRef<string | null>(null)
  useEffect(() => {
    if (!canWork || !agentBrowsing || !activeId || browsingShown.current === activeId) return
    browsingShown.current = activeId
    setOpenPanes((o) => (o.includes('browser') ? o : [...o, 'browser']))
    showPane('browser')
  }, [canWork, agentBrowsing, activeId, showPane])

  // Ajan tarayıcıyı ya da terminali kullanınca ilgili sekme eklenir (öne alınmaz).
  useEffect(() => {
    const add: Panel[] = []
    if (canWork && view.visits.length) add.push('browser')
    if (view.commands.length) add.push('terminal')
    if (add.length) setOpenPanes((o) => (add.every((a) => o.includes(a)) ? o : [...o, ...add.filter((a) => !o.includes(a))]))
  }, [canWork, view.visits.length, view.commands.length])

  // Kısayollar (⌘⇧O yeni iş kenar çubuğunda, her sayfada çalışır).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // ⌥1–4: panel aç. Tuş yerleşiminden bağımsız olsun diye fiziksel tuş kodu okunur.
      if (e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
        const pane = panes.find((p) => e.code === `Digit${p.key}`)
        if (pane) { e.preventDefault(); showPane(pane.id) }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showPane, panes])

  const approval = pendingApproval(view)
  const running = view.status === 'running' || view.status === 'queued'
  const team = useMemo(() => buildDistribution(view.feed, skills).lanes, [view.feed, skills])
  const mode = !activeId ? 'new' : isBusy(view.status) ? 'steer' : 'continue'
  const jobMode: JobMode = jobs?.find((j) => j.id === activeId)?.mode ?? 'work'
  const switchTo: JobMode | null = chatOnly && !running ? 'chat' : chosenMode
  // Açık işte seçilen mod bir sonraki mesajla sunucuya gider; konuşma geçmişi korunur.
  const activeMode: JobMode = activeId ? (switchTo ?? jobMode) : newMode
  const isChat = activeMode === 'chat'
  const activeJob = activeId ? jobs?.find((j) => j.id === activeId) : undefined
  const activePermission: Permission = activeJob?.permission ?? newPermission
  // Açık işte düzey hemen sunucuya yazılır (çalışan işin sonraki adımı yeni düzeyle değerlendirilir);
  // yeni işte bir sonraki iş için hatırlanır.
  async function changePermission(p: Permission) {
    setNewPermission(p)
    localStorage.setItem('setustu-permission', p)
    if (!activeJob) return
    setJobs((list) => list?.map((j) => (j.id === activeJob.id ? { ...j, permission: p } : j)) ?? list)
    try { await api.setPermission(activeJob.id, p) } catch { setNotice('Yetki düzeyi değiştirilemedi.') }
  }
  const activeProject = activeJob?.projectId ? projects.find((p) => p.id === activeJob.projectId) : undefined
  // Panelde gösterilen çalışma yeri: açık işte işin klasörü, yeni işte seçilen klasör.
  const shownWorkspaceId = activeJob ? activeJob.workspaceId ?? null : newMode === 'work' ? newWorkspace : null
  const shownWorkspace = shownWorkspaceId ? workspaces.list.find((w) => w.id === shownWorkspaceId) ?? null : null

  const attachmentUrl = (p: string, v: number) => api.fileUrl(activeId ?? '', p, v)

  async function submit(text: string, opts: { tier: Tier; model: string | null; skill: string | null; attachments: string[] }): Promise<boolean> {
    const att = opts.attachments.length ? { attachments: opts.attachments } : {}
    setNotice(null)
    try {
      if (!activeId) {
        const job = await api.createJob({ task: text, tier: opts.tier, ...(opts.model ? { model: opts.model } : {}), mode: newMode, permission: newPermission, ...(opts.skill ? { skill: opts.skill } : {}), ...(newProject ? { projectId: newProject } : {}), ...(newWorkspace && newMode === 'work' ? { workspaceId: newWorkspace } : {}), ...att })
        setJobs((list) => [job, ...(list ?? []).filter((j) => j.id !== job.id)])
        setActiveId(job.id)
        void refreshJobs()
        return true
      }
      // Sürdürürken seçilen katman/model işe kaydedilir; sonraki çalıştırmalar da onunla gider.
      if (mode === 'continue' && activeJob && (activeJob.tier !== opts.tier || (activeJob.model ?? null) !== opts.model)) {
        const updated = await api.updateJob(activeJob.id, { tier: opts.tier, model: opts.model })
        setJobs((list) => list?.map((j) => (j.id === updated.id ? updated : j)) ?? list)
      }
      const changeMode = mode === 'continue' && switchTo && switchTo !== jobMode ? switchTo : undefined
      const r = await api.send(activeId, { content: text, ...att, ...(mode === 'continue' ? { tier: opts.tier } : {}), ...(changeMode ? { mode: changeMode } : {}) })
      if (changeMode) {
        const id = activeId
        setJobs((list) => list?.map((j) => (j.id === id ? { ...j, mode: changeMode } : j)) ?? list)
        setSwitchTo(null)
      }
      if (r.mode === 'continued') connect(activeId)
      void refreshJobs()
      return true
    } catch (e) {
      setNotice(`Gönderilemedi: ${(e as Error).message}`)
      return false
    }
  }

  async function stop() {
    if (!activeId) return
    try { await api.stop(activeId) } catch (e) { setNotice(`Durdurulamadı: ${String(e)}`) }
  }

  async function decide(id: string, approved: boolean) {
    setDeciding(true)
    try { await api.decide(id, { approved }) } catch (e) { setNotice(`Karar kaydedilemedi: ${(e as Error).message}`) }
    setDeciding(false)
  }

  function closePane(p: Panel) {
    const rest = openPanes.filter((x) => x !== p)
    if (!rest.length) {
      setPanelOpen(false)
      setSheetOpen(false)
      setOpenPanes(['output'])
      setPanel('output')
      return
    }
    setOpenPanes(rest)
    if (panel === p) setPanel(rest[Math.max(0, openPanes.indexOf(p) - 1)]!)
  }

  function openFile(path: string, version: number) {
    setSelected({ path, version })
    showPane('output')
  }

  function toggleDark() {
    setDark(setTheme(dark ? 'light' : 'dark'))
  }

  const wide = panelWide && panelOpen && !isMobile

  // Sekme sırası: sürükle bırak ya da ⌘⇧←/→ ile değişir.
  const [dragging, setDragging] = useState<Panel | null>(null)
  const [dropAt, setDropAt] = useState<{ id: Panel; after: boolean } | null>(null)
  const movePane = (from: Panel, to: Panel, after: boolean) => {
    if (from === to) return
    setOpenPanes((o) => {
      const rest = o.filter((p) => p !== from)
      const i = rest.indexOf(to)
      if (i < 0) return o
      rest.splice(after ? i + 1 : i, 0, from)
      return rest
    })
  }
  const shiftPane = (id: Panel, dir: -1 | 1) => {
    const i = openPanes.indexOf(id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= openPanes.length) return
    movePane(id, openPanes[j]!, dir === 1)
  }
  const counts: Record<Panel, number> = { output: files.length, team: activeId && team.length > 1 ? team.length : 0, browser: view.visits.length, terminal: view.commands.length }

  const side = (
    <Tabs value={panel} onValueChange={(v) => setPanel(v as Panel)} className="flex h-full min-h-0 flex-col gap-0">
      <div className="flex h-12 shrink-0 items-center gap-1 border-b px-2 pr-12 lg:pr-2">
        <div role="tablist" aria-label="Açık paneller" className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {openPanes.map((id) => {
            const meta = PANES.find((p) => p.id === id)!
            const selected = panel === id
            return (
              <div key={id}
                draggable
                onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-setustu-pane', id); setDragging(id) }}
                onDragOver={(e) => {
                  if (!dragging) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  const r = e.currentTarget.getBoundingClientRect()
                  const after = e.clientX > r.left + r.width / 2
                  setDropAt((d) => (d?.id === id && d.after === after ? d : { id, after }))
                }}
                onDrop={(e) => { e.preventDefault(); if (dragging && dropAt) movePane(dragging, dropAt.id, dropAt.after); setDragging(null); setDropAt(null) }}
                onDragEnd={() => { setDragging(null); setDropAt(null) }}
                className={cn(
                  'group/tab relative flex h-8 shrink-0 cursor-grab items-center rounded-md text-sm active:cursor-grabbing',
                  selected ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60',
                  dragging === id && 'opacity-50',
                )}>
                {dropAt?.id === id && dragging && dragging !== id && (
                  <span aria-hidden className={cn('absolute inset-y-1 w-0.5 rounded-full bg-primary', dropAt.after ? '-right-[3px]' : '-left-[3px]')} />
                )}
                <button
                  type="button" role="tab" aria-selected={selected} aria-controls={`pane-${id}`} id={`tab-${id}`}
                  aria-keyshortcuts="Meta+Shift+ArrowLeft Meta+Shift+ArrowRight"
                  title="Sürükleyerek ya da ⌘⇧← / ⌘⇧→ ile taşıyın"
                  onClick={() => setPanel(id)}
                  onKeyDown={(e) => {
                    if (!(e.metaKey || e.ctrlKey) || !e.shiftKey) return
                    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                      e.preventDefault()
                      shiftPane(id, e.key === 'ArrowLeft' ? -1 : 1)
                      requestAnimationFrame(() => document.getElementById(`tab-${id}`)?.focus())
                    }
                  }}
                  className="flex h-full items-center gap-1.5 rounded-md pr-1 pl-2.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <meta.icon className="size-3.5" aria-hidden />
                  {meta.label}
                  {counts[id] > 0 && <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{counts[id]}</span>}
                </button>
                <button
                  type="button" onClick={() => closePane(id)} aria-label={`${meta.label} panelini kapat`}
                  className={cn('mr-1 flex size-5 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-background hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50', !selected && 'opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100')}
                >
                  <X className="size-3" aria-hidden />
                </button>
              </div>
            )
          })}
        </div>
        {!isMobile && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" className="hidden size-8 shrink-0 lg:inline-flex" aria-pressed={panelWide}
                aria-label={panelWide ? 'Paneli daralt' : 'Paneli genişlet'} onClick={() => setPanelWide((w) => !w)}>
                {panelWide ? <Minimize2 /> : <Maximize2 />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{panelWide ? 'Paneli daralt, sohbeti göster' : 'Paneli genişlet'}</TooltipContent>
          </Tooltip>
        )}
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label="Panel ekle"><Plus /></Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>Panel ekle</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end" className="w-60">
            {panes.map((p) => (
              <DropdownMenuItem key={p.id} onSelect={() => showPane(p.id)} className="gap-2.5">
                <p.icon className="size-4" aria-hidden />
                <span className="flex-1">{p.label}</span>
                {counts[p.id] > 0 && <span className="font-mono text-[11px] tabular-nums text-success">+{counts[p.id]}</span>}
                <DropdownMenuShortcut>⌥{p.key}</DropdownMenuShortcut>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {openPanes.includes('output') && (
        <TabsContent value="output" id="pane-output" aria-labelledby="tab-output" className="min-h-0 flex-1">
          <OutputPanel files={files} selected={selected} onSelect={(path, version) => setSelected({ path, version })}
            fileUrl={(p, v) => api.fileUrl(activeId ?? '', p, v)} script={lastScript(view)} />
        </TabsContent>
      )}
      {openPanes.includes('team') && (
        <TabsContent value="team" id="pane-team" aria-labelledby="tab-team" className="min-h-0 flex-1 overflow-y-auto">
          <Distribution feed={view.feed} skills={skills} />
        </TabsContent>
      )}
      {openPanes.includes('browser') && (
        <TabsContent value="browser" id="pane-browser" aria-labelledby="tab-browser" className="min-h-0 flex-1">
          <BrowserPanel key={browserSid} sid={browserSid} visits={view.visits} agentActive={running && agentBrowsing} />
        </TabsContent>
      )}
      {openPanes.includes('terminal') && (
        <TabsContent value="terminal" id="pane-terminal" aria-labelledby="tab-terminal" className="min-h-0 flex-1">
          <TerminalPanel commands={view.commands} running={isBusy(view.status)} workspace={shownWorkspace} />
        </TabsContent>
      )}
    </Tabs>
  )

  return (
    <ResizableSidebarProvider>
      <AppSidebar jobs={jobs} activeId={activeId} onSelect={setActiveId} onNew={() => setActiveId(null)} onDeleted={(id) => { if (id === activeId) setActiveId(null); void refreshJobs() }}
        onUpdated={(job) => setJobs((list) => list?.map((j) => (j.id === job.id ? job : j)) ?? list)} />
      <SidebarInset className="h-svh overflow-hidden">
        <header className="relative flex h-12 shrink-0 items-center gap-2 border-b px-3">
          <SidebarTrigger aria-label="Kenar çubuğunu aç/kapat" />
          <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
          <AppSwitch className="hidden shrink-0 lg:block" />
          <h1 className={cn('min-w-0 truncate text-sm font-medium', !activeId && 'max-md:sr-only')}>{activeId ? (activeJob ? jobTitle(activeJob) : task) || 'İş' : chatOnly ? 'Yeni sohbet' : 'Yeni iş'}</h1>
          {activeId
            ? <>
                <ModeSwitch value={activeMode} onChange={running || chatOnly ? undefined : (m) => setSwitchTo(m === jobMode ? null : m)} />
                {activeProject && (
                  <Link href={`/projeler?id=${activeProject.id}`} className="hidden h-6 max-w-40 shrink-0 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground sm:inline-flex">
                    <FolderKanban className="size-3.5 shrink-0" aria-hidden /><span className="truncate">{activeProject.name}</span>
                  </Link>
                )}
              </>
            : <ModeSwitch value={newMode} onChange={chatOnly ? undefined : chooseMode} className="md:absolute md:left-1/2 md:-translate-x-1/2" />}
          {view.status && <StatusBadge status={view.status} />}
          <div className="ml-auto flex items-center gap-1">
            {activeId && !isChat && team.length > 1 && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2"
                    onClick={() => showPane('team')}>
                    <Users className="size-4" aria-hidden />
                    <span className="hidden text-xs sm:inline">{team.length} taraf</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{team.map((t) => t.label).join(' · ')}</TooltipContent>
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
                <DropdownMenuItem onSelect={() => setActiveId(null)}>{chatOnly ? 'Yeni sohbet' : 'Yeni iş'}</DropdownMenuItem>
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
          <section className={cn('flex min-w-0 flex-1 flex-col', wide && 'lg:hidden')} aria-label="İş akışı">
            <div ref={scroller} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
              {activeId ? (
                <div className="mx-auto grid w-full max-w-3xl grid-cols-[minmax(0,1fr)] gap-5 px-4 pt-6 pb-8 md:px-8">
                  {task && <UserMessage text={task} onEdit={editMessage} {...(firstAt(view.feed, task) ? { at: firstAt(view.feed, task)! } : {})} {...(firstAttachments(view.feed, task) ? { attachments: firstAttachments(view.feed, task)! } : {})} onOpenFile={openFile} fileUrl={attachmentUrl} />}
                  {view.plan.length > 0 && <PlanCard plan={view.plan} />}
                  <Feed feed={dropFirstUser(view.feed, task)} onEdit={editMessage} onOpenFile={openFile} fileUrl={attachmentUrl} onDecide={(id, a) => void decide(id, a)} deciding={deciding} />
                  {view.draft && <div aria-live="off"><AgentMessage text={view.draft} streaming /></div>}
                  {running && !approval && !view.draft && (
                    <div className="flex items-center gap-2 pl-9 text-sm text-muted-foreground" role="status">
                      <span className="flex gap-1" aria-hidden>
                        {[0, 150, 300].map((d) => <span key={d} className="size-1.5 rounded-full bg-muted-foreground/60 motion-safe:animate-bounce" style={{ animationDelay: `${d}ms` }} />)}
                      </span>
                      {isChat ? 'Yanıt yazılıyor' : 'Ajan çalışıyor'}
                    </div>
                  )}
                  {notice && <p role="alert" className="text-sm text-destructive">{notice}</p>}
                </div>
              ) : (
                <Welcome skills={skills} mode={newMode} chatOnly={chatOnly} />
              )}
            </div>
            <div className="shrink-0 px-4 pb-3 md:px-8">
              <div className="mx-auto w-full max-w-3xl">
                {!activeId && notice && <p role="alert" className="mb-2 text-sm text-destructive">{notice}</p>}
                <Composer draft={draft} mode={mode} kind={activeMode} initialSkill={presetSkill} skills={skills} busy={offline || !!approval} canStop={running} onSubmit={submit} onStop={() => void stop()}
                  permission={activePermission} onPermission={(p) => void changePermission(p)}
                  {...(activeJob ? { current: { id: activeJob.id, tier: activeJob.tier, model: activeJob.model ?? null } } : {})} />
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
                  {/* Yeni işte seçilir; açık işte yalnız gösterilir (iş başladıktan sonra yeri ve projesi değişmez). */}
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    {!activeId ? (
                      <>
                        {!isChat && <WorkspacePicker value={newWorkspace} onChange={setNewWorkspace} ws={workspaces} />}
                        <ProjectPicker value={newProject} onChange={setNewProject} projects={projects} />
                      </>
                    ) : (
                      <>
                        {shownWorkspace && (
                          <span className={chipClass} title={shownWorkspace.path}>
                            <HardDrive className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                            <span className="text-muted-foreground">Çalışma yeri:</span><span className="truncate">{shownWorkspace.name}</span>
                            {!shownWorkspace.online && <span className="text-warning">(uygulama kapalı)</span>}
                          </span>
                        )}
                        {activeProject && (
                          <span className={chipClass}>
                            <FolderKanban className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                            <span className="text-muted-foreground">Proje:</span><span className="truncate">{activeProject.name}</span>
                          </span>
                        )}
                      </>
                    )}
                  </div>
                  <p className="ml-auto flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                    <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
                    {approval ? 'Ajan onayınızı bekliyor; yukarıdaki kartı yanıtlayın.'
                      : isChat ? (chatOnly ? 'Sohbette model araç kullanmaz.' : 'Sohbette model araç kullanmaz; dosya, web ve komut için İş modunu seçin.')
                      : permissionInfo(activePermission).note}
                  </p>
                </div>
              </div>
            </div>
          </section>

          {!isMobile && panelOpen && (
            <aside
              className={cn('relative hidden shrink-0 border-l lg:block', wide ? 'min-w-0 flex-1' : 'max-w-[75%]')}
              style={wide ? undefined : { width: panelWidth.width }}
              aria-label="Yan panel"
            >
              {!wide && <ResizeHandle spec={PANEL_WIDTH} {...panelWidth} edge="start" label="Yan panel genişliği" limit={panelLimit} />}
              {side}
            </aside>
          )}
        </div>
      </SidebarInset>

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-lg">
          <SheetHeader className="sr-only"><SheetTitle>Yan panel</SheetTitle><SheetDescription>Çıktılar ve iş dağılımı</SheetDescription></SheetHeader>
          {side}
        </SheetContent>
      </Sheet>
    </ResizableSidebarProvider>
  )
}

function firstAt(feed: JobView['feed'], task: string): string | undefined {
  const f = feed.find((x) => x.k === 'user')
  return f && f.k === 'user' && f.text === task ? f.at : undefined
}

function firstAttachments(feed: JobView['feed'], task: string) {
  const f = feed.find((x) => x.k === 'user')
  return f && f.k === 'user' && f.text === task ? f.attachments : undefined
}

/** İlk kullanıcı mesajı görevin kendisidir; başlıkta ayrıca gösterildiği için akıştan düşülür. */
function dropFirstUser(feed: JobView['feed'], task: string) {
  const i = feed.findIndex((f) => f.k === 'user')
  if (i === -1 || feed[i]!.k !== 'user' || (feed[i] as { text: string }).text !== task) return feed
  return [...feed.slice(0, i), ...feed.slice(i + 1)]
}

function Welcome({ skills, mode, chatOnly }: { skills: SkillSummary[]; mode: JobMode; chatOnly: boolean }) {
  if (mode === 'chat') {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4 pt-[12vh] pb-8 md:px-8">
        <h2 className="text-[28px] leading-tight font-semibold">Ne konuşalım?</h2>
        <p className="text-muted-foreground">
          Soru sorun, fikir danışın ya da bir metni birlikte düzeltin. Sohbette model dosya yazmaz, web'e bakmaz ve komut çalıştırmaz; {chatOnly ? 'bunları yalnız yönetici başlatabilir.' : 'bunlar için İş modunu seçin.'}
        </p>
      </div>
    )
  }
  const groups = [...new Set(skills.map((s) => s.group))]
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-[12vh] pb-8 md:px-8">
      <div className="grid gap-2">
        <h2 className="text-[28px] leading-tight font-semibold">Ne yaptırmak istersiniz?</h2>
        <p className="text-muted-foreground">
          Görevi yazın; ajan uygun departmanın skill'ini yükler, adımlarını gösterir ve geri alınamayan her işte size sorar.
        </p>
      </div>
      {groups.length > 0 && (
        <div className="grid gap-2">
          <span className="text-xs text-muted-foreground">Çalışabilen departmanlar · {skills.length} skill</span>
          <div className="flex flex-wrap gap-1.5">
            {groups.map((g) => {
              const chief = chiefOf(g)
              return (
                <Badge key={g} variant="outline" className={cn('gap-1.5 font-normal', chief && 'pl-1')}>
                  {chief && <ChiefAvatar chief={chief} className="size-5 text-[10px]" />}
                  {deptName(g)}{chief && <span className="text-muted-foreground">{chief.name}</span>}
                </Badge>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
