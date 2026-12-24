'use client'
// Sosyal medya hesapları: ekleme, günlük düzen, yayın yöntemi ve hesabın son gönderileri (yalnız yönetici).
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { ExternalLink, MoreHorizontal, Pencil, Plug, Plus, Share2, Trash2, TriangleAlert, Zap } from 'lucide-react'
import {
  SOCIAL_KIND_LABEL, SOCIAL_METHOD_LABEL, SOCIAL_PLATFORM_LABEL, SocialPlatform, VIDEO_PLATFORMS, socialTimes,
  type SocialAccount, type SocialAccountInput, type SocialAccountUpdate, type SocialItem, type SocialMethod, type SocialState,
} from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { PageError, PageShell } from './page-shell'
import { Field, Pick } from './schedules-app'
import { Toggle } from './toggle'

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const date = (iso: string, time = true) => new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', ...(time ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(new Date(iso))
const isVideo = (p: SocialPlatform) => VIDEO_PLATFORMS.includes(p)

const METHOD_HINT: Record<SocialMethod, string> = {
  otomatik: 'Onay ajanından geçen gönderi size sorulmadan yayımlanır.',
  chrome: "Studio taslağı hazırlar. Paylaşımı Claude, sizin Chrome'unuzdan yapar; bunun için o hesaba Claude'da ayrı bir görev kurulmuş olmalı.",
  elle: 'Studio taslağı hazırlar, siz paylaşırsınız.',
}
/** Platformun anahtarı nereden alınır. */
const TOKEN_HELP: Partial<Record<SocialPlatform, string>> = {
  instagram: 'Meta geliştirici panelinde Instagram bölümündeki “Generate token” düğmesinden alınır.',
}

type Draft = Omit<SocialAccountInput, 'brand'> & { own: boolean; brandName: string; about: string }
const blank: Draft = { platform: 'instagram', handle: '', url: '', own: true, brandName: '', about: '', language: 'tr', perDay: 1, from: '09:00', to: '18:00', method: 'elle', guidance: '' }
const toDraft = (a: SocialAccount): Draft => ({
  platform: a.platform, handle: a.handle, url: a.url, own: !a.brand, brandName: a.brand?.name ?? '', about: a.brand?.about ?? '',
  language: a.language, perDay: a.perDay, from: a.from, to: a.to, method: a.method, guidance: a.guidance,
})
const toInput = ({ own, brandName, about, ...d }: Draft): SocialAccountInput => ({ ...d, handle: d.handle.trim(), url: d.url.trim(), brand: own ? null : { name: brandName, about } })

export function SocialApp() {
  const [s, setS] = useState<SocialState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState<SocialAccount | 'yeni' | null>(null)
  const load = useCallback(async () => { try { setS(await api.social()); setError(null) } catch (e) { setError(message(e)) } }, [])
  useEffect(() => {
    void load()
    const t = setInterval(() => { if (!document.hidden) void load() }, 30_000)
    return () => clearInterval(t)
  }, [load])

  return (
    <PageShell current="social" title="Sosyal medya" actions={s && !form && <Button size="sm" onClick={() => setForm('yeni')}><Plus />Hesap ekle</Button>}>
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 md:px-8">
        <div className="grid gap-1">
          <h2 className="text-2xl font-semibold">Sosyal medya hesapları</h2>
          <p className="max-w-2xl text-muted-foreground">Studio her hesap için kendi saatlerinde, platformuna uygun metin ve görsel hazırlar. Yeni hesap kapalı eklenir; siz açana kadar gönderi hazırlanmaz.</p>
        </div>
        {error && <PageError>{error}</PageError>}
        {form ? (
          <AccountForm key={form === 'yeni' ? 'yeni' : form.id} account={form === 'yeni' ? null : form} onClose={() => setForm(null)} onSaved={(n) => { setS(n); setForm(null) }} />
        ) : s === null ? (!error && (
          <div className="flex flex-col gap-3" aria-hidden>{[0, 1].map((i) => <Skeleton key={i} className="h-40 rounded-xl" />)}</div>
        )) : s.accounts.length === 0 ? (
          <div className="flex flex-col items-start gap-3 rounded-xl border bg-card p-6">
            <Share2 className="size-5 text-muted-foreground" aria-hidden />
            <p>Henüz hesap yok. Yönetmek istediğiniz ilk hesabı ekleyin.</p>
            <Button size="sm" onClick={() => setForm('yeni')}><Plus />Hesap ekle</Button>
          </div>
        ) : (
          <ul className="flex flex-col gap-4">
            {s.accounts.map((a) => <Card key={a.id} a={a} items={s.items.filter((i) => i.accountId === a.id)} onChange={setS} onEdit={() => setForm(a)} />)}
          </ul>
        )}
      </div>
    </PageShell>
  )
}

