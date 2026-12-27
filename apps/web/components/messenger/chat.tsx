'use client'
// Bir şefle ya da departmanla sohbet: mesajlar, iş önerisi, onay ve iş sonucu kartları, yazma alanı.
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AlertCircle, ArrowLeft, ArrowRight, Check, ChevronDown, FileText, Loader2, RotateCcw, SendHorizontal, ShieldAlert, Trash2 } from 'lucide-react'
import { CHIEFS, chiefById, MESSENGER_MAX_TEXT, type Chief, type MessengerJob, type MessengerMessage, type Room, type Specialist } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { ChiefAvatar } from '@/components/studio/chief'
import { Markdown } from '@/components/studio/markdown'
import { StatusBadge } from '@/components/studio/status'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { RoomAvatar } from './room-avatar'
import type { MessengerApi } from './use-messenger'

const TIME = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' })
const DAY = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' })
const clock = (at: string) => TIME.format(new Date(at))

export function dayLabel(at: string, now = new Date()): string {
  const d = new Date(at)
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((start(now) - start(d)) / 86_400_000)
  return days === 0 ? 'Bugün' : days === 1 ? 'Dün' : DAY.format(d)
}

/** Taslaklar sohbet değişince kaybolmasın. */
const drafts = new Map<string, string>()

export function Chat({ room, m, onBack, onOpen }: { room: Room; m: MessengerApi; onBack(): void; onOpen(chief: string): void }) {
  const { chief } = room
  const team = m.specialists.filter((s) => s.department === room.department)
  const chat = m.chats[room.id]
  const outgoing = m.outgoing[room.id] ?? []
  const typing = m.threads?.find((t) => t.chief === room.id)?.typing ?? false
  const stream = m.streams[room.id] ?? ''
  const messages = chat?.messages ?? []
  const [profile, setProfile] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)

  // Alta yakınken yeni mesajla birlikte iner; kullanıcı yukarıda okuyorsa yerinden oynamaz.
  const log = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const height = useRef<number | null>(null)
  useLayoutEffect(() => {
    const el = log.current
    if (!el) return
    if (height.current !== null) { el.scrollTop += el.scrollHeight - height.current; height.current = null }
    else if (stick.current) el.scrollTop = el.scrollHeight
  }, [messages, outgoing.length, stream, typing])

  async function older() {
    if (!messages[0] || loadingOlder) return
    setLoadingOlder(true)
    height.current = log.current?.scrollHeight ?? null
    await m.act(() => m.loadChat(room.id, messages[0]!.seq))
    setLoadingOlder(false)
  }

  const last = messages.at(-1)
  return (
    <>
      <header className="flex shrink-0 items-center gap-1 border-b bg-card px-2 py-1.5 pt-[max(0.375rem,env(safe-area-inset-top))]">
        <Button variant="ghost" className="size-11 md:hidden" aria-label="Sohbetlere dön" onClick={onBack}><ArrowLeft className="size-5" /></Button>
        <button type="button" onClick={() => setProfile(true)} aria-label={`${room.name} hakkında`}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg px-1.5 text-left outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <RoomAvatar room={room} className="size-10" />
          <span className="min-w-0">
            <span className="block truncate font-heading text-lg leading-tight font-semibold">{room.name}</span>
            <span className="block truncate text-sm text-muted-foreground">{typing ? (room.department ? `${chief.name} yazıyor…` : 'yazıyor…') : !room.department ? chief.role : team.length ? `${chief.name} ve ${team.length} uzman` : chief.name}</span>
          </span>
        </button>
      </header>

      <div ref={log} className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain px-4 py-4 md:px-8"
        onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80 }}>
        {chat?.more && (
          <Button variant="ghost" className="min-h-11 self-center text-muted-foreground" disabled={loadingOlder} onClick={() => void older()}>
            {loadingOlder && <Loader2 className="motion-safe:animate-spin" />}Önceki mesajlar
          </Button>
        )}
        {!chat && <p className="m-auto text-sm text-muted-foreground">Sohbet yükleniyor…</p>}
        {chat && !messages.length && !outgoing.length && (
          <div className="m-auto flex max-w-sm flex-col items-center gap-3 py-8 text-center">
            <RoomAvatar room={room} className="size-28" />
            <h2 className="text-2xl font-semibold">{room.name}</h2>
            <p className="text-muted-foreground">{room.department ? `Mesajını ${chief.name} yanıtlar. İş başlatınca uzmanlar çalışır ve raporlarını buraya yazar.` : chief.about}</p>
            <Button variant="outline" className="min-h-11" onClick={() => void m.send(room.id, room.department ? 'Selam, bu ekip hangi işleri yapabilir?' : 'Selam, bana hangi konularda yardımcı olabilirsin?')}>Neler yapabildiğini sor</Button>
          </div>
        )}
        <div role="log" aria-label={`${room.name} ile mesajlar`} className="contents">
          {messages.map((x, i) => (
            <Fragment key={x.id}>
              {(i === 0 || dayLabel(messages[i - 1]!.at) !== dayLabel(x.at)) && <p className="self-center py-2 text-xs text-muted-foreground">{dayLabel(x.at)}</p>}
              <Item x={x} room={room} m={m} onOpen={onOpen} retry={x === last && !typing && !outgoing.length} />
            </Fragment>
          ))}
        </div>
        {outgoing.map((o) => (
          <Bubble key={o.id} mine foot={o.failed
            ? <button type="button" className="min-h-11 font-medium underline underline-offset-2" onClick={() => void m.send(room.id, o.text, o.id)}>Gönderilemedi. Yeniden dene</button>
            : 'Gönderiliyor'}>{o.text}</Bubble>
        ))}
        {stream ? <Bubble by={room.department ? chief.name : undefined}><Markdown text={stream} className="gap-2 text-base" /></Bubble> : typing && <Dots name={chief.name} />}
      </div>

      <Composer key={room.id} room={room} onSend={(text) => { stick.current = true; void m.send(room.id, text) }} />
      <Profile room={room} team={team} open={profile} onOpenChange={setProfile} canClear={messages.length > 0} m={m} onOpen={onOpen} />
    </>
  )
}

