'use client'
// Mesajlaşma ekranı: solda sohbetler, işler ve ayarlar; sağda açık sohbet. Telefonda ikisi ayrı ekrandır.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'
import { BriefcaseBusiness, MessageCircle, Plus, Search, Settings, WifiOff, X } from 'lucide-react'
import { DEPARTMENTS, findRoom, MESSENGER_NAME, roomById, ROOMS, type MessengerThread, type Room } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusBadge, isBusy } from '@/components/studio/status'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Chat, dayLabel, JobProgress } from './chat'
import { NewMeeting } from './new-meeting'
import { registerWorker, showBadge, syncPush } from './push'
import { RoomAvatar } from './room-avatar'
import { InstallHelp, Prefs, useInstallWay } from './settings'
import { preview } from './state'
import { useMessenger, type MessengerApi } from './use-messenger'

type Tab = 'chats' | 'jobs' | 'settings'
const PATH = '/mesajlar'

export function MessengerApp() {
  const asked = useSearchParams().get('sohbet')
  const m = useMessenger(asked)
  const open = m.room
  const [tab, setTab] = useState<Tab>('chats')
  // Telefonun geri tuşu sohbetten listeye döner; adresle doğrudan açılan sohbette geçmiş yoktur.
  const pushed = useRef(false)
  const go = (chief: string) => {
    const url = `${PATH}?sohbet=${chief}`
    if (open) window.history.replaceState(null, '', url)
    else { pushed.current = true; window.history.pushState(null, '', url) }
  }
  const back = () => {
    if (pushed.current) { pushed.current = false; window.history.back() }
    else window.history.replaceState(null, '', PATH)
  }

  const unread = m.threads?.reduce((n, t) => n + t.unread, 0) ?? 0
  useEffect(() => { document.title = `${unread ? `(${unread}) ` : ''}${open ? `${open.name} · ` : ''}${MESSENGER_NAME}` }, [unread, open])
  const loaded = m.threads !== null
  useEffect(() => { if (loaded) showBadge(unread) }, [loaded, unread])
  useEffect(() => {
    registerWorker()
    void api.messengerSettings().then((s) => syncPush(s.pushKey)).catch(() => {})
  }, [])
  // Bildirime dokununca açık uygulama o sohbete geçer.
  const goRef = useRef(go)
  goRef.current = go
  const meetings = useRef(m.meetings)
  meetings.current = m.meetings
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const onMessage = (e: MessageEvent<{ type?: string; chief?: string | null }>) => {
      if (e.data?.type === 'open' && e.data.chief && findRoom(e.data.chief, meetings.current)) goRef.current(e.data.chief)
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [])
  const waiting = m.jobs.filter((j) => j.status === 'needs_approval').length

  const tabs: { id: Tab; label: string; icon: typeof Settings; badge: number }[] = [
    { id: 'chats', label: 'Sohbetler', icon: MessageCircle, badge: unread },
    { id: 'jobs', label: 'İşler', icon: BriefcaseBusiness, badge: waiting },
    { id: 'settings', label: 'Ayarlar', icon: Settings, badge: 0 },
  ]
  return (
    <div className="grid h-dvh grid-rows-[auto_minmax(0,1fr)] overflow-hidden">
      <div>
        {!m.online && <p role="status" className="flex items-center justify-center gap-2 bg-warning-soft px-4 py-2 text-sm"><WifiOff className="size-4" aria-hidden />Bağlantı yok, yeniden deneniyor</p>}
        {m.error && (
          <div role="alert" className="flex items-center justify-between gap-2 bg-destructive/10 pl-4 text-sm text-destructive">
            {m.error}<Button variant="ghost" className="size-11" aria-label="Uyarıyı kapat" onClick={m.dismiss}><X /></Button>
          </div>
        )}
      </div>
      <div className="grid min-h-0 md:grid-cols-[22rem_minmax(0,1fr)]">
        <div className={cn('flex min-h-0 min-w-0 flex-col md:border-r', (open || (asked && !loaded)) && 'max-md:hidden')}>
          <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-6">
            {tab === 'chats' && <Chats m={m} open={open?.id} onOpen={go} />}
            {tab === 'jobs' && <Jobs m={m} onOpen={go} />}
            {tab === 'settings' && <Prefs />}
          </main>
          <nav aria-label="Bölümler" className="grid shrink-0 grid-cols-3 border-t bg-card pb-[env(safe-area-inset-bottom)]">
            {tabs.map((t) => (
              <button key={t.id} type="button" onClick={() => setTab(t.id)} aria-current={tab === t.id ? 'page' : undefined}
                className={cn('relative flex min-h-16 flex-col items-center justify-center gap-1 text-xs outline-none focus-visible:bg-accent', tab === t.id ? 'font-semibold text-primary' : 'text-muted-foreground')}>
                <t.icon className="size-6" aria-hidden />{t.label}
                {t.badge > 0 && <Count n={t.badge} label={t.id === 'jobs' ? 'onay bekliyor' : 'okunmamış'} className="absolute top-1.5 left-1/2 ml-2" />}
              </button>
            ))}
          </nav>
        </div>
        <section aria-label="Sohbet" className={cn('flex min-h-0 min-w-0 flex-col', !open && (!asked || loaded) && 'max-md:hidden')}>
          {open
            ? <Chat key={open.id} room={open} m={m} onBack={back} onOpen={go} />
            : asked && !loaded ? <p className="m-auto text-sm text-muted-foreground">Sohbet yükleniyor…</p>
            : <p className="m-auto text-muted-foreground">Yazışmak için soldan bir sohbet seç.</p>}
        </section>
      </div>
    </div>
  )
}

