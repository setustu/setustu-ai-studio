'use client'
// Zamanlanmış görevler: belirli gün ve saatte kendiliğinden iş açar (blog yazısı, haber taslağı, haftalık rapor).
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { CalendarClock, MoreHorizontal, Newspaper, Pause, PenLine, Pencil, Play, Plus, Share2, Trash2, TriangleAlert, Zap, type LucideIcon } from 'lucide-react'
import type { Project, Repeat, Schedule, ScheduleInput, SkillSummary, Tier } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { TIERS } from './composer'
import { PageError, PageShell } from './page-shell'
import { StatusDot, STATUS_LABEL } from './status'
import { useCanWork } from './use-can-work'

const DAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz']
const DAY_NAMES = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar']
const NONE = 'yok'
const pad = (n: number) => String(n).padStart(2, '0')
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Istanbul'
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Tarih, görevin kendi saat diliminde gösterilir. */
const when = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat('tr-TR', { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

export function rhythm(r: Repeat, time: string): string {
  if (r.kind === 'once') return `Bir kez, ${new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', dateStyle: 'long' }).format(new Date(`${r.date}T00:00:00Z`))} ${time}`
  if (r.kind === 'monthly') return `Her ayın ${r.day}. günü ${time}`
  const d = r.days.join('')
  const days = d === '1234567' ? 'Her gün' : d === '12345' ? 'Hafta içi' : d === '67' ? 'Hafta sonu' : r.days.map((x) => DAYS[x - 1]).join(', ')
  if (r.times?.length) return `${days} ${[time, ...r.times].join(', ')}`
  return r.everyHours ? `${days}, ${time} itibarıyla ${r.everyHours} saatte bir` : `${days} ${time}`
}

type Draft = Omit<ScheduleInput, 'repeat'> & { kind: Repeat['kind']; date: string; days: number[]; everyHours: number | null; day: number }

function blank(p: Partial<Draft> = {}): Draft {
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1)
  return {
    name: '', task: '', skill: null, projectId: null, tier: 'd', permission: 'auto', flow: null, time: '09:00', timeZone: browserZone(),
    kind: 'days', date: localDate(tomorrow), days: [1, 2, 3, 4, 5], everyHours: null, day: 1, ...p,
  }
}
function toDraft({ name, task, skill, projectId, tier, permission, flow, time, timeZone, repeat: r }: Schedule): Draft {
  return blank({ name, task, skill, projectId, tier, permission, flow, time, timeZone, kind: r.kind,
    ...(r.kind === 'once' ? { date: r.date } : r.kind === 'monthly' ? { day: r.day } : { days: r.days, everyHours: r.everyHours }) })
}
function toInput({ kind, date, days, everyHours, day, ...rest }: Draft): ScheduleInput {
  return { ...rest, name: rest.name.trim(), task: rest.task.trim(),
    repeat: kind === 'once' ? { kind, date } : kind === 'monthly' ? { kind, day } : { kind, days: [...days].sort(), everyHours } }
}

const TEMPLATES: { icon: LucideIcon; title: string; hint: string; draft: Partial<Draft> }[] = [
  { icon: PenLine, title: 'Haftalık blog yazısı', hint: 'Konuyu seçer, araştırır, taslağı yazar',
    draft: { name: 'Haftalık blog yazısı', skill: 'blog-writing', days: [1],
      task: 'Sitemizin blogu için bir yazı taslağı hazırla.\n\nSite: \nKonular: \nOkur: \nUzunluk: 800-1000 kelime\n\nDaha önce yazılmamış bir konu seç, bilgileri kaynaklarıyla topla ve yazıyı blog.md dosyasına kaydet.' } },
  { icon: Newspaper, title: 'Günlük haber taslakları', hint: '5N1K ile yazar, kaynağı olmayanı yazmaz',
    draft: { name: 'Günlük haber taslakları', skill: 'news-editor', days: [1, 2, 3, 4, 5, 6, 7], time: '08:00',
      task: 'Aşağıdaki kaynaklara bak, son 24 saatten en önemli 3 gelişmeyi seç ve her birini ayrı dosyada haber taslağı olarak yaz.\n\nKonu alanı: \nKaynaklar (adresleriyle): \n\nKaynağı doğrulanamayan bilgiyi kesin dille yazma.' } },
  { icon: Share2, title: 'Sosyal medya metinleri', hint: 'Haftanın gönderi metinlerini hazırlar',
    draft: { name: 'Haftalık sosyal medya metinleri', skill: 'social-content', days: [5], time: '10:00',
      task: 'Önümüzdeki hafta için 3 Instagram gönderi metni yaz ve gonderiler.md dosyasına kaydet.\n\nMarka: \nKonular: ' } },
]

export function SchedulesApp() {
  const [items, setItems] = useState<Schedule[] | null>(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [skills, setSkills] = useState<SkillSummary[]>([])
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState<{ id: string | null; draft: Draft } | null>(null)
  const canWork = useCanWork()

  const load = useCallback(async () => {
    try { setItems(await api.schedules()); setError(null) } catch (e) { setItems((i) => i ?? []); setError(message(e)) }
  }, [])
  useEffect(() => {
    void load()
    api.projects().then(setProjects).catch(() => {})
    api.skills().then((s) => setSkills([...s].sort((a, b) => a.name.localeCompare(b.name)))).catch(() => {})
    // Çalışan işlerin durumu ve sıradaki zaman güncel kalsın.
    const t = setInterval(() => { if (!document.hidden) void load() }, 15_000)
    return () => clearInterval(t)
  }, [load])

  const open = (draft: Partial<Draft> = {}) => setForm({ id: null, draft: blank(draft) })
  const templates = (
    <ul className="grid gap-3 sm:grid-cols-3">
      {TEMPLATES.map((t) => (
        <li key={t.title}>
          <button type="button" onClick={() => open(t.draft)}
            className="flex h-full w-full flex-col gap-1 rounded-xl border bg-card p-4 text-left outline-none transition-colors hover:border-foreground/30 hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50">
            <t.icon className="size-4 text-muted-foreground" aria-hidden />
            <span className="mt-1 text-sm font-medium">{t.title}</span>
            <span className="text-xs text-muted-foreground">{t.hint}</span>
          </button>
        </li>
      ))}
    </ul>
  )

  return (
    <PageShell current="schedules" title="Zamanlanmış görevler"
      actions={canWork && !form && <Button size="sm" onClick={() => open()}><Plus />Yeni görev</Button>}>
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 md:px-8">
        <div className="grid gap-1">
          <h2 className="text-2xl font-semibold">Zamanlanmış görevler</h2>
          <p className="max-w-2xl text-muted-foreground">
            Belirlediğiniz gün ve saatte Studio kendiliğinden iş açar. Sonuçlar taslak olarak iş listenize düşer. Para harcayan, gönderen ve yayınlayan adımlar onayınızı bekler.
          </p>
        </div>
        {canWork === false && <p role="status" className="rounded-xl border bg-muted/30 p-4 text-sm">Zamanlanmış görevleri yalnız yönetici kurabilir ve çalıştırabilir. Daha önce kurduğunuz görevleri duraklatabilir ya da silebilirsiniz.</p>}
        {error && <PageError>Görevler alınamadı: {error}</PageError>}
        {form ? (
          <ScheduleForm key={form.id ?? 'yeni'} id={form.id} initial={form.draft} projects={projects} skills={skills}
            onClose={() => setForm(null)} onSaved={async () => { await load(); setForm(null) }} />
        ) : items === null ? (
          <div className="flex flex-col gap-3" aria-hidden>{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
        ) : items.length === 0 ? (!error && canWork && (
          <section aria-labelledby="s-start" className="grid gap-3">
            <h3 id="s-start" className="text-sm font-medium">Bir örnekle başlayın</h3>
            {templates}
          </section>
        )) : (
          <>
            <ul className="flex flex-col gap-3">
              {items.map((s) => <Row key={s.id} s={s} project={projects.find((p) => p.id === s.projectId)} canWork={canWork === true} reload={load} onEdit={() => setForm({ id: s.id, draft: toDraft(s) })} />)}
            </ul>
            {canWork && <section aria-labelledby="s-more" className="grid gap-3 border-t pt-6">
              <h3 id="s-more" className="text-sm font-medium">Örnekten yeni görev</h3>
              {templates}
            </section>}
          </>
        )}
      </div>
    </PageShell>
  )
}

function Row({ s, project, canWork, reload, onEdit }: { s: Schedule; project: Project | undefined; canWork: boolean; reload(): Promise<void>; onEdit(): void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  async function act(f: () => Promise<unknown>) {
    setBusy(true); setError(null)
    try { await f() } catch (e) { setError(message(e)) }
    await reload()
    setBusy(false); setConfirming(false)
  }
  const finished = !s.enabled && s.repeat.kind === 'once' && !s.pausedReason
  const next = s.enabled && s.nextRunAt ? `Sıradaki: ${when(s.nextRunAt, s.timeZone)}` : finished ? 'Zamanı geçti' : 'Duraklatıldı'
  return (
    <li className={cn('flex flex-col gap-3 rounded-xl border bg-card p-4', !s.enabled && 'bg-muted/30')}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 font-medium">{s.name}</h3>
          <p className="text-sm text-muted-foreground">{rhythm(s.repeat, s.time)}{s.timeZone !== browserZone() && ` (${s.timeZone})`}</p>
          <p className="mt-0.5 text-sm">{next}{project && <span className="text-muted-foreground"> · {project.name}</span>}</p>
        </div>
        {canWork && <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(() => api.runSchedule(s.id))} aria-label={`${s.name}: şimdi çalıştır`}><Zap /><span className="max-sm:hidden">Şimdi çalıştır</span></Button>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="size-8" aria-label={`${s.name}: işlemler`}><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {canWork && (s.accountId ? <DropdownMenuItem asChild><Link href="/sosyal-medya"><Pencil />Hesabı aç</Link></DropdownMenuItem> : <DropdownMenuItem onSelect={onEdit}><Pencil />Düzenle</DropdownMenuItem>)}
            {!finished && (canWork || (s.enabled && !s.accountId)) && (
              <DropdownMenuItem onSelect={() => void act(() => api.updateSchedule(s.id, { enabled: !s.enabled }))}>
                {s.enabled ? <><Pause />Duraklat</> : <><Play />Sürdür</>}
              </DropdownMenuItem>
            )}
            {!s.accountId && <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}><Trash2 />Sil</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {s.pausedReason && <p className="flex items-start gap-2 text-sm text-warning"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{s.pausedReason}</p>}
      {error && <PageError>{error}</PageError>}
      {confirming && (
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <p className="text-sm">Görev silinsin mi? Daha önce açtığı işler kalır.</p>
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => void act(() => api.deleteSchedule(s.id))}>Sil</Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(false)} autoFocus>Vazgeç</Button>
        </div>
      )}
      {s.runs.length > 0 && (
        <details className="group border-t pt-3 text-sm" open={s.runs[0]!.status === 'needs_approval' || undefined}>
          <summary className="flex cursor-pointer items-center gap-2 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <StatusDot status={s.runs[0]!.status} />
            <span className="min-w-0 truncate">Son çalışma: {when(s.runs[0]!.at, s.timeZone)} · {s.runs[0]!.note ?? (s.runs[0]!.status ? STATUS_LABEL[s.runs[0]!.status] : 'İş silinmiş')}</span>
          </summary>
          <ul className="mt-2 flex flex-col">
            {s.runs.map((r, i) => (
              <li key={`${r.at}-${i}`} className="flex items-start gap-2 py-1 text-muted-foreground">
                <StatusDot status={r.status} className="mt-1.5" />
                {r.jobId && r.status
                  ? <Link href={`/?job=${r.jobId}`} className="text-foreground underline-offset-4 hover:underline">{when(r.at, s.timeZone)} · {STATUS_LABEL[r.status]}</Link>
                  : <span>{when(r.at, s.timeZone)} · {r.note ?? 'İş silinmiş'}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  )
}

export function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      {children}
      {hint && <p id={`${id}-h`} className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function Pick({ id, value, onChange, options }: { id: string; value: string; onChange(v: string): void; options: [string, string][] }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
      <SelectContent className="max-h-72">{options.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
    </Select>
  )
}

function ScheduleForm({ id, initial, projects, skills, onClose, onSaved }: {
  id: string | null; initial: Draft; projects: Project[]; skills: SkillSummary[]; onClose(): void; onSaved(): Promise<void>
}) {
  const [d, setD] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const top = useRef<HTMLFormElement>(null)
  useEffect(() => { top.current?.scrollIntoView({ block: 'nearest' }) }, [])
  const set = (p: Partial<Draft>) => { setD((x) => ({ ...x, ...p })); setError(null) }
  const valid = d.name.trim() && d.task.trim() && d.time && (d.kind !== 'days' || d.days.length > 0) && (d.kind !== 'once' || d.date)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true); setError(null)
    try {
      if (id) await api.updateSchedule(id, toInput(d)); else await api.createSchedule(toInput(d))
      await onSaved()
    } catch (err) { setError(message(err)); setBusy(false) }
  }

  // Listede olmayan (silinmiş) seçim görünür kalsın ki kullanıcı değiştirebilsin.
  const missing = (v: string | null, known: boolean): [string, string][] => (v && !known ? [[v, 'Artık yok, değiştirin']] : [])
  return (
    <form ref={top} onSubmit={save} aria-label={id ? 'Görevi düzenle' : 'Yeni görev'} className="flex flex-col gap-5 rounded-xl border bg-card p-4 md:p-6">
      <h3 className="flex items-center gap-2 font-medium"><CalendarClock className="size-4 text-muted-foreground" aria-hidden />{id ? 'Görevi düzenle' : 'Yeni görev'}</h3>
      <Field id="s-name" label="Ad"><Input id="s-name" value={d.name} maxLength={80} required autoFocus onChange={(e) => set({ name: e.target.value })} placeholder="Örnek: Haftalık blog yazısı" /></Field>
      <Field id="s-task" label="Ne yapılsın?" hint="Her çalışmada ajana bu metin gider. Daha önce yazdığı başlıkları da görür, aynı konuyu yinelemez.">
        <Textarea id="s-task" aria-describedby="s-task-h" value={d.task} maxLength={20000} rows={8} required onChange={(e) => set({ task: e.target.value })} className="min-h-40" />
      </Field>

      <fieldset className="grid gap-4 border-t pt-5">
        <legend className="sr-only">Zaman</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="s-kind" label="Tekrar">
            <Pick id="s-kind" value={d.kind} onChange={(v) => set({ kind: v as Repeat['kind'] })} options={[['days', 'Haftanın günleri'], ['monthly', 'Ayda bir'], ['once', 'Bir kez']]} />
          </Field>
          {d.kind === 'once' && <Field id="s-date" label="Tarih"><Input id="s-date" type="date" value={d.date} min={localDate(new Date())} required onChange={(e) => set({ date: e.target.value })} /></Field>}
          {d.kind === 'monthly' && (
            <Field id="s-day" label="Ayın günü" {...(d.day > 28 ? { hint: 'Kısa aylarda ayın son günü çalışır.' } : {})}>
              <Pick id="s-day" value={String(d.day)} onChange={(v) => set({ day: Number(v) })} options={Array.from({ length: 31 }, (_, i) => [String(i + 1), String(i + 1)])} />
            </Field>
          )}
          <Field id="s-time" label={d.kind === 'days' && d.everyHours ? 'İlk saat' : 'Saat'} {...(d.timeZone !== browserZone() ? { hint: `Saat dilimi: ${d.timeZone}` } : {})}>
            <Input id="s-time" type="time" value={d.time} required onChange={(e) => set({ time: e.target.value.slice(0, 5) })} />
          </Field>
          {d.kind === 'days' && (
            <Field id="s-every" label="Gün içinde" {...(d.everyHours ? { hint: 'İlk saatten gece yarısına kadar.' } : {})}>
              <Pick id="s-every" value={String(d.everyHours ?? 0)} onChange={(v) => set({ everyHours: Number(v) || null })}
                options={[['0', 'Bir kez'], ...[1, 2, 3, 4, 5, 6, 8, 12].map((n): [string, string] => [String(n), `${n} saatte bir`])]} />
            </Field>
          )}
        </div>
        {d.kind === 'days' && (
          <div role="group" aria-label="Günler" className="flex flex-wrap gap-1.5">
            {DAYS.map((l, i) => {
              const on = d.days.includes(i + 1)
              return (
                <button key={l} type="button" aria-pressed={on} aria-label={DAY_NAMES[i]}
                  onClick={() => set({ days: on ? d.days.filter((x) => x !== i + 1) : [...d.days, i + 1] })}
                  className={cn('h-9 min-w-12 rounded-md border px-3 text-sm outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50', on ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-accent')}>
                  {l}
                </button>
              )
            })}
            {!d.days.length && <p className="self-center text-xs text-destructive">En az bir gün seçin.</p>}
          </div>
        )}
      </fieldset>

      <div className="grid gap-4 border-t pt-5 sm:grid-cols-2">
        <Field id="s-skill" label="Skill">
          <Pick id="s-skill" value={d.skill ?? NONE} onChange={(v) => set({ skill: v === NONE ? null : v })}
            options={[[NONE, 'Ajan seçsin'], ...missing(d.skill, !skills.length || skills.some((s) => s.name === d.skill)), ...skills.map((s): [string, string] => [s.name, s.name]), ...(d.skill && !skills.length ? [[d.skill, d.skill] as [string, string]] : [])]} />
        </Field>
        <Field id="s-project" label="Proje">
          <Pick id="s-project" value={d.projectId ?? NONE} onChange={(v) => set({ projectId: v === NONE ? null : v })}
            options={[[NONE, 'Projesiz'], ...missing(d.projectId, projects.some((p) => p.id === d.projectId)), ...projects.map((p): [string, string] => [p.id, p.name])]} />
        </Field>
        <Field id="s-tier" label="Model">
          <Pick id="s-tier" value={d.tier} onChange={(v) => set({ tier: v as Tier })} options={TIERS.map((t) => [t.value, t.label])} />
        </Field>
        <Field id="s-perm" label="Yetki" hint={d.permission === 'ask' ? 'Dosya yazarken de durur ve sizi bekler.' : 'Harcama, gönderme ve yayın her zaman onayınızı bekler.'}>
          <Pick id="s-perm" value={d.permission} onChange={(v) => set({ permission: v as Draft['permission'] })} options={[['auto', 'Kendin yap'], ['ask', 'Bana sor']]} />
        </Field>
      </div>

      {error && <PageError>{error}</PageError>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>Vazgeç</Button>
        <Button type="submit" disabled={!valid || busy}>{busy ? 'Kaydediliyor…' : id ? 'Kaydet' : 'Görevi oluştur'}</Button>
      </div>
    </form>
  )
}