function Card({ a, items, onChange, onEdit }: { a: SocialAccount; items: SocialItem[]; onChange(s: SocialState): void; onEdit(): void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [panel, setPanel] = useState<'sil' | 'bagla' | null>(null)
  const [token, setToken] = useState('')
  const [job, setJob] = useState<string | null>(null)
  const video = isVideo(a.platform)
  async function act(f: () => Promise<SocialState | void>): Promise<void> {
    setBusy(true); setError(null)
    try { const n = await f(); if (n) onChange(n); setPanel(null); setToken('') } catch (e) { setError(message(e)) } finally { setBusy(false) }
  }
  const update = (u: SocialAccountUpdate) => act(() => api.updateSocialAccount(a.id, u))
  const name = `${SOCIAL_PLATFORM_LABEL[a.platform]} @${a.handle}`
  return (
    <li className="flex flex-col gap-4 rounded-xl border bg-card p-4 md:p-6">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="font-medium break-words">
            {a.url ? <a href={a.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{name}<ExternalLink className="size-3.5 shrink-0" aria-hidden /></a> : name}
          </h3>
          <p className="text-sm text-muted-foreground">{a.brand?.name ?? 'Setüstü'} · {a.language === 'tr' ? 'Türkçe' : 'İngilizce'} · Yayın: {SOCIAL_METHOD_LABEL[a.method]}</p>
        </div>
        {!video && <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(async () => { setJob((await api.runSocialAccount(a.id)).jobId) })} aria-label={`${name}: şimdi bir taslak hazırla`}><Zap /><span className="max-sm:hidden">Taslak hazırla</span></Button>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="size-8" aria-label={`${name}: işlemler`}><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem onSelect={onEdit}><Pencil />Düzenle</DropdownMenuItem>
            {a.connectable && <DropdownMenuItem onSelect={() => { setPanel('bagla'); setError(null) }}><Plug />Platform bağlantısı</DropdownMenuItem>}
            <DropdownMenuItem variant="destructive" onSelect={() => setPanel('sil')}><Trash2 />Hesabı kaldır</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {video
        ? <p className="text-sm text-muted-foreground">Bu hesap kayıtlı. Studio henüz video üretmediği için gönderi hazırlanamıyor.</p>
        : <Toggle label="Gönderi hazırla" on={a.active} disabled={busy} onChange={(active) => void update({ active })}
            hint={a.active ? `Her gün ${socialTimes(a.perDay, a.from, a.to).join(', ')}.${a.nextRunAt ? ` Sıradaki: ${date(a.nextRunAt)}.` : ''}` : `Kapalı. Açınca her gün ${socialTimes(a.perDay, a.from, a.to).join(', ')} saatlerinde hazırlanır.`} />}
      {job && <p role="status" className="text-sm">Taslak hazırlanıyor. <Link href={`/?job=${job}`} className="underline underline-offset-4">İşi izle</Link></p>}
      {a.pausedReason && <p className="flex items-start gap-2 text-sm text-warning"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{a.pausedReason}</p>}
      {a.problem && <p role="status" className="flex items-start gap-2 text-sm text-warning"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{a.problem}</p>}
      {panel === 'bagla' && (
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void update({ token }) }} className="grid gap-1.5 border-t pt-4">
          {a.connected && <p className="text-sm">@{a.connected} bağlı.{a.expiresAt && ` Bağlantı ${date(a.expiresAt, false)} tarihine kadar geçerli, kendiliğinden yenilenir.`}</p>}
          <label htmlFor={`t-${a.id}`} className="text-sm font-medium">Erişim anahtarı</label>
          <div className="flex flex-wrap gap-2">
            <Input id={`t-${a.id}`} type="password" autoComplete="off" autoFocus aria-describedby={`t-${a.id}-h`} value={token} onChange={(e) => setToken(e.target.value)} className="min-w-48 flex-1" />
            <Button type="submit" disabled={busy || !token.trim()}>{busy ? 'Deneniyor…' : 'Bağla'}</Button>
            <Button type="button" variant="ghost" onClick={() => { setPanel(null); setToken('') }}>Vazgeç</Button>
          </div>
          <p id={`t-${a.id}-h`} className="text-xs text-muted-foreground">Yalnız otomatik yayın için gerekir. {TOKEN_HELP[a.platform]} Kaydedildikten sonra burada gösterilmez.</p>
          {a.connected && <Button type="button" size="sm" variant="ghost" className="justify-self-start text-destructive" disabled={busy} onClick={() => void update({ token: '' })}>Bağlantıyı kaldır</Button>}
        </form>
      )}
      {panel === 'sil' && (
        <div className="flex flex-wrap items-center gap-2 border-t pt-4">
          <p className="text-sm">Hesap Studio'dan kaldırılsın mı? Zamanlanmış görevi de silinir. {SOCIAL_PLATFORM_LABEL[a.platform]} hesabınıza dokunulmaz.</p>
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => void act(() => api.deleteSocialAccount(a.id))}>Kaldır</Button>
          <Button size="sm" variant="ghost" autoFocus onClick={() => setPanel(null)}>Vazgeç</Button>
        </div>
      )}
      {error && <PageError>{error}</PageError>}
      {items.length > 0 && (
        <details className="border-t pt-3 text-sm">
          <summary className="cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">Son hazırlananlar</summary>
          <ul className="mt-2 flex flex-col gap-2">
            {items.slice(0, 8).map((i) => (
              <li key={`${i.at}-${i.title}`}>
                <Link href={`/?job=${i.jobId}`} className="underline-offset-4 hover:underline">{i.title}</Link>
                <p className="flex flex-wrap gap-x-2 text-muted-foreground">
                  <span>{date(i.at)} · {SOCIAL_KIND_LABEL[i.kind]}</span>
                  {i.posts.map((p) => (p.url
                    ? <a key={p.platform} href={p.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">Yayımlandı<ExternalLink className="size-3" aria-hidden /></a>
                    : <span key={p.platform}>Yayımlandı</span>))}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  )
}

function AccountForm({ account, onClose, onSaved }: { account: SocialAccount | null; onClose(): void; onSaved(s: SocialState): void }) {
  const [d, setD] = useState<Draft>(account ? toDraft(account) : blank)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const top = useRef<HTMLFormElement>(null)
  useEffect(() => { top.current?.scrollIntoView({ block: 'nearest' }) }, [])
  const set = (p: Partial<Draft>) => { setD((x) => ({ ...x, ...p })); setError(null) }
  const times = d.from && d.to ? socialTimes(d.perDay, d.from, d.to) : []
  const valid = d.handle.trim() && times.length > 0 && (d.own || (d.brandName.trim() && d.about.trim().length >= 40))
  // Otomatik yalnız bağlantısı kurulmuş hesapta seçilebilir.
  const methods: SocialMethod[] = account?.connected || d.method === 'otomatik' ? ['otomatik', 'chrome', 'elle'] : ['chrome', 'elle']

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true); setError(null)
    try { onSaved(account ? await api.updateSocialAccount(account.id, toInput(d)) : await api.createSocialAccount(toInput(d))) } catch (err) { setError(message(err)); setBusy(false) }
  }
  return (
    <form ref={top} onSubmit={save} aria-label={account ? 'Hesabı düzenle' : 'Yeni hesap'} className="flex flex-col gap-5 rounded-xl border bg-card p-4 md:p-6">
      <h3 className="font-medium">{account ? 'Hesabı düzenle' : 'Yeni hesap'}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="a-platform" label="Platform" {...(isVideo(d.platform) ? { hint: 'Hesap kaydedilir. Studio henüz video üretmediği için gönderi hazırlanmaz.' } : {})}>
          <Pick id="a-platform" value={d.platform} onChange={(v) => set({ platform: v as SocialPlatform })} options={SocialPlatform.options.map((p) => [p, SOCIAL_PLATFORM_LABEL[p]])} />
        </Field>
        <Field id="a-handle" label="Hesap adı"><Input id="a-handle" value={d.handle} maxLength={100} required autoFocus autoComplete="off" onChange={(e) => set({ handle: e.target.value })} placeholder="Örnek: setustucom" /></Field>
        <div className="sm:col-span-2"><Field id="a-url" label="Bağlantısı (isteğe bağlı)"><Input id="a-url" type="url" value={d.url} maxLength={300} onChange={(e) => set({ url: e.target.value })} placeholder="https://" /></Field></div>
      </div>
      <fieldset className="grid gap-4 border-t pt-5">
        <legend className="sr-only">Marka</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="a-own" label="Marka" hint={d.own ? 'Setüstü sitesindeki bilgiler, haberler ve amblem kullanılır.' : 'Ajanlar yalnız aşağıdaki tanıtımı bilir. Görselde logo kullanılmaz.'}>
            <Pick id="a-own" value={d.own ? 'setustu' : 'baska'} onChange={(v) => set({ own: v === 'setustu' })} options={[['setustu', 'Setüstü'], ['baska', 'Başka bir marka']]} />
          </Field>
          <Field id="a-lang" label="Gönderi dili"><Pick id="a-lang" value={d.language} onChange={(v) => set({ language: v as Draft['language'] })} options={[['tr', 'Türkçe'], ['en', 'İngilizce']]} /></Field>
        </div>
        {!d.own && <>
          <Field id="a-brand" label="Marka adı"><Input id="a-brand" value={d.brandName} maxLength={80} required onChange={(e) => set({ brandName: e.target.value })} /></Field>
          <Field id="a-about" label="Markayı anlatın" hint="Ne yapıyor, kime sesleniyor, öne çıkan yanı ne? Tanıtım gönderileri yalnız buradan yazılır.">
            <Textarea id="a-about" aria-describedby="a-about-h" value={d.about} minLength={40} maxLength={4000} rows={5} required onChange={(e) => set({ about: e.target.value })} />
          </Field>
        </>}
      </fieldset>
      {!isVideo(d.platform) && <fieldset className="grid gap-4 border-t pt-5">
        <legend className="sr-only">Günlük düzen ve yayın</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="a-count" label="Günde kaç gönderi"><Pick id="a-count" value={String(d.perDay)} onChange={(v) => set({ perDay: Number(v) })} options={[1, 2, 3, 4, 5].map((n) => [String(n), String(n)])} /></Field>
          <Field id="a-from" label="En erken"><Input id="a-from" type="time" value={d.from} required onChange={(e) => set({ from: e.target.value.slice(0, 5) })} /></Field>
          <Field id="a-to" label="En geç"><Input id="a-to" type="time" value={d.to} required onChange={(e) => set({ to: e.target.value.slice(0, 5) })} /></Field>
        </div>
        <p role="status" className={times.length ? 'text-sm text-muted-foreground' : 'text-sm text-destructive'}>{times.length ? `Hazırlama saatleri: ${times.join(', ')}` : 'Bu saat aralığı seçilen gönderi sayısına yetmiyor.'}</p>
        <Field id="a-method" label="Nasıl paylaşılacak" hint={METHOD_HINT[d.method]}>
          <Pick id="a-method" value={d.method} onChange={(v) => set({ method: v as SocialMethod })} options={methods.map((m) => [m, SOCIAL_METHOD_LABEL[m]])} />
        </Field>
        <Field id="a-guide" label="Yönlendirmeniz (isteğe bağlı)" hint="Konu seçen ve yazan ajanlar her gönderide bunu okur. Fiyat ve müşteri adı hiçbir gönderide yazılmaz.">
          <Textarea id="a-guide" aria-describedby="a-guide-h" value={d.guidance} maxLength={4000} rows={3} onChange={(e) => set({ guidance: e.target.value })} />
        </Field>
      </fieldset>}
      {error && <PageError>{error}</PageError>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>Vazgeç</Button>
        <Button type="submit" disabled={!valid || busy}>{busy ? 'Kaydediliyor…' : account ? 'Kaydet' : 'Hesabı ekle'}</Button>
      </div>
    </form>
  )
}