function Count({ n, label, className }: { n: number; label: string; className?: string }) {
  return <span className={cn('inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-messenger-badge px-1.5 text-xs font-semibold text-white', className)}>{n > 99 ? '99+' : n}<span className="sr-only"> {label}</span></span>
}

const TIME = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' })
const SHORT = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' })
function when(at: string): string {
  const d = dayLabel(at)
  return d === 'Bugün' ? TIME.format(new Date(at)) : d === 'Dün' ? d : SHORT.format(new Date(at))
}

const Title = ({ children }: { children: ReactNode }) => <h1 className="mb-4 text-3xl font-bold">{children}</h1>
const fold = (s: string) => s.toLocaleLowerCase('tr')

function Chats({ m, open, onOpen }: { m: MessengerApi; open?: string | undefined; onOpen(id: string): void }) {
  const [q, setQ] = useState('')
  // Sohbet adresle ya da bildirimle açıldıysa liste de onun türünü gösterir.
  const [kind, setKind] = useState<Kind>(open ? kindOf(findRoom(open, m.meetings)) : 'people')
  const [creating, setCreating] = useState(false)
  const all: readonly Room[] = [...ROOMS, ...m.meetings.map((x) => findRoom(x.id, m.meetings)!)]
  const cin = ROOMS[0]!
  const byChief = new Map(m.threads?.map((t) => [t.chief, t]))
  const needle = fold(q.trim())
  // Son yazışılan üstte; hiç yazışılmamış şefler kendi sırasıyla altta.
  const at = (r: Room) => byChief.get(r.id)?.last?.at ?? m.meetings.find((x) => x.id === r.id)?.at ?? ''
  const list = all.slice(1)
    .filter((r) => (needle
      ? fold([r.name, ...(r.members ?? [r.chief]).flatMap((c) => [c.name, c.role, c.area]), r.chief.group ? DEPARTMENTS[r.chief.group] : '', ...(r.department ? m.specialists.filter((s) => s.department === r.department).map((s) => s.name) : [])].join(' ')).includes(needle)
      : kind === kindOf(r)))
    .sort((a, b) => at(b).localeCompare(at(a)))
  const unread = (k: Kind) => all.reduce((n, r) => n + (k === kindOf(r) ? byChief.get(r.id)?.unread ?? 0 : 0), 0)
  return (
    <>
      <Title>{MESSENGER_NAME}</Title>
      <InstallCard />
      <div role="search" className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kişi ya da konu ara" aria-label="Kişi ya da konu ara"
          className="h-11 w-full rounded-xl border border-transparent bg-secondary pr-3 pl-10 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring" />
      </div>
      {!needle && (
        <div className="mt-3 grid grid-cols-[auto_auto_auto] gap-1 rounded-xl bg-secondary p-1" role="group" aria-label="Sohbet türü">
          {([['people', 'Kişiler'], ['teams', 'Departmanlar'], ['meetings', 'Toplantılar']] as const).map(([v, label]) => (
            <button key={label} type="button" aria-pressed={kind === v} onClick={() => setKind(v)}
              className={cn('flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-1 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', kind === v ? 'bg-card font-semibold shadow-xs' : 'text-muted-foreground')}>
              {label}{unread(v) > 0 && <Count n={unread(v)} label="okunmamış" />}
            </button>
          ))}
        </div>
      )}
      {!needle && kind === 'meetings' && (
        <Button variant={m.meetings.length ? 'outline' : 'default'} className="mt-4 mb-2 h-12 w-full rounded-xl text-base" onClick={() => setCreating(true)}><Plus />Toplantı aç</Button>
      )}
      {!needle && kind === 'meetings' && m.threads && !m.meetings.length && (
        <p className="py-6 text-center text-muted-foreground">Bir konu yaz, iki ile beş kişi seç. Herkes sırayla fikrini söyler, sonunda özeti ve iş dağılımı çıkar.</p>
      )}
      <NewMeeting open={creating} onOpenChange={setCreating} onCreate={async (i) => { const id = await m.meet(i); setCreating(false); onOpen(id) }} />
      {!needle && kind === 'people' && (
        <button type="button" onClick={() => onOpen(cin.id)} aria-current={open === cin.id || undefined}
          className="mt-4 mb-2 flex w-full items-center gap-4 rounded-2xl bg-messenger-cin p-3.5 text-left text-white outline-none focus-visible:ring-[3px] focus-visible:ring-ring">
          <RoomAvatar room={cin} className="size-16 border-transparent" />
          <span className="min-w-0 flex-1">
            <span className="block font-heading text-xl font-bold">{cin.name}</span>
            <span className="line-clamp-2 text-sm text-white/80">{line(byChief.get(cin.id), 'Ne istediğini söyle, doğru kişiye ileteyim.')}</span>
          </span>
          {!!byChief.get(cin.id)?.unread && <Count n={byChief.get(cin.id)!.unread} label="okunmamış" />}
        </button>
      )}
      {!m.threads
        ? <div className="mt-4 grid gap-3" aria-label="Sohbetler yükleniyor">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
        : (
          <ul className="mt-1 divide-y">
            {list.map((c) => <li key={c.id}><Row c={c} t={byChief.get(c.id)} active={open === c.id} onOpen={() => onOpen(c.id)} /></li>)}
          </ul>
        )}
      {needle && !list.length && <p className="py-8 text-center text-muted-foreground">Bu aramaya uyan sohbet yok.</p>}
    </>
  )
}

