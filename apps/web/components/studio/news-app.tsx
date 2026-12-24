'use client'
// Haber akışı: kaynakları tarayan, haberi yazan ve siteye gönderen turların ayarı ve geçmişi (yalnız yönetici).
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ExternalLink, TriangleAlert, X, Zap } from 'lucide-react'
import { NEWS_CATEGORY_LABEL, type NewsState, type NewsUpdate } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { PageError, PageShell } from './page-shell'

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const when = (iso: string) => new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

export function NewsApp() {
  const router = useRouter()
  const [s, setS] = useState<NewsState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try { setS(await api.news()); setError(null) } catch (e) { setError(message(e)) }
  }, [])
  useEffect(() => {
    void load()
    const t = setInterval(() => { if (!document.hidden) void load() }, 15_000)
    return () => clearInterval(t)
  }, [load])

  /** Kaydeder; sorun varsa metnini döner. */
  const save = async (u: NewsUpdate): Promise<string | null> => {
    setBusy(true)
    try { setS(await api.updateNews(u)); return null } catch (e) { return message(e) } finally { setBusy(false) }
  }
  const flip = async (u: NewsUpdate) => setError(await save(u))
  const start = async () => {
    setBusy(true); setError(null)
    try { router.push(`/?job=${(await api.runNews(1)).jobId}`) } catch (e) { setError(message(e)); setBusy(false) }
  }

  const failing = s?.sources.filter((x) => x.error) ?? []
  return (
    <PageShell current="news" title="Haber akışı"
      actions={s && (s.running
        ? <Button size="sm" variant="outline" asChild><Link href={`/?job=${s.running}`}>Çalışan turu izle</Link></Button>
        : <Button size="sm" variant="outline" disabled={busy} onClick={() => void start()}><Zap />{s.publish ? 'Şimdi 1 haber yayımla' : 'Şimdi 1 taslak hazırla'}</Button>)}>
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 md:px-8">
        <div className="grid gap-1">
          <h2 className="text-2xl font-semibold">Haber akışı</h2>
          <p className="max-w-2xl text-muted-foreground">
            Kaynakları tarar, konuyu araştırır, haberi Setüstü’nün diliyle yazar, ayrı bir ajana denetletir ve görsellerini ChatGPT’ye çizdirir.
          </p>
        </div>
        {error && <PageError>{error}</PageError>}
        {s?.pausedReason && <p role="status" className="flex items-start gap-2 rounded-lg border px-3 py-2 text-sm text-warning"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{s.pausedReason}</p>}
        {!s ? !error && <div className="flex flex-col gap-3" aria-hidden>{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div> : (
          <>
            <Box title="Durum">
              <Toggle label="Otomatik çalışsın" on={s.enabled} disabled={busy} onChange={(enabled) => void flip({ enabled })}
                hint={s.enabled && s.nextRunAt ? `Sıradaki tur: ${when(s.nextRunAt)}` : 'Kapalı. Yalnız siz başlattığınızda çalışır.'} />
              <Toggle label="Siteye gönder" on={s.publish} disabled={busy} onChange={(publish) => void flip({ publish })}
                hint={s.publish ? `Denetimden geçen haber onay beklemeden ${new URL(s.siteUrl).host} sitesinde yayımlanır.` : 'Kapalı. Haberler taslak olarak iş listenize düşer.'} />
            </Box>
            <Plan key={`${s.daily}-${s.min}-${s.times.join()}`} s={s} save={save} busy={busy} />
            <Connection key={`${s.siteUrl}-${s.hasKey}`} s={s} save={save} busy={busy} />
            <Voice key={s.voice} s={s} save={save} busy={busy} />

            <Box title="Son haberler">
              {!s.items.length ? <p className="text-sm text-muted-foreground">Henüz haber yok.</p> : (
                <ul className="flex flex-col divide-y">
                  {s.items.map((i) => (
                    <li key={`${i.at}-${i.title}`} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <Link href={`/?job=${i.jobId}`} className="font-medium underline-offset-4 hover:underline">{i.title}</Link>
                        <p className="text-sm text-muted-foreground">{when(i.at)} · {NEWS_CATEGORY_LABEL[i.category]}{!i.url && ' · Taslak'}</p>
                      </div>
                      {i.url && <Button size="sm" variant="ghost" asChild><a href={i.url} target="_blank" rel="noreferrer" aria-label={`${i.title}: sitede aç`}><ExternalLink /><span className="max-sm:hidden">Sitede aç</span></a></Button>}
                    </li>
                  ))}
                </ul>
              )}
            </Box>
            <Box title="Turlar">
              {!s.runs.length ? <p className="text-sm text-muted-foreground">Henüz tur çalışmadı.</p> : (
                <ul className="flex flex-col gap-1.5 text-sm">
                  {s.runs.slice(0, 12).map((r, i) => {
                    const text = r.note ?? (r.jobId === s.running ? 'Çalışıyor' : `${r.done} haber, ${r.skipped} konu elendi`)
                    return <li key={`${r.at}-${i}`}>{r.jobId ? <Link href={`/?job=${r.jobId}`} className="underline-offset-4 hover:underline">{when(r.at)}</Link> : when(r.at)} <span className="text-muted-foreground">· {text}</span></li>
                  })}
                </ul>
              )}
            </Box>
            <details className="rounded-xl border bg-card p-4 text-sm md:p-6">
              <summary className="cursor-pointer rounded-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {s.sources.length} kaynak{failing.length ? `, ${failing.length} tanesi son turda okunamadı` : ''}
              </summary>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {s.sources.map((x) => (
                  <li key={x.url} className="min-w-0">
                    <a href={x.url} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">{x.name}</a>
                    {x.error && <p className="text-xs break-words text-warning">{x.error}</p>}
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}
      </div>
    </PageShell>
  )
}

function Box({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-xl border bg-card p-4 md:p-6">
      <div className="grid gap-0.5"><h3 className="font-medium">{title}</h3>{hint && <p className="text-sm text-muted-foreground">{hint}</p>}</div>
      {children}
    </section>
  )
}

function Toggle({ label, hint, on, disabled, onChange }: { label: string; hint: string; on: boolean; disabled: boolean; onChange(v: boolean): void }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0"><p className="text-sm font-medium">{label}</p><p className="text-sm text-muted-foreground">{hint}</p></div>
      <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
        className={cn('relative h-6 w-11 shrink-0 rounded-full border outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-60', on ? 'border-primary bg-primary' : 'bg-muted')}>
        <span aria-hidden className={cn('absolute top-1/2 left-0.5 size-4.5 -translate-y-1/2 rounded-full bg-background shadow-sm ring-1 ring-border transition-transform motion-reduce:transition-none', on && 'translate-x-5')} />
      </button>
    </div>
  )
}

type FormProps = { s: NewsState; save(u: NewsUpdate): Promise<string | null>; busy: boolean }

function Footer({ dirty, busy, error }: { dirty: boolean; busy: boolean; error: string | null }) {
  return (
    <>
      {error && <PageError>{error}</PageError>}
      <div className="flex justify-end"><Button type="submit" size="sm" disabled={!dirty || busy}>Kaydet</Button></div>
    </>
  )
}
const Label = ({ id, children }: { id: string; children: ReactNode }) => <label htmlFor={id} className="text-sm font-medium">{children}</label>

function Plan({ s, save, busy }: FormProps) {
  const [daily, setDaily] = useState(String(s.daily))
  const [min, setMin] = useState(String(s.min))
  const [times, setTimes] = useState(s.times)
  const [add, setAdd] = useState('')
  const [error, setError] = useState<string | null>(null)
  const dirty = daily !== String(s.daily) || min !== String(s.min) || times.join() !== s.times.join()
  return (
    <Box title="Günlük plan" hint="Hedef turlara bölünür, eksik kalan sonraki tura eklenir. Yeterli iyi haber yoksa gün daha az haberle kapanır; en az sayının altında kalma riski varsa son iki turda arama genişler. Yayın kuralları gevşemez.">
      <form className="flex flex-col gap-4" onSubmit={async (e) => { e.preventDefault(); setError(await save({ daily: Number(daily), min: Number(min), times })) }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5"><Label id="n-daily">Günlük hedef</Label><Input id="n-daily" type="number" min={1} max={20} required value={daily} onChange={(e) => setDaily(e.target.value)} /></div>
          <div className="grid gap-1.5"><Label id="n-min">En az</Label><Input id="n-min" type="number" min={0} max={20} required value={min} onChange={(e) => setMin(e.target.value)} /></div>
        </div>
        <div className="grid gap-1.5">
          <Label id="n-add">Saatler (İstanbul)</Label>
          <div className="flex flex-wrap items-center gap-2">
            {times.map((t) => (
              <span key={t} className="inline-flex h-9 items-center gap-1 rounded-md border pl-3 text-sm tabular-nums">{t}
                <button type="button" aria-label={`${t} saatini kaldır`} disabled={times.length === 1} onClick={() => setTimes(times.filter((x) => x !== t))} className="grid size-8 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-40"><X className="size-3.5" aria-hidden /></button>
              </span>
            ))}
            {times.length < 8 && <>
              <Input id="n-add" type="time" value={add} onChange={(e) => setAdd(e.target.value.slice(0, 5))} className="w-28" />
              <Button type="button" variant="outline" disabled={!add} onClick={() => { setTimes([...new Set([...times, add])].sort()); setAdd('') }}>Ekle</Button>
            </>}
          </div>
        </div>
        <Footer dirty={dirty} busy={busy} error={error} />
      </form>
    </Box>
  )
}

function Connection({ s, save, busy }: FormProps) {
  const [url, setUrl] = useState(s.siteUrl)
  const [key, setKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const dirty = url.trim() !== s.siteUrl || !!key.trim()
  return (
    <Box title="Site bağlantısı" hint="Anahtarı sitenin panelinde Haberler sayfasından üretin. Anahtar yalnız haber eklemeye yarar ve kaydedildikten sonra burada gösterilmez.">
      <form className="flex flex-col gap-4" onSubmit={async (e) => { e.preventDefault(); setError(await save({ siteUrl: url, ...(key.trim() ? { key } : {}) })) }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5"><Label id="n-url">Site adresi</Label><Input id="n-url" type="url" required value={url} onChange={(e) => setUrl(e.target.value)} /></div>
          <div className="grid gap-1.5"><Label id="n-key">Anahtar</Label><Input id="n-key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={s.hasKey ? 'Kayıtlı, değiştirmek için yazın' : 'Henüz girilmedi'} /></div>
        </div>
        <Footer dirty={dirty} busy={busy} error={error} />
      </form>
    </Box>
  )
}

function Voice({ s, save, busy }: FormProps) {
  const [voice, setVoice] = useState(s.voice)
  const [error, setError] = useState<string | null>(null)
  return (
    <Box title="Haber dili" hint="Yazar ajan her haberi bu profile göre yazar. Beğenmediğiniz bir anlatımı burada tarif edin; sonraki haberden başlayarak uygulanır.">
      <form className="flex flex-col gap-4" onSubmit={async (e) => { e.preventDefault(); setError(await save({ voice })) }}>
        <Textarea aria-label="Haber dili" value={voice} maxLength={12000} rows={10} required onChange={(e) => setVoice(e.target.value)} className="max-h-96" />
        <Footer dirty={voice.trim() !== s.voice.trim()} busy={busy} error={error} />
      </form>
    </Box>
  )
}