/** by: ortak sohbette yazanın adı. */
function Bubble({ mine = false, by, foot, children }: { mine?: boolean; by?: string | undefined; foot?: ReactNode; children: ReactNode }) {
  return (
    <div className={cn('max-w-[85%] rounded-2xl px-4 py-2.5 text-base leading-relaxed [overflow-wrap:anywhere] md:max-w-[70%]',
      mine ? 'self-end rounded-br-md bg-messenger-me whitespace-pre-wrap text-white' : 'self-start rounded-bl-md bg-secondary')}>
      {by && <p className="text-sm font-semibold text-primary">{by}</p>}
      {children}
      {foot && <div className={cn('mt-0.5 text-right text-xs', mine ? 'text-white/80' : 'text-muted-foreground')}>{foot}</div>}
    </div>
  )
}

function Dots({ name }: { name: string }) {
  return (
    <div className="flex h-11 items-center gap-1 self-start rounded-2xl rounded-bl-md bg-secondary px-4" role="status" aria-label={`${name} yazıyor`}>
      {[0, 150, 300].map((d) => <span key={d} className="size-2 rounded-full bg-muted-foreground motion-safe:animate-pulse" style={{ animationDelay: `${d}ms` }} aria-hidden />)}
    </div>
  )
}

function CardBox({ children, tone }: { children: ReactNode; tone?: 'warn' }) {
  return <div className={cn('grid w-full max-w-md gap-3 self-start rounded-2xl border bg-card p-4', tone === 'warn' && 'border-warning/50 bg-warning-soft')}>{children}</div>
}

const jobHref = (id: string) => `/?job=${id}`
const JobLink = ({ id }: { id: string }) => (
  <a href={jobHref(id)} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline">Studio'da aç<ArrowRight className="size-4" aria-hidden /></a>
)

