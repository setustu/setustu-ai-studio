'use client'
// Ayarlar: telefona kurulum, bildirimler, kendiliğinden yazma, açık cihazlar ve hesap.
import { useCallback, useEffect, useId, useState, type ReactNode } from 'react'
import { BellRing, ChevronDown, Download, ExternalLink, Loader2, LogOut, Share, SquarePlus, Trash2 } from 'lucide-react'
import { MESSENGER_NAME, type AccountDevice, type MessengerPrefs, type MessengerReminder, type MessengerSettings, roomById, ROOMS } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { CompanyField } from '@/components/studio/company-field'
import { SetprojectField } from '@/components/studio/setproject-field'
import { RoomAvatar } from './room-avatar'
import { api, logout, me } from '@/lib/api'
import { getTheme, setTheme, type ThemeMode } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { disablePush, enablePush, install, installWay, pushState, subscription, watchInstall, type InstallWay, type PushState } from './push'

const THEMES: { id: ThemeMode; label: string }[] = [{ id: 'light', label: 'Açık' }, { id: 'dark', label: 'Koyu' }, { id: 'system', label: 'Cihazınki' }]
const DATE = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
const at = (iso: string) => DATE.format(new Date(iso))

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="grid gap-3"><h2 className="text-lg font-semibold">{title}</h2>{children}</section>
}

function Toggle({ label, hint, on, onChange }: { label: ReactNode; hint?: string | undefined; on: boolean; onChange(v: boolean): void }) {
  const id = useId()
  return (
    <button type="button" role="switch" aria-checked={on} aria-describedby={hint ? id : undefined} onClick={() => onChange(!on)}
      className="flex min-h-11 w-full items-center justify-between gap-4 rounded-lg text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
      <span className="min-w-0"><span className="block">{label}</span>{hint && <span id={id} className="block text-sm text-muted-foreground">{hint}</span>}</span>
      <span aria-hidden className={cn('flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5 transition-colors motion-reduce:transition-none', on ? 'justify-end border-primary bg-primary' : 'justify-start border-input bg-secondary')}>
        <span className={cn('size-5.5 rounded-full', on ? 'bg-primary-foreground' : 'bg-muted-foreground')} />
      </span>
    </button>
  )
}

function TimeField({ label, value, onChange }: { label: string; value: string; onChange(v: string): void }) {
  return (
    <label className="flex items-center gap-2 text-sm">{label}
      <input type="time" value={value} onChange={(e) => { if (e.target.value) onChange(e.target.value) }}
        className="h-11 rounded-lg border bg-card px-2 text-base dark:scheme-dark outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" />
    </label>
  )
}

export function useInstallWay(): InstallWay | null {
  const [way, setWay] = useState<InstallWay | null>(null)
  useEffect(() => { const read = () => setWay(installWay()); read(); return watchInstall(read) }, [])
  return way
}

export function InstallHelp({ way }: { way: InstallWay }) {
  if (way === 'button') return <Button className="h-11 justify-self-start" onClick={() => void install()}><Download />Telefona kur</Button>
  if (way === 'android') return <p>Tarayıcının menüsünü aç ve "Ana ekrana ekle" ya da "Uygulamayı yükle" seçeneğine dokun.</p>
  if (way !== 'ios') return null
  return (
    <ol className="grid gap-3">
      <li className="flex items-center gap-3"><Share className="size-6 shrink-0 text-primary" aria-hidden /><span>1. Paylaş düğmesine dokun. Göremiyorsan üç noktalı menünün içindedir.</span></li>
      <li className="flex items-center gap-3"><SquarePlus className="size-6 shrink-0 text-primary" aria-hidden /><span>2. "Ana Ekrana Ekle" seçeneğine dokun.</span></li>
      <li className="flex items-center gap-3"><BellRing className="size-6 shrink-0 text-primary" aria-hidden /><span>3. Uygulamayı ana ekrandan aç, giriş yap ve Ayarlar'dan bildirimleri aç.</span></li>
    </ol>
  )
}