type Kind = 'people' | 'teams' | 'meetings'
const kindOf = (r: Room | undefined): Kind => (r?.members ? 'meetings' : r?.department ? 'teams' : 'people')

const HIDE_KEY = 'mesajlar-kurulum-gizle'
/** Telefonda tarayıcıdan açılınca kurulum önerisi; bir kez kapatılınca yalnız Ayarlar'da kalır. */
function InstallCard() {
  const way = useInstallWay()
  const [hidden, setHidden] = useState(true)
  useEffect(() => { try { setHidden(localStorage.getItem(HIDE_KEY) === '1') } catch { /* saklama kapalı */ } }, [])
  if (hidden || !way || way === 'installed' || way === 'none') return null
  return (
    <section aria-label="Kurulum" className="mb-4 grid gap-3 rounded-2xl border bg-card p-4 md:hidden">
      <div className="flex items-start justify-between gap-2">
        <p className="font-medium">Ana ekranına ekle, bildirimleri kaçırma</p>
        <Button variant="ghost" className="-mt-2 -mr-2 size-11" aria-label="Öneriyi kapat" onClick={() => { setHidden(true); try { localStorage.setItem(HIDE_KEY, '1') } catch { /* saklama kapalı */ } }}><X /></Button>
      </div>
      <InstallHelp way={way} />
    </section>
  )
}

const line = (t: MessengerThread | undefined, fallback: string) => (t?.typing ? `${t.who ? `${roomById(t.who)?.name} ` : ''}yazıyor…` : t?.last ? preview(t.last) : fallback)

function Row({ c, t, active, onOpen }: { c: Room; t: MessengerThread | undefined; active: boolean; onOpen(): void }) {
  const unread = t?.unread ?? 0
  return (
    <button type="button" onClick={onOpen} aria-current={active || undefined}
      className={cn('-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-xl px-2 py-3 text-left outline-none hover:bg-accent focus-visible:bg-accent', active && 'md:bg-accent')}>
      <RoomAvatar room={c} className="size-13" />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate text-base font-semibold">{c.name}{!c.members && <span className="font-normal text-muted-foreground"> · {c.department ? c.chief.name : c.chief.role}</span>}</span>
          {t?.last && <time dateTime={t.last.at} className="shrink-0 text-xs text-muted-foreground">{when(t.last.at)}</time>}
        </span>
        <span className="flex items-center justify-between gap-2">
          <span className={cn('truncate text-sm', unread ? 'font-medium' : 'text-muted-foreground')}>{line(t, c.members ? c.members.map((x) => x.name).join(', ') : c.department ? c.chief.area : c.chief.about)}</span>
          {unread > 0 && <Count n={unread} label="okunmamış" />}
        </span>
      </span>
    </button>
  )
}

function Jobs({ m, onOpen }: { m: MessengerApi; onOpen(id: string): void }) {
  // Seni bekleyenler önce, sonra sürenler, sonra bitenler.
  const rank = (s: string) => (s === 'needs_approval' ? 0 : s === 'running' || s === 'queued' ? 1 : 2)
  const jobs = [...m.jobs].sort((a, b) => rank(a.status) - rank(b.status))
  return (
    <>
      <Title>İşler</Title>
      {!jobs.length && <p className="text-muted-foreground">Henüz sohbetten başlattığın bir iş yok. Bir ekip liderine ne istediğini yaz, sana bir iş kartı göndersin.</p>}
      <ul className="grid gap-3">
        {jobs.map((j) => {
          const c = findRoom(j.chief, m.meetings)
          const by = j.by && roomById(j.by)?.name
          return (
            <li key={j.id}>
              <button type="button" onClick={() => onOpen(j.chief)} className="grid w-full gap-3 rounded-2xl border bg-card p-4 text-left outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50">
                <span className="flex items-center gap-3">
                  {c && <RoomAvatar room={c} className="size-10" />}
                  <span className="min-w-0 flex-1"><span className="line-clamp-2 font-medium">{j.title}</span><span className="text-sm text-muted-foreground">{by ? `${by} · ${c?.name}` : c?.name}</span></span>
                </span>
                <StatusBadge status={j.status} />
                {isBusy(j.status) && <JobProgress job={j} m={m} />}
              </button>
            </li>
          )
        })}
      </ul>
    </>
  )
}
