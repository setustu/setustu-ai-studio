'use client'
// Kullanım: iş ve token sayıları. Maliyet bilerek gösterilmez (uygulama yalnız Setüstü içi kullanımda).
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { RefreshCw } from 'lucide-react'
import { jobTitle, type Job, type Project, type Tier } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { TIERS } from './composer'
import { PageError, PageShell } from './page-shell'
import { compact, summarize, tokens } from './usage-stats'

const LIMIT = 100
const dayFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' })
const weekday = new Intl.DateTimeFormat('tr-TR', { weekday: 'short' })
const pct = (n: number) => `%${Math.round(n * 100)}`

export function UsageApp() {
  const [jobs, setJobs] = useState<Job[] | null>(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function load() {
    setLoading(true)
    try {
      const [j, p] = await Promise.all([api.jobs(LIMIT), api.projects().catch(() => [])])
      setJobs(j); setProjects(p); setError(null)
    } catch (e) { setJobs((j) => j ?? []); setError(String(e)) }
    setLoading(false)
  }
  useEffect(() => { void load() }, [])

  const s = useMemo(() => (jobs ? summarize(jobs) : null), [jobs])
  const top = useMemo(() => [...(jobs ?? [])].filter((j) => tokens(j) > 0).sort((a, b) => tokens(b) - tokens(a)).slice(0, 5), [jobs])
  const projectName = (id: string | null) => (id ? projects.find((p) => p.id === id)?.name ?? 'Silinmiş proje' : 'Projesiz')

  return (
    <PageShell current="usage" title="Kullanım"
      actions={<Button size="sm" variant="ghost" onClick={() => void load()} disabled={loading} aria-label="Yenile"><RefreshCw className={cn(loading && 'motion-safe:animate-spin')} />Yenile</Button>}>
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-8 md:px-8">
        <div className="grid gap-1">
          <h2 className="text-2xl font-semibold">Kullanım</h2>
          <p className="text-muted-foreground">Son {LIMIT} işin özeti: kaç iş açıldı, ne kadar token harcandı, hangi katman ve projede.</p>
        </div>

        {error && <PageError>Kullanım bilgisi alınamadı: {error}</PageError>}

        {!s ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden>{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
        ) : s.jobs === 0 && !error ? (
          <div className="rounded-xl border border-dashed px-6 py-10 text-center">
            <p className="font-medium">Henüz kullanım yok</p>
            <p className="mt-1 text-sm text-muted-foreground">İlk sohbet ya da iş başladığında burada görünür.</p>
            <Button asChild className="mt-4" variant="outline"><Link href="/">Yeni iş</Link></Button>
          </div>
        ) : (
          <>
            {s.tokens === 0 && (
              <p role="note" className="rounded-lg border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                Token sayıları 0 görünüyor: model ağ geçidi yanıtlarında kullanım bilgisi (<code className="font-mono text-xs">usage</code>) göndermiyor. Ağ geçidi bu alanı eklediğinde sayılar burada kendiliğinden dolar.
              </p>
            )}
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="İş" value={String(s.jobs)} sub={`${s.chat} sohbet · ${s.work} iş`} />
              <Stat label="Token" value={compact(s.tokens)} sub={`${compact(s.promptTokens)} giriş · ${compact(s.completionTokens)} çıkış`} />
              <Stat label="Tamamlanan" value={s.successRate === null ? 'yok' : pct(s.successRate)} sub="biten işler içinde" />
              <Stat label="Onay bekleyen" value={String(s.waiting)} sub={s.waiting ? 'yanıtınızı bekliyor' : 'bekleyen yok'} tone={s.waiting ? 'warning' : undefined} />
            </dl>

            <section aria-labelledby="u-days" className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 id="u-days" className="text-sm font-medium">Son 14 gün</h3>
                <span className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden>
                  <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-primary" />İş</span>
                  <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-primary/35" />Sohbet</span>
                </span>
              </div>
              <DayChart days={s.days} />
            </section>

            <div className="grid gap-8 lg:grid-cols-2">
              <section aria-labelledby="u-tier" className="flex flex-col gap-3">
                <h3 id="u-tier" className="text-sm font-medium">Model katmanına göre</h3>
                <Bars rows={(['e', 'd', 'g'] as Tier[]).map((t) => ({
                  key: t, label: TIERS.find((x) => x.value === t)!.label, jobs: s.byTier[t].jobs, tokens: s.byTier[t].tokens,
                }))} />
              </section>
              <section aria-labelledby="u-proj" className="flex flex-col gap-3">
                <h3 id="u-proj" className="text-sm font-medium">Projeye göre</h3>
                <Bars rows={[...s.byProject].sort((a, b) => b[1].tokens - a[1].tokens || b[1].jobs - a[1].jobs).slice(0, 6)
                  .map(([id, v]) => ({ key: id ?? 'none', label: projectName(id), href: id ? `/projeler?id=${id}` : undefined, ...v }))} />
              </section>
            </div>

            {top.length > 0 && (
              <section aria-labelledby="u-top" className="flex flex-col gap-3">
                <h3 id="u-top" className="text-sm font-medium">En çok token kullanan işler</h3>
                <ol className="flex flex-col divide-y rounded-xl border">
                  {top.map((j) => (
                    <li key={j.id}>
                      <Link href={`/?job=${j.id}`} className="flex items-center gap-3 px-3 py-2.5 text-sm outline-none hover:bg-accent/50 focus-visible:bg-accent">
                        <span className="min-w-0 flex-1 truncate">{jobTitle(j)}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">{j.mode === 'chat' ? 'Sohbet' : 'İş'}</span>
                        <span className="w-16 shrink-0 text-right font-mono text-xs tabular-nums">{compact(tokens(j))}</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </>
        )}
      </div>
    </PageShell>
  )
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: 'warning' }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border bg-card p-4">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('text-2xl font-semibold tabular-nums', tone === 'warning' && 'text-warning')}>{value}</dd>
      <dd className="text-xs text-muted-foreground">{sub}</dd>
    </div>
  )
}

function DayChart({ days }: { days: { date: string; chat: number; work: number }[] }) {
  const max = Math.max(1, ...days.map((d) => d.chat + d.work))
  const label = (date: string) => { const d = new Date(`${date}T12:00:00`); return { day: dayFmt.format(d), wd: weekday.format(d) } }
  return (
    <div className="rounded-xl border p-4">
      <div className="flex h-40 items-end gap-1.5" aria-hidden>
        {days.map((d) => {
          const total = d.chat + d.work
          const { day } = label(d.date)
          return (
            <div key={d.date} className="group relative flex h-full flex-1 flex-col justify-end" title={`${day}: ${d.work} iş, ${d.chat} sohbet`}>
              {total > 0 && <span className="mb-1 text-center font-mono text-[10px] text-muted-foreground tabular-nums">{total}</span>}
              <div className="flex flex-col overflow-hidden rounded-t-[3px]" style={{ height: `${(total / max) * 100}%` }}>
                <div className="bg-primary/35" style={{ flexGrow: d.chat }} />
                <div className="bg-primary" style={{ flexGrow: d.work }} />
              </div>
              {total === 0 && <div className="h-px bg-border" />}
            </div>
          )
        })}
      </div>
      <div className="mt-2 flex gap-1.5" aria-hidden>
        {days.map((d, i) => (
          <span key={d.date} className="flex-1 text-center text-[10px] text-muted-foreground">
            {i % 2 === days.length % 2 || i === days.length - 1 ? label(d.date).day : ''}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>Son 14 günde açılan işler</caption>
        <thead><tr><th scope="col">Gün</th><th scope="col">İş</th><th scope="col">Sohbet</th></tr></thead>
        <tbody>{days.map((d) => <tr key={d.date}><th scope="row">{label(d.date).wd} {label(d.date).day}</th><td>{d.work}</td><td>{d.chat}</td></tr>)}</tbody>
      </table>
    </div>
  )
}

function Bars({ rows }: { rows: { key: string; label: string; href?: string | undefined; jobs: number; tokens: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.tokens))
  return (
    <ul className="flex flex-col gap-3 rounded-xl border p-4">
      {rows.map((r) => (
        <li key={r.key} className="grid gap-1.5">
          <div className="flex items-baseline gap-2 text-sm">
            {r.href ? <Link href={r.href} className="truncate hover:underline">{r.label}</Link> : <span className="truncate">{r.label}</span>}
            <span className="ml-auto shrink-0 text-xs text-muted-foreground">{r.jobs} iş</span>
            <span className="w-16 shrink-0 text-right font-mono text-xs tabular-nums">{compact(r.tokens)}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full rounded-full bg-primary" style={{ width: `${(r.tokens / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  )
}