function Item({ x, room, m, onOpen, retry }: { x: MessengerMessage; room: Room; m: MessengerApi; onOpen(chief: string): void; retry: boolean }) {
  const { chief } = room
  const [busy, setBusy] = useState(false)
  const run = (f: () => Promise<unknown>) => { setBusy(true); void m.act(f).finally(() => setBusy(false)) }
  switch (x.kind) {
    case 'text':
      return x.from === 'user'
        ? <Bubble mine foot={clock(x.at)}>{x.text}</Bubble>
        : <Bubble by={room.department ? chief.name : undefined} foot={clock(x.at)}><Markdown text={x.text} className="gap-2 text-base" /></Bubble>
    case 'specialist': {
      const name = m.specialists.find((s) => s.id === x.from)?.name ?? 'Uzman'
      return (
        <div className="flex max-w-[92%] items-end gap-2 self-start md:max-w-[76%]">
          <Initial name={name} className="size-8 text-xs" />
          <div className="min-w-0 rounded-2xl rounded-bl-md border bg-card px-4 py-2.5 text-base leading-relaxed [overflow-wrap:anywhere]">
            <p className="text-sm"><span className="font-semibold text-primary">{name}</span><span className="text-muted-foreground"> · {x.title}</span></p>
            {x.jobStatus !== 'done' && <p className="flex items-center gap-1.5 text-sm font-medium"><AlertCircle className="size-4 shrink-0 text-destructive" aria-hidden />İşini bitiremedi</p>}
            <Markdown text={x.text} className="gap-2 text-base" />
            <div className="mt-0.5 text-right text-xs text-muted-foreground">{clock(x.at)}</div>
          </div>
        </div>
      )
    }
    case 'handoff': {
      const other = chiefById(x.from === chief.id ? x.chief ?? '' : x.from)
      if (!other) return null
      return x.from === chief.id
        ? (
          <button type="button" onClick={() => onOpen(other.id)}
            className="flex min-h-14 w-full max-w-md items-center gap-3 self-start rounded-2xl border bg-card p-3 text-left outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50">
            <ChiefAvatar chief={other} className="size-11" />
            <span className="min-w-0 flex-1"><span className="block font-medium">{other.name} isteğini aldı</span><span className="block text-sm text-muted-foreground">Sohbetini aç</span></span>
            <ArrowRight className="size-5 text-muted-foreground" aria-hidden />
          </button>
        )
        : <p className="max-w-[90%] self-center rounded-xl border border-dashed px-4 py-2 text-sm text-muted-foreground">{other.name} senin isteğini iletti: {x.text}</p>
    }
    case 'proposal': return <Proposal x={x} m={m} room={room} busy={busy} run={run} />
    case 'approval':
      return (
        <CardBox tone={x.state === 'open' ? 'warn' : undefined}>
          <p className="flex items-center gap-2 text-sm font-medium"><ShieldAlert className="size-4 shrink-0 text-warning" aria-hidden />{x.title} işinde onayın gerekiyor</p>
          <p className="font-medium [overflow-wrap:anywhere]">{x.approval?.action}</p>
          <p className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{x.approval?.reason}</p>
          {x.state === 'open' && x.approval
            ? (
              <div className="grid grid-cols-2 gap-2">
                <Button className="h-11" disabled={busy} onClick={() => run(() => api.decide(x.approval!.id, { approved: true }))}>Onayla</Button>
                <Button className="h-11" variant="outline" disabled={busy} onClick={() => run(() => api.decide(x.approval!.id, { approved: false }))}>Reddet</Button>
              </div>
            )
            : <p className="text-sm text-muted-foreground">{x.state === 'accepted' ? 'Onayladın' : x.state === 'declined' ? 'Reddedildi, bu adım atlandı' : 'İş yarıda kaldığı için bu onay geçersiz'}</p>}
        </CardBox>
      )
    case 'job':
      return (
        <CardBox>
          <div className="flex items-start justify-between gap-3">
            <h3 className="min-w-0 font-semibold [overflow-wrap:anywhere]">{x.title}</h3>
            {x.jobStatus && <StatusBadge status={x.jobStatus} />}
          </div>
          <Markdown text={x.text} className="gap-2 text-base [overflow-wrap:anywhere]" />
          {x.files && x.jobId && (
            <ul className="grid gap-1" aria-label="Dosyalar">
              {x.files.map((f) => (
                <li key={f}>
                  <a href={api.fileUrl(x.jobId!, f)} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm hover:bg-accent">
                    <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden /><span className="truncate">{f}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {x.jobId && <JobLink id={x.jobId} />}
            {x.jobId && x.jobStatus !== 'done' && m.jobs.find((j) => j.id === x.jobId)?.status === x.jobStatus && (
              <Button variant="outline" className="h-11" disabled={busy} onClick={() => run(() => api.send(x.jobId!, { content: 'Kaldığın yerden sürdür.' }))}><RotateCcw />Sürdür</Button>
            )}
          </div>
        </CardBox>
      )
    case 'error':
      return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 self-start text-sm text-muted-foreground">
          <span className="flex items-center gap-2"><AlertCircle className="size-4 shrink-0 text-destructive" aria-hidden />{x.text}</span>
          {retry && <Button variant="outline" className="h-11" disabled={busy} onClick={() => run(() => api.messengerRetry(room.id))}><RotateCcw />Yeniden dene</Button>}
        </div>
      )
  }
}

/** Uzmanın baş harfi; ad her zaman yanında yazar. */
const Initial = ({ name, className }: { name: string; className?: string }) =>
  <span className={cn('grid size-10 shrink-0 place-items-center rounded-full bg-secondary text-sm font-semibold', className)} aria-hidden>{name[0]}</span>

export function JobProgress({ job, m }: { job: MessengerJob; m: MessengerApi }) {
  const working = job.working && m.specialists.find((s) => s.id === job.working)?.name
  if (job.status === 'done' || !(job.progress?.total || working)) return null
  return (
    <div className="grid gap-1.5">
      {working && <p className="flex items-center gap-2 text-sm"><Loader2 className="size-4 motion-safe:animate-spin" aria-hidden />{working} çalışıyor</p>}
      {!!job.progress?.total && <>
      <Progress value={(job.progress.done / job.progress.total) * 100} className="h-1.5" aria-label="İlerleme" />
      <p className="text-sm text-muted-foreground">{job.progress.done}/{job.progress.total}{job.progress.current && ` · ${job.progress.current}`}</p>
      </>}
    </div>
  )
}

function Proposal({ x, m, room, busy, run }: { x: MessengerMessage; m: MessengerApi; room: Room; busy: boolean; run(f: () => Promise<unknown>): void }) {
  const job = x.state === 'accepted' ? m.jobs.find((j) => j.id === x.jobId) : undefined
  return (
    <CardBox>
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 font-semibold [overflow-wrap:anywhere]">{x.title}</h3>
        {job && <StatusBadge status={job.status} />}
      </div>
      <details className="group text-sm">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-muted-foreground [&::-webkit-details-marker]:hidden">Verilecek görevi gör<ChevronDown className="size-4 group-open:rotate-180" aria-hidden /></summary>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{x.text}</p>
      </details>
      {x.state === 'open' && (
        <div className="grid grid-cols-2 gap-2">
          <Button className="h-11" disabled={busy} onClick={() => run(() => api.messengerDecide(room.id, x.id, true))}>{busy ? <Loader2 className="motion-safe:animate-spin" /> : <Check />}Başlat</Button>
          <Button className="h-11" variant="outline" disabled={busy} onClick={() => run(() => api.messengerDecide(room.id, x.id, false))}>Vazgeç</Button>
        </div>
      )}
      {x.state === 'declined' && <p className="text-sm text-muted-foreground">Vazgeçtin, iş başlamadı</p>}
      {x.state === 'expired' && <p className="text-sm text-muted-foreground">Yerine yeni bir öneri geldi</p>}
      {job && <JobProgress job={job} m={m} />}
      {x.state === 'accepted' && x.jobId && (job ? <JobLink id={job.id} /> : <p className="text-sm text-muted-foreground">Bu iş silinmiş</p>)}
    </CardBox>
  )
}

function Composer({ room, onSend }: { room: Room; onSend(text: string): void }) {
  const [text, setText] = useState(drafts.get(room.id) ?? '')
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    drafts.set(room.id, text)
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [text, room.id])
  const send = () => { const t = text.trim(); if (t) { onSend(t); setText('') } }
  return (
    <form className="flex shrink-0 items-end gap-2 border-t bg-card px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] md:px-8"
      onSubmit={(e) => { e.preventDefault(); send(); box.current?.focus() }}>
      {/* 16 px altındaki yazıda iPhone ekranı kendiliğinden yakınlaştırır. */}
      <textarea ref={box} rows={1} value={text} maxLength={MESSENGER_MAX_TEXT} onChange={(e) => setText(e.target.value)}
        aria-label={`${room.name} için mesaj`} placeholder="Mesaj yaz" enterKeyHint="enter"
        onKeyDown={(e) => {
          // Dokunmatik klavyede Enter yeni satırdır, göndermek için düğme var.
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || window.matchMedia('(pointer: coarse)').matches) return
          e.preventDefault(); send()
        }}
        className="max-h-40 min-h-11 min-w-0 flex-1 resize-none rounded-3xl border border-transparent bg-secondary px-4 py-2.5 text-base leading-snug outline-none placeholder:text-muted-foreground focus-visible:border-ring" />
      <Button type="submit" className="size-11 rounded-full" disabled={!text.trim()} aria-label="Gönder"><SendHorizontal className="size-5" /></Button>
    </form>
  )
}

function Profile({ room, team, open, onOpenChange, canClear, m, onOpen }: { room: Room; team: Specialist[]; onOpen(id: string): void; open: boolean; onOpenChange(o: boolean): void; canClear: boolean; m: MessengerApi }) {
  const { chief } = room
  const [sure, setSure] = useState(false)
  const rows: [string, string][] = [['Alanı', chief.area], ['Çalışma biçimi', chief.how], ['İlk sorusu', chief.asks], ['Sınırı', chief.limit]]
  if (chief.inspiredBy) rows.push(['Esin kaynağı', chief.inspiredBy])
  return (
    <Sheet open={open} onOpenChange={(o) => { setSure(false); onOpenChange(o) }}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-md">
        <SheetHeader className="items-center gap-2 px-6 pt-10 text-center">
          <RoomAvatar room={room} className="size-28" />
          <SheetTitle className="text-2xl">{room.name}</SheetTitle>
          <SheetDescription className="text-base">{room.department ? 'Departman sohbeti' : chief.role}</SheetDescription>
        </SheetHeader>
        <div className="grid gap-5 px-6 pb-8">
          {room.department ? <Team room={room} team={team} onOpen={(id) => { onOpenChange(false); onOpen(id) }} /> : <>
            <p>{chief.about}</p>
            <dl className="grid gap-4">
              {rows.map(([k, v]) => <div key={k}><dt className="text-sm text-muted-foreground">{k}</dt><dd>{v}</dd></div>)}
            </dl>
          </>}
          <p className="text-sm text-muted-foreground">Ekip liderleri kurgusal karakterlerdir. Yanıtları yapay zekâ yazar, kararı sen verirsin.</p>
          {canClear && (sure
            ? (
              <div className="grid gap-3 rounded-xl border border-destructive/40 p-4">
                <p>Bu sohbetteki bütün mesajlar kalıcı olarak silinsin mi? Başlattığın işler Studio'da kalır.</p>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="destructive" className="h-11" onClick={() => void m.act(() => api.messengerClear(room.id)).then(() => onOpenChange(false))}>Sil</Button>
                  <Button variant="outline" className="h-11" onClick={() => setSure(false)}>Vazgeç</Button>
                </div>
              </div>
            )
            : <Button variant="ghost" className="h-11 justify-self-start px-0 text-destructive hover:bg-transparent hover:text-destructive" onClick={() => setSure(true)}><Trash2 />Sohbeti sil</Button>)}
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** Departmanın kişileri: şefler kendi sohbetine gider, uzmanlar yalnız işte çalışır. */
function Team({ room, team, onOpen }: { room: Room; team: Specialist[]; onOpen(id: string): void }) {
  const chiefs: Chief[] = CHIEFS.filter((c) => c.group === room.department)
  return (
    <>
      <p>{room.chief.area}. Buraya yazdığını {room.chief.name} yanıtlar.</p>
      <section className="grid gap-1">
        <h3 className="text-sm text-muted-foreground">{chiefs.length > 1 ? 'Ekip liderleri' : 'Ekip lideri'}</h3>
        {chiefs.map((c) => (
          <button key={c.id} type="button" onClick={() => onOpen(c.id)} className="-mx-2 flex min-h-14 items-center gap-3 rounded-xl px-2 text-left outline-none hover:bg-accent focus-visible:bg-accent">
            <ChiefAvatar chief={c} className="size-10" />
            <span className="min-w-0 flex-1"><span className="block font-medium">{c.name}</span><span className="block text-sm text-muted-foreground">{c.role}</span></span>
            <ArrowRight className="size-5 text-muted-foreground" aria-hidden />
          </button>
        ))}
      </section>
      {team.length > 0 && (
        <section className="grid gap-3">
          <h3 className="text-sm text-muted-foreground">Uzmanlar</h3>
          <ul className="grid gap-3">
            {team.map((s) => (
              <li key={s.id} className="flex items-center gap-3">
                <Initial name={s.name} />
                <span className="min-w-0"><span className="block font-medium">{s.name}</span><span className="block text-sm text-muted-foreground">{s.role}</span></span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">Uzmanlar yalnız sen bir iş başlatınca çalışır.</p>
        </section>
      )}
    </>
  )
}