export function Prefs() {
  const [data, setData] = useState<MessengerSettings | null>(null)
  const [devices, setDevices] = useState<AccountDevice[]>([])
  const [email, setEmail] = useState<string | null>(null)
  const [theme, setMode] = useState<ThemeMode>('system')
  const [push, setPush] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null)
  const way = useInstallWay()

  const loadDevices = useCallback(async () => setDevices(await api.devices()), [])
  /** Düğme işlemi: sürerken kilitlenir, sonucu ya da hatası yazılır. */
  const run = useCallback(async (f: () => Promise<string | void>) => {
    setBusy(true); setNote(null)
    try { const text = await f(); if (text) setNote({ text, bad: false }) } catch (e) { setNote({ text: (e as Error).message || 'İşlem tamamlanamadı.', bad: true }) }
    setBusy(false)
  }, [])

  useEffect(() => {
    setMode(getTheme())
    void me().then((x) => setEmail(x?.email ?? null))
    void pushState().then(setPush)
    void run(async () => { setData(await api.messengerSettings()); await loadDevices() })
  }, [run, loadDevices])

  const save = (p: Partial<MessengerPrefs>) => {
    if (!data) return
    const old = data
    const prefs = { ...data.prefs, ...p }
    setData({ ...data, prefs })
    void run(async () => { try { await api.messengerSavePrefs(prefs) } catch (e) { setData(old); throw e } })
  }
  const leave = async () => { await disablePush().catch(() => {}); await logout() }

  const mine = devices.find((d) => d.current)
  const soon = mine && Date.parse(mine.expiresAt) - Date.now() < 86_400_000 ? mine.expiresAt : null
  const p = data?.prefs
  return (
    <>
      <h1 className="mb-4 text-3xl font-bold">Ayarlar</h1>
      <div className="grid gap-9">
        <div role="status" className={cn('text-sm', !note && 'sr-only', note?.bad ? 'text-destructive' : 'text-success')}>{note?.text}</div>
        {way && way !== 'installed' && way !== 'none' && (
          <Section title="Telefona kur">
            <p className="text-muted-foreground">{MESSENGER_NAME} ana ekranına kendi simgesiyle gelir ve tam ekran açılır.</p>
            <InstallHelp way={way} />
          </Section>
        )}

        <Section title="Şirket bilgileri">
          <SetprojectField studioUrl={data?.studioUrl ?? ''} />
          <CompanyField />
        </Section>

        <Section title="Bildirimler">
          {push === 'needs-install' && <p className="text-muted-foreground">iPhone bildirimleri yalnız ana ekrana eklenen uygulamada gösterir. Önce yukarıdaki adımlarla kur.</p>}
          {push === 'unsupported' && <p className="text-muted-foreground">Bu tarayıcı bildirimleri desteklemiyor. Telefonunda Chrome ya da Safari ile açmayı dene.</p>}
          {push === 'denied' && <p className="text-muted-foreground">Bu cihazda bildirime izin verilmemiş. Telefonunun ya da tarayıcının ayarlarından {MESSENGER_NAME} için bildirimlere izin ver.</p>}
          {push === 'off' && data && (
            <Button className="h-11 justify-self-start" disabled={busy} onClick={() => void run(async () => { const s = await enablePush(data.pushKey); setPush(s); await loadDevices(); return s === 'on' ? 'Bu cihazda bildirimler açıldı.' : undefined })}>
              {busy ? <Loader2 className="motion-safe:animate-spin" /> : <BellRing />}Bu cihazda bildirimleri aç
            </Button>
          )}
          {push === 'on' && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="h-11" disabled={busy} onClick={() => void run(async () => { const s = await subscription(); if (s) await api.pushTest(s.endpoint); return 'Deneme bildirimi gönderildi.' })}>Deneme gönder</Button>
              <Button variant="ghost" className="h-11" disabled={busy} onClick={() => void run(async () => { await disablePush(); setPush(await pushState()); await loadDevices() })}>Bu cihazda kapat</Button>
            </div>
          )}
          {push === 'on' && soon && <p className="text-sm text-muted-foreground">Bu cihazdaki oturumun {at(soon)} itibarıyla kapanacak, sonra bildirim gelmez. E-posta ve parolanla girersen oturum 30 gün açık kalır.</p>}
          {!p ? <Skeleton className="h-40 rounded-xl" /> : (
            <div className="grid gap-4">
              <Toggle label="Kilit ekranında mesajı göster" hint='Kapalıyken yalnız "Spark sana yazdı" görünür' on={p.preview} onChange={(preview) => save({ preview })} />
              <div className="grid gap-2">
                <Toggle label="Sessiz saat" hint="Mesajlar sohbete düşer, telefon çalmaz. Kendi yazdığına gelen yanıt çalar" on={p.quiet.on} onChange={(on) => save({ quiet: { ...p.quiet, on } })} />
                {p.quiet.on && (
                  <div className="flex flex-wrap gap-4">
                    <TimeField label="Başlangıç" value={p.quiet.from} onChange={(from) => save({ quiet: { ...p.quiet, from } })} />
                    <TimeField label="Bitiş" value={p.quiet.to} onChange={(to) => save({ quiet: { ...p.quiet, to } })} />
                  </div>
                )}
              </div>
              <label className="flex min-h-11 items-center justify-between gap-4">
                <span><span className="block">Günlük bildirim sınırı</span><span className="block text-sm text-muted-foreground">Fazlası tek bildirimde toplanır. Onaylar sınıra girmez</span></span>
                <select value={p.limit} onChange={(e) => save({ limit: Number(e.target.value) })} className="h-11 rounded-lg border bg-card px-3 text-base outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                  {[...new Set([3, 5, 10, 20, 50, p.limit])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <details className="group">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 [&::-webkit-details-marker]:hidden">Bildirim gönderen sohbetler ({ROOMS.length - p.muted.length}/{ROOMS.length})<ChevronDown className="size-5 shrink-0 text-muted-foreground group-open:rotate-180" aria-hidden /></summary>
                <div className="grid gap-1 pt-1">
                  {ROOMS.map((c) => (
                    <Toggle key={c.id} label={<span className="flex items-center gap-3"><RoomAvatar room={c} className="size-9" />{c.name}</span>} on={!p.muted.includes(c.id)}
                      onChange={(on) => save({ muted: on ? p.muted.filter((x) => x !== c.id) : [...p.muted, c.id] })} />
                  ))}
                </div>
              </details>
            </div>
          )}
        </Section>

        {p && data && (
          <Section title="Kendiliğinden yazma">
            <Toggle label="SetGenie'den günlük özet" hint="Biten işler, bekleyen onaylar ve günün hatırlatmaları. Anlatacak bir şey yoksa yazmaz" on={p.digest.on} onChange={(on) => save({ digest: { ...p.digest, on } })} />
            {p.digest.on && <TimeField label="Saat" value={p.digest.time} onChange={(time) => save({ digest: { ...p.digest, time } })} />}
            <h3 className="mt-2 font-medium">Hatırlatmalar</h3>
            {!data.reminders.length && <p className="text-sm text-muted-foreground">Kurulu hatırlatma yok. Bir ekip liderine "yarın 10'da hatırlat" ya da "her pazartesi yaz" demen yeterli.</p>}
            <ul className="grid gap-1">
              {data.reminders.map((r) => (
                <li key={r.id} className="flex items-center gap-3">
                  <span className="min-w-0 flex-1"><span className="line-clamp-2">{r.text}</span><span className="block text-sm text-muted-foreground">{roomById(r.chief)?.name}, {every(r)}</span></span>
                  <Button variant="ghost" className="size-11" disabled={busy} aria-label={`Hatırlatmayı sil: ${r.text}`}
                    onClick={() => void run(async () => { await api.messengerDropReminder(r.id); setData(await api.messengerSettings()) })}><Trash2 /></Button>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {devices.length > 0 && (
          <Section title="Açık cihazlar">
            <p className="text-sm text-muted-foreground">Kaybettiğin telefonu buradan çıkarabilirsin. Oturumu kapanır, bildirim de gitmez.</p>
            <ul className="divide-y">
              {devices.map((d) => (
                <li key={d.id} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{d.name}</span>
                    <span className="block text-sm text-muted-foreground">{d.current ? 'Bu cihaz' : `Son görülme: ${at(d.seenAt)}`}{d.push && ', bildirim açık'}</span>
                  </span>
                  {!d.current && <Button variant="outline" className="h-11" disabled={busy} aria-label={`${d.name} oturumunu kapat`} onClick={() => void run(async () => { await api.closeDevice(d.id); await loadDevices(); return `${d.name} çıkarıldı.` })}>Çıkar</Button>}
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title="Görünüm">
          <div role="radiogroup" aria-label="Görünüm" className="grid grid-cols-3 gap-1 rounded-xl bg-secondary p-1">
            {THEMES.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={theme === t.id} onClick={() => { setTheme(t.id); setMode(t.id) }}
                className={cn('min-h-11 rounded-lg text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', theme === t.id && 'bg-card font-semibold shadow-xs')}>{t.label}</button>
            ))}
          </div>
        </Section>
        <Section title="Hesap">
          {email && <p className="max-w-full truncate text-muted-foreground">{email}</p>}
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" className="h-11"><a href={data?.studioUrl ?? '/'}><ExternalLink />Studio'yu aç</a></Button>
            {email && <Button variant="outline" className="h-11" onClick={() => void leave()}><LogOut />Çıkış yap</Button>}
          </div>
        </Section>
      </div>
    </>
  )
}

const DAYS = ['pazartesi', 'salı', 'çarşamba', 'perşembe', 'cuma', 'cumartesi', 'pazar']
function every(r: MessengerReminder): string {
  if (r.repeat.kind === 'once') return at(r.nextAt)
  if (r.repeat.kind === 'monthly') return `her ayın ${r.repeat.day}. günü ${r.time}`
  return r.repeat.days.length === 7 ? `her gün ${r.time}` : `her ${r.repeat.days.map((d) => DAYS[d - 1]).join(', ')} ${r.time}`
}
