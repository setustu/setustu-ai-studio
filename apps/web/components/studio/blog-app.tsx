'use client'
// Blog akışı: haftanın konuları, ayarlar ve yayımlanan makaleler (yalnız yönetici).
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ExternalLink, ListPlus, Pencil, Plus, Trash2, TriangleAlert, Zap } from 'lucide-react'
import { BLOG_AREA_LABEL, BlogArea, type BlogState, type BlogTopic, type BlogTopicInput, type BlogUpdate } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { PageError, PageShell } from './page-shell'
import { Toggle } from './toggle'

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const when = (iso: string) => new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
const dayText = (d: string) => new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${d}T00:00:00Z`))
const dayMonth = (d: string) => new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'long' }).format(new Date(`${d}T00:00:00Z`))
const DAYS = [[1, 'Pazartesi'], [2, 'Salı'], [3, 'Çarşamba'], [4, 'Perşembe'], [5, 'Cuma'], [6, 'Cumartesi'], [7, 'Pazar']] as const
const STATUS: Record<BlogTopic['status'], string> = { bekliyor: '', yaziliyor: 'Yazılıyor', bitti: 'Bitti', elendi: 'Elendi' }
const fieldClass = 'h-9 w-full rounded-md border bg-transparent px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50'

export function BlogApp() {
  const router = useRouter()
  const [s, setS] = useState<BlogState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  /** Düzenlenen konunun kimliği; yeni konu için "yeni". */
  const [editing, setEditing] = useState<string | null>(null)

  const load = useCallback(async () => {
    try { setS(await api.blog()); setError(null) } catch (e) { setError(message(e)) }
  }, [])
  useEffect(() => {
    void load()
    const t = setInterval(() => { if (!document.hidden) void load() }, 15_000)
    return () => clearInterval(t)
  }, [load])

  /** İşlemi yapar; sorun varsa metnini döner. */
  const act = async (f: () => Promise<BlogState>): Promise<string | null> => {
    setBusy(true)
    try { setS(await f()); return null } catch (e) { return message(e) } finally { setBusy(false) }
  }
  const save = (u: BlogUpdate) => act(() => api.updateBlog(u))
  const go = async (f: () => Promise<{ jobId: string }>) => {
    setBusy(true); setError(null)
    try { router.push(`/?job=${(await f()).jobId}`) } catch (e) { setError(message(e)); setBusy(false) }
  }
  const remove = async (t: BlogTopic) => {
    if (window.confirm(`"${t.title}" konusu listeden çıkarılsın mı?${t.date ? ' Yedek konu varsa bu güne o geçer.' : ''}`)) setError(await act(() => api.removeBlogTopic(t.id)))
  }

  const topics = [...(s?.plan?.topics ?? [])].sort((a, b) => (a.date ?? '9').localeCompare(b.date ?? '9'))
  return (
    <PageShell current="blog" title="Blog akışı"
      actions={s && (s.running
        ? <Button size="sm" variant="outline" asChild><Link href={`/?job=${s.running}`}>Çalışan işi izle</Link></Button>
        : <Button size="sm" variant="outline" disabled={busy} onClick={() => void go(() => api.planBlog())}><ListPlus />Konuları şimdi belirle</Button>)}>
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 md:px-8">
        <div className="grid gap-1">
          <h2 className="text-2xl font-semibold">Blog akışı</h2>
          <p className="max-w-2xl text-muted-foreground">
            Pazartesi haftanın konularını seçip size e-postalar. Yazı günlerinde makaleyi araştırır, Türkçe ve İngilizce yazar, denetletir, kapağını çizdirir ve onay ajanından geçerse yayımlar.
          </p>
        </div>
        {error && <PageError>{error}</PageError>}
        {s?.pausedReason && <Warning>{s.pausedReason}</Warning>}
        {!s ? !error && <div className="flex flex-col gap-3" aria-hidden>{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div> : (
          <>
            <Box title="Durum">
              <Toggle label="Otomatik çalışsın" on={s.enabled} disabled={busy} onChange={(enabled) => void save({ enabled }).then(setError)}
                hint={s.enabled && s.nextAt ? `Sıradaki iş: ${when(s.nextAt)}` : 'Kapalı. Yalnız siz başlattığınızda çalışır.'} />
              <Toggle label="Siteye gönder" on={s.publish} disabled={busy} onChange={(publish) => void save({ publish }).then(setError)}
                hint={s.publish ? `Onay ajanından geçen makale ${new URL(s.siteUrl).host} sitesinde yayımlanır. Konu listesi size ulaşmadan yazı çıkmaz.` : 'Kapalı. Makaleler taslak olarak iş listenize düşer, e-posta gitmez.'} />
              {!s.hasKey && <p className="text-sm text-muted-foreground">Site anahtarı <Link href="/haber-akisi" className="underline underline-offset-4">Haber akışı</Link> sayfasından girilir.</p>}
            </Box>

            <Box title="Haftanın konuları" hint={s.plan ? `${dayMonth(s.plan.week)} haftası. Yazılmaya başlamamış her konuyu değiştirebilir ya da çıkarabilirsiniz.` : 'Henüz konu belirlenmedi.'}>
              {s.plan?.mailError && <Warning>Konu e-postası gönderilemedi: {s.plan.mailError} Yarım saatte bir yeniden denenir; e-posta gitmeden yazı yayımlanmaz.</Warning>}
              {s.plan?.mailedAt && <p className="text-sm text-muted-foreground">E-posta gönderildi: {when(s.plan.mailedAt)}</p>}
              {topics.length > 0 && (
                <ul className="flex flex-col divide-y">
                  {topics.map((t) => (
                    <li key={t.id} className="py-3 first:pt-0 last:pb-0">
                      {editing === t.id
                        ? <TopicForm topic={t} busy={busy} onCancel={() => setEditing(null)} onSave={async (v) => { const e = await act(() => api.updateBlogTopic(t.id, v)); if (!e) setEditing(null); return e }} />
                        : (
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm text-muted-foreground">{t.date ? dayText(t.date) : 'Yedek'} · {BLOG_AREA_LABEL[t.area]}{STATUS[t.status] && ` · ${STATUS[t.status]}`}</p>
                              {t.jobId ? <Link href={`/?job=${t.jobId}`} className="font-medium underline-offset-4 hover:underline">{t.title}</Link> : <p className="font-medium">{t.title}</p>}
                              <p className="text-sm text-muted-foreground">Hedef arama: {t.query}</p>
                              <p className="mt-1 text-sm break-words">{t.note ?? t.why}</p>
                            </div>
                            {t.status === 'bekliyor' && (
                              <div className="flex shrink-0 max-sm:flex-col">
                                <Button size="icon" variant="ghost" disabled={busy || !!s.running} aria-label={`${t.title}: şimdi yaz`} title="Şimdi yaz" onClick={() => void go(() => api.writeBlogTopic(t.id))}><Zap /></Button>
                                <Button size="icon" variant="ghost" disabled={busy} aria-label={`${t.title}: düzenle`} title="Düzenle" onClick={() => setEditing(t.id)}><Pencil /></Button>
                                <Button size="icon" variant="ghost" disabled={busy} aria-label={`${t.title}: çıkar`} title="Çıkar" onClick={() => void remove(t)}><Trash2 /></Button>
                              </div>
                            )}
                          </div>
                        )}
                    </li>
                  ))}
                </ul>
              )}
              {s.plan && (editing === 'yeni'
                ? <TopicForm busy={busy} onCancel={() => setEditing(null)} onSave={async (v) => { const e = await act(() => api.addBlogTopic(v)); if (!e) setEditing(null); return e }} />
                : <div><Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing('yeni')}><Plus />Konu ekle</Button></div>)}
            </Box>

            <MailTo key={s.mailTo} s={s} save={save} busy={busy} />
            <Plan key={`${s.days.join()}-${s.time}-${s.planTime}`} s={s} save={save} busy={busy} />
            <Voice key={s.voice} s={s} save={save} busy={busy} />

            <Box title="Son makaleler">
              {!s.items.length ? <p className="text-sm text-muted-foreground">Henüz makale yok.</p> : (
                <ul className="flex flex-col divide-y">
                  {s.items.map((i) => (
                    <li key={`${i.at}-${i.title}`} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <Link href={`/?job=${i.jobId}`} className="font-medium underline-offset-4 hover:underline">{i.title}</Link>
                        <p className="text-sm text-muted-foreground">{when(i.at)} · {BLOG_AREA_LABEL[i.area]}{!i.url && ' · Taslak'}</p>
                      </div>
                      <div className="flex shrink-0">
                        {i.url && <SiteLink href={i.url} label="Türkçe" title={i.title} />}
                        {i.urlEn && <SiteLink href={i.urlEn} label="İngilizce" title={i.title} />}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Box>
            <Box title="İşler">
              {!s.runs.length ? <p className="text-sm text-muted-foreground">Henüz iş çalışmadı.</p> : (
                <ul className="flex flex-col gap-1.5 text-sm">
                  {s.runs.slice(0, 12).map((r, i) => (
                    <li key={`${r.at}-${i}`}>{r.jobId ? <Link href={`/?job=${r.jobId}`} className="underline-offset-4 hover:underline">{when(r.at)}</Link> : when(r.at)} <span className="text-muted-foreground">· {r.kind === 'konu' ? 'Konular' : 'Makale'} · {r.note ?? 'Çalışıyor'}</span></li>
                  ))}
                </ul>
              )}
            </Box>
          </>
        )}
      </div>
    </PageShell>
  )
}

const Warning = ({ children }: { children: ReactNode }) => (
  <p role="status" className="flex items-start gap-2 rounded-lg border px-3 py-2 text-sm text-warning"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /><span>{children}</span></p>
)
const SiteLink = ({ href, label, title }: { href: string; label: string; title: string }) => (
  <Button size="sm" variant="ghost" asChild><a href={href} target="_blank" rel="noreferrer" aria-label={`${title}: ${label} sayfayı aç`}><ExternalLink />{label}</a></Button>
)
function Box({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-xl border bg-card p-4 md:p-6">
      <div className="grid gap-0.5"><h3 className="font-medium">{title}</h3>{hint && <p className="text-sm text-muted-foreground">{hint}</p>}</div>
      {children}
    </section>
  )
}
const Label = ({ id, children }: { id: string; children: ReactNode }) => <label htmlFor={id} className="text-sm font-medium">{children}</label>

function TopicForm({ topic, busy, onSave, onCancel }: { topic?: BlogTopic; busy: boolean; onSave(v: BlogTopicInput): Promise<string | null>; onCancel(): void }) {
  const [area, setArea] = useState<BlogArea>(topic?.area ?? 'yapay-zeka')
  const [title, setTitle] = useState(topic?.title ?? '')
  const [query, setQuery] = useState(topic?.query ?? '')
  const [date, setDate] = useState(topic?.date ?? '')
  const [error, setError] = useState<string | null>(null)
  return (
    <form className="flex flex-col gap-4 rounded-lg border p-4" onSubmit={async (e) => { e.preventDefault(); setError(await onSave({ area, title: title.trim(), query: query.trim(), date: date || null })) }}>
      <div className="grid gap-1.5"><Label id="b-title">Konu</Label><Input id="b-title" required minLength={5} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus /></div>
      <div className="grid gap-1.5"><Label id="b-query">Hedef arama</Label><Input id="b-query" required minLength={2} maxLength={120} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Okurun arama kutusuna yazacağı söz" /></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5"><Label id="b-area">Alan</Label>
          <select id="b-area" className={fieldClass} value={area} onChange={(e) => setArea(e.target.value as BlogArea)}>{BlogArea.options.map((a) => <option key={a} value={a}>{BLOG_AREA_LABEL[a]}</option>)}</select></div>
        <div className="grid gap-1.5"><Label id="b-date">Gün (boşsa yedek)</Label><Input id="b-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
      </div>
      {error && <PageError>{error}</PageError>}
      <div className="flex justify-end gap-2"><Button type="button" size="sm" variant="ghost" onClick={onCancel}>Vazgeç</Button><Button type="submit" size="sm" disabled={busy}>Kaydet</Button></div>
    </form>
  )
}

type FormProps = { s: BlogState; save(u: BlogUpdate): Promise<string | null>; busy: boolean }
function Footer({ dirty, busy, error }: { dirty: boolean; busy: boolean; error: string | null }) {
  return (
    <>
      {error && <PageError>{error}</PageError>}
      <div className="flex justify-end"><Button type="submit" size="sm" disabled={!dirty || busy}>Kaydet</Button></div>
    </>
  )
}
function Plan({ s, save, busy }: FormProps) {
  const [days, setDays] = useState(s.days)
  const [time, setTime] = useState(s.time)
  const [planTime, setPlanTime] = useState(s.planTime)
  const [error, setError] = useState<string | null>(null)
  const dirty = days.join() !== s.days.join() || time !== s.time || planTime !== s.planTime
  return (
    <Box title="Yayın düzeni" hint="Seçtiğiniz her gün bir makale çıkar. Makale, konu listesi size gittikten en erken bir saat sonra başlar. Yeni günler bir sonraki konu listesinden başlayarak uygulanır.">
      <form className="flex flex-col gap-4" onSubmit={async (e) => { e.preventDefault(); setError(await save({ days, time, planTime })) }}>
        <fieldset className="grid gap-1.5">
          <legend className="mb-1.5 text-sm font-medium">Yazı günleri</legend>
          <div className="flex flex-wrap gap-2">
            {DAYS.map(([d, label]) => (
              <label key={d} className="flex h-9 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50">
                <input type="checkbox" className="accent-primary" checked={days.includes(d)} disabled={days.length === 1 && days.includes(d)} onChange={(e) => setDays(e.target.checked ? [...days, d].sort() : days.filter((x) => x !== d))} />{label}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5"><Label id="b-plan">Pazartesi konu saati</Label><Input id="b-plan" type="time" required value={planTime} onChange={(e) => setPlanTime(e.target.value.slice(0, 5))} /></div>
          <div className="grid gap-1.5"><Label id="b-time">Makale saati (İstanbul)</Label><Input id="b-time" type="time" required value={time} onChange={(e) => setTime(e.target.value.slice(0, 5))} /></div>
        </div>
        <Footer dirty={dirty} busy={busy} error={error} />
      </form>
    </Box>
  )
}
function MailTo({ s, save, busy }: FormProps) {
  const [to, setTo] = useState(s.mailTo)
  const [error, setError] = useState<string | null>(null)
  return (
    <Box title="Konu e-postası" hint="Haftanın konuları belirlenince bu adrese gönderilir.">
      <form className="flex flex-col gap-4" onSubmit={async (e) => { e.preventDefault(); setError(await save({ mailTo: to.trim() })) }}>
        <div className="grid gap-1.5"><Label id="b-mail">Alıcı</Label><Input id="b-mail" type="email" autoComplete="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="ad@ornek.com" className="sm:max-w-sm" /></div>
        {!s.mailReady && <p className="text-sm text-muted-foreground">Gönderim hesabı henüz tanımlı değil: <Link href="/ayarlar#eposta" className="underline underline-offset-4">Ayarlar, E-posta</Link></p>}
        <Footer dirty={to.trim() !== s.mailTo} busy={busy} error={error} />
      </form>
    </Box>
  )
}
function Voice({ s, save, busy }: FormProps) {
  const [voice, setVoice] = useState(s.voice)
  const [error, setError] = useState<string | null>(null)
  return (
    <Box title="Blog dili" hint="Yazar ajan her makaleyi bu profile göre yazar. Beğenmediğiniz bir anlatımı burada tarif edin; sonraki makaleden başlayarak uygulanır.">
      <form className="flex flex-col gap-4" onSubmit={async (e) => { e.preventDefault(); setError(await save({ voice })) }}>
        <Textarea aria-label="Blog dili" value={voice} maxLength={12000} rows={10} required onChange={(e) => setVoice(e.target.value)} className="max-h-96" />
        <Footer dirty={voice.trim() !== s.voice.trim()} busy={busy} error={error} />
      </form>
    </Box>
  )
}
