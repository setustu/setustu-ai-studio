'use client'
// Ayarlar: model bağlantısı, model katmanları, çalışma sınırları, görünüm ve sunucu bilgisi.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import {
  AlertTriangle, CheckCircle2, CircleSlash, Eye, EyeOff, Loader2, Monitor, Moon, PlugZap, RotateCcw, Sun, WifiOff, XCircle,
} from 'lucide-react'
import type { ConnectionTest, Job, Settings, SettingsUpdate, Tier, TierModels } from '@setustu/shared'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { SidebarInset, SidebarTrigger } from '@/components/ui/sidebar'
import { Skeleton } from '@/components/ui/skeleton'
import { API, api, logout, me, type Me } from '@/lib/api'
import { cn } from '@/lib/utils'
import { getTheme, setTheme, type ThemeMode } from '@/lib/theme'
import { desktopBridge, type GatewayBridge } from '@/lib/desktop'
import { GatewaySettings } from './gateway-settings'
import { CompanyField } from './company-field'
import { SetprojectField } from './setproject-field'
import { MemoryPanel } from './memory-panel'
import { AppUpdatePanel } from './app-update'
import { AccountsPanel } from './accounts-panel'
import { LocalModelsPanel } from './local-models'
import { InboxPanel } from './inbox-panel'
import { MailPanel } from './mail-panel'
import { OpenrouterPanel } from './openrouter-panel'
import { forgetModels } from './composer'
import { BackupPanel } from './backup-status'
import { PasswordPanel, UsersPanel } from './users-panel'
import { ResizableSidebarProvider } from './resize'
import { AppSwitch } from './app-switch'
import { AppSidebar } from './sidebar'

/** Tüm kullanıcıları etkileyen bölümler: yalnız yönetici görür. */
const ADMIN_SECTIONS = new Set(['hesaplar', 'baglanti', 'openrouter', 'eposta', 'kutular', 'katmanlar', 'sinirlar', 'kullanicilar', 'yedekler'])

const SECTIONS = [
  { id: 'hesabim', label: 'Hesabım' },
  { id: 'kullanicilar', label: 'Kullanıcılar' },
  { id: 'yedekler', label: 'Yedekler' },
  { id: 'hesaplar', label: 'Model hesapları' },
  { id: 'baglanti', label: 'Model bağlantısı' },
  { id: 'openrouter', label: 'OpenRouter' },
  { id: 'eposta', label: 'E-posta' },
  { id: 'kutular', label: 'Posta kutuları' },
  { id: 'katmanlar', label: 'Model katmanları' },
  { id: 'sinirlar', label: 'Çalışma sınırları' },
  { id: 'yerel-modeller', label: 'Yerel modeller' },
  { id: 'hafiza', label: 'Hafıza' },
  { id: 'gorunum', label: 'Görünüm' },
  { id: 'sunucu', label: 'Sunucu' },
  { id: 'uygulama', label: 'Uygulama' },
] as const

const TIER_INFO: { tier: Tier; label: string; hint: string }[] = [
  { tier: 'e', label: 'Ekonomik', hint: 'Kısa, basit işler' },
  { tier: 'd', label: 'Dengeli', hint: 'Çoğu iş için' },
  { tier: 'g', label: 'Güçlü', hint: 'Zor, uzun işler' },
]

const DEFAULT = '__varsayilan__'

interface Form {
  gatewayUrl: string
  gatewayKey: string
  models: TierModels
  tokenBudget: string
  maxSteps: string
  imageModel: string
}

const toForm = (s: Settings): Form => ({
  gatewayUrl: s.gatewayUrl, gatewayKey: '', models: { ...s.models }, tokenBudget: groupDigits(String(s.tokenBudget)), maxSteps: String(s.maxSteps), imageModel: s.imageModel,
})

/** Formu, kayıtlı ayarlardan farklı olan alanlarla bir güncellemeye çevirir. */
function diff(saved: Settings, f: Form): SettingsUpdate {
  const u: SettingsUpdate = {}
  if (f.gatewayUrl.trim() !== saved.gatewayUrl) u.gatewayUrl = f.gatewayUrl.trim()
  if (f.gatewayKey) u.gatewayKey = f.gatewayKey
  const m: Partial<TierModels> = {}
  for (const { tier } of TIER_INFO) if (f.models[tier].trim() !== saved.models[tier]) m[tier] = f.models[tier].trim()
  if (Object.keys(m).length) u.models = m
  const tb = digits(f.tokenBudget)
  if (f.tokenBudget !== '' && tb !== saved.tokenBudget) u.tokenBudget = tb
  const st = Number(f.maxSteps)
  if (f.maxSteps !== '' && st !== saved.maxSteps) u.maxSteps = st
  const im = f.imageModel.trim() || 'chatgpt'
  if (im !== saved.imageModel) u.imageModel = im
  return u
}

/** "2.000.000" → 2000000 */
const digits = (s: string) => Number(s.replace(/\D/g, ''))
/** 2000000 → "2.000.000" */
const groupDigits = (s: string) => s.replace(/\D/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.')

function validate(f: Form): Partial<Record<keyof Form, string>> {
  const e: Partial<Record<keyof Form, string>> = {}
  if (!/^https?:\/\/\S+$/.test(f.gatewayUrl.trim())) e.gatewayUrl = 'http:// veya https:// ile başlayan bir adres girin.'
  const tb = digits(f.tokenBudget)
  if (f.tokenBudget === '' || !Number.isInteger(tb) || tb < 10_000 || tb > 100_000_000) e.tokenBudget = '10.000 ile 100.000.000 arasında bir sayı girin.'
  const s = Number(f.maxSteps)
  if (f.maxSteps === '' || !Number.isInteger(s) || s < 1 || s > 200) e.maxSteps = '1 ile 200 arasında tam sayı girin.'
  if (f.imageModel.trim() && !/^(chatgpt|openai\/\S+)$/.test(f.imageModel.trim())) e.imageModel = 'chatgpt ya da openai/<model adı> yazın.'
  return e
}

export function SettingsApp() {
  const router = useRouter()
  const [jobs, setJobs] = useState<Job[] | null>(null)
  const [saved, setSaved] = useState<Settings | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [test, setTest] = useState<ConnectionTest | null>(null)
  const [testing, setTesting] = useState(false)
  const [showKey, setShowKey] = useState(false)
  const [skillCount, setSkillCount] = useState<number | null>(null)
  const [account, setAccount] = useState<Me | null>(null)
  useEffect(() => { void me().then(setAccount) }, [])
  const [theme, setThemeState] = useState<ThemeMode>('system')
  const [active, setActive] = useState<string>(SECTIONS[0].id)
  // Masaüstü uygulamasında Gateway bölümü görünür (köprü ilk boyamadan sonra okunur).
  const [gateway, setGateway] = useState<GatewayBridge | null>(null)
  useEffect(() => { setGateway(desktopBridge()?.gateway ?? null) }, [])
  // Giriş kapalıysa (yerel) tek kullanıcı yöneticidir. Bilinmezken yönetici bölümleri gizli kalır.
  const isAdmin = account ? !account.auth || account.admin === true : false
  const signedIn = !!account?.auth && !!account.email
  const sections = useMemo(() => {
    const visible = SECTIONS.filter((s) => (isAdmin || !ADMIN_SECTIONS.has(s.id)) && ((s.id !== 'hesabim' && s.id !== 'kullanicilar') || signedIn))
    return gateway ? [{ id: 'gateway', label: 'Setüstü AI Gateway' }, ...visible] : visible
  }, [gateway, isAdmin, signedIn])

  const runTest = useCallback(async (u?: SettingsUpdate) => {
    setTesting(true)
    try { setTest(await api.testConnection(u)) }
    catch (e) { setTest({ ok: false, status: null, models: [], tools: 'unknown', message: (e as Error).message }) }
    finally { setTesting(false) }
  }, [])

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      const s = await api.settings()
      setSaved(s)
      setForm(toForm(s))
    } catch (e) {
      setLoadError((e as Error).message)
    }
    api.jobs(30).then(setJobs).catch(() => setJobs([]))
    api.skills().then((l) => setSkillCount(l.length)).catch(() => setSkillCount(null))
  }, [runTest])

  useEffect(() => {
    void load()
    setThemeState(getTheme())
  }, [load])
  // Bağlantı denemesi yönetici işlemidir.
  const hasKey = !!saved?.hasKey
  useEffect(() => { if (isAdmin && hasKey) void runTest() }, [isAdmin, hasKey, runTest])

  // Kaydırırken soldaki bölüm menüsü etkin bölümü izler.
  useEffect(() => {
    if (!form) return
    const els = sections.map((s) => document.getElementById(s.id)).filter((e): e is HTMLElement => !!e)
    const io = new IntersectionObserver((entries) => {
      const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
      if (top) setActive(top.target.id)
    }, { rootMargin: '-15% 0px -70% 0px' })
    els.forEach((e) => io.observe(e))
    return () => io.disconnect()
  }, [form, sections])

  const errors = useMemo(() => (form ? validate(form) : {}), [form])
  const changes = useMemo(() => (saved && form ? diff(saved, form) : {}), [saved, form])
  const dirty = Object.keys(changes).length > 0
  const valid = Object.keys(errors).length === 0

  // Kaydedilmemiş değişiklik varken sayfadan çıkmadan önce uyar.
  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  const patch = (p: Partial<Form>) => { setForm((f) => (f ? { ...f, ...p } : f)); setSaveMsg(null) }

  async function save() {
    if (!saved || !dirty || !valid) return
    setSaving(true)
    setSaveMsg(null)
    const connectionChanged = 'gatewayUrl' in changes || 'gatewayKey' in changes
    try {
      const s = await api.updateSettings(changes)
      setSaved(s)
      setForm(toForm(s))
      setShowKey(false)
      setSaveMsg({ ok: true, text: 'Kaydedildi. Yeni işler bu ayarlarla çalışır.' })
      if (connectionChanged && s.hasKey) void runTest()
    } catch (e) {
      setSaveMsg({ ok: false, text: `Kaydedilemedi: ${(e as Error).message}` })
    } finally {
      setSaving(false)
    }
  }

  function chooseTheme(m: ThemeMode) {
    setTheme(m)
    setThemeState(m)
  }

  // Katman seçicisinde ağ geçidi modellerinin yanında seçilen OpenRouter modelleri de görünür.
  const models = [...(test?.models ?? []), ...(saved?.hasOpenrouterKey ? saved.openrouterModels.filter((m) => !test?.models.includes(m)) : [])]

  return (
    <ResizableSidebarProvider>
      <AppSidebar jobs={jobs} activeId={null} current="settings" onSelect={(id) => router.push(`/?job=${id}`)} onNew={() => router.push('/')} />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/80">
          <SidebarTrigger />
          <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
          <AppSwitch className="hidden shrink-0 lg:block" />
          <h1 className="text-sm font-medium">Ayarlar</h1>
        </header>

        <div className="mx-auto flex w-full max-w-5xl gap-10 px-4 pb-32 pt-8 md:px-8">
          <nav aria-label="Ayar bölümleri" className="sticky top-20 hidden h-fit w-44 shrink-0 lg:block">
            <ul className="flex flex-col gap-0.5 text-sm">
              {sections.map((s) => (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    className={cn(
                      'block rounded-md px-3 py-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
                      active === s.id && 'bg-accent font-medium text-foreground',
                    )}
                    {...(active === s.id ? { 'aria-current': 'location' as const } : {})}
                  >
                    {s.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <main className="min-w-0 flex-1">
            <div className="mb-8">
              <h2 className="text-[28px] leading-tight font-semibold">Ayarlar</h2>
              <p className="mt-1 text-sm text-muted-foreground">Ajanın hangi modelle, hangi sınırlarla çalışacağını buradan belirlersiniz.</p>
            </div>

            {loadError && (
              <Card className="mb-6 border-destructive/40">
                <CardContent className="flex flex-wrap items-center gap-3 text-sm">
                  <WifiOff className="size-4 text-destructive" aria-hidden />
                  <span className="min-w-0 flex-1">Ayarlar sunucudan alınamadı ({API}): {loadError}</span>
                  <Button size="sm" variant="outline" onClick={() => void load()}><RotateCcw /> Yeniden dene</Button>
                </CardContent>
              </Card>
            )}

            {gateway && <div className="mb-6"><GatewaySettings bridge={gateway} id="gateway" /></div>}

            {!form && !loadError && <LoadingCards />}

            {form && saved && (
              <div className="flex flex-col gap-6">
                {signedIn && (
                  <Section id="hesabim" title="Hesabım" description={`${account!.email} olarak giriş yaptın. İşlerini, projelerini ve hafızanı yalnız sen görürsün.`}>
                    <PasswordPanel />
                  </Section>
                )}

                {signedIn && isAdmin && (
                  <Section id="kullanicilar" title="Kullanıcılar" description="Studio'ya kimlerin girebileceği. Her kullanıcı yalnız kendi işlerini, projelerini ve hafızasını görür; yöneticiler ayrıca ayarları ve model hesaplarını yönetir.">
                    <UsersPanel self={account!.email!} />
                  </Section>
                )}

                {isAdmin && (
                  <Section id="yedekler" title="Yedekler" description="Kullanıcılar, işler, projeler ve hafıza her gece yedeklenir.">
                    <BackupPanel />
                  </Section>
                )}

                {!isAdmin && account && (
                  <p className="rounded-lg border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
                    Model hesapları, model bağlantısı ve çalışma sınırları yöneticinin ayarladığı şekilde kullanılır. Değişiklik için yöneticine yaz.
                  </p>
                )}

                {isAdmin && <>
                <Section id="hesaplar" title="Model hesapları" description="Studio modellere bu hesaplarla ulaşır. Giriş Claude ve OpenAI'ın kendi sayfasında yapılır; parolan Studio'ya gelmez.">
                  <AccountsPanel />
                </Section>

                <Section id="baglanti" title="Model bağlantısı" description="Ajan modellere bu OpenAI uyumlu ağ geçidi üzerinden ulaşır.">
                  <Field id="gw-url" label="Ağ geçidi adresi" error={errors.gatewayUrl}>
                    <Input
                      id="gw-url"
                      value={form.gatewayUrl}
                      onChange={(e) => patch({ gatewayUrl: e.target.value })}
                      placeholder="http://127.0.0.1:8317/v1"
                      spellCheck={false}
                      autoComplete="off"
                      className="font-mono text-[13px]"
                      aria-invalid={!!errors.gatewayUrl}
                      {...(errors.gatewayUrl ? { 'aria-describedby': 'gw-url-error' } : {})}
                    />
                  </Field>
                  <Field
                    id="gw-key"
                    label="Anahtar"
                    hint={saved.hasKey
                      ? 'Kayıtlı bir anahtar var. Değiştirmek istemiyorsanız boş bırakın.'
                      : 'Anahtar yok: işler çalışmaz. Ağ geçidinin anahtarını girin.'}
                    status={saved.hasKey ? <Badge variant="secondary" className="gap-1"><CheckCircle2 className="size-3 text-success" aria-hidden />Kayıtlı</Badge> : <Badge variant="outline" className="gap-1 border-warning/50 text-warning"><AlertTriangle className="size-3" aria-hidden />Yok</Badge>}
                  >
                    <div className="relative">
                      <Input
                        id="gw-key"
                        type={showKey ? 'text' : 'password'}
                        value={form.gatewayKey}
                        onChange={(e) => patch({ gatewayKey: e.target.value })}
                        placeholder={saved.hasKey ? '••••••••••••' : 'Anahtarı yapıştırın'}
                        autoComplete="off"
                        spellCheck={false}
                        className="pr-10 font-mono text-[13px]"
                      />
                      <Button
                        type="button" variant="ghost" size="icon"
                        className="absolute top-1/2 right-1 size-7 -translate-y-1/2"
                        onClick={() => setShowKey((v) => !v)}
                        aria-label={showKey ? 'Anahtarı gizle' : 'Anahtarı göster'}
                        disabled={!form.gatewayKey}
                      >
                        {showKey ? <EyeOff /> : <Eye />}
                      </Button>
                    </div>
                  </Field>
                  <p className="text-xs text-muted-foreground">Anahtar yalnız sunucuda saklanır, tarayıcıya geri gönderilmez.</p>

                  <div className="flex flex-wrap items-center gap-3 border-t pt-4">
                    <Button
                      variant="outline"
                      onClick={() => void runTest({
                        ...(changes.gatewayUrl ? { gatewayUrl: changes.gatewayUrl } : {}),
                        ...(changes.gatewayKey ? { gatewayKey: changes.gatewayKey } : {}),
                        ...(changes.models ? { models: changes.models } : {}),
                      })}
                      disabled={testing || !!errors.gatewayUrl || (!saved.hasKey && !form.gatewayKey)}
                    >
                      {testing ? <Loader2 className="animate-spin" /> : <PlugZap />}
                      Bağlantıyı dene
                    </Button>
                    {(changes.gatewayUrl || changes.gatewayKey) && <span className="text-xs text-muted-foreground">Kaydetmeden, girdiğiniz değerlerle denenir.</span>}
                  </div>
                  <TestResult test={test} testing={testing} />
                </Section>

                <Section id="openrouter" title="OpenRouter" description="Ekonomik ve açık modellere tek anahtarla ulaşmak için. Seçtiğin modeller iş başlatırken ve katmanlarda görünür.">
                  <OpenrouterPanel saved={saved} onSaved={(s) => { setSaved(s); forgetModels() }} />
                </Section>

                <Section id="eposta" title="E-posta" description="Studio’nun e-postaları bu SMTP hesabından gönderilir. Haftalık blog konuları da buradan gider.">
                  <MailPanel />
                </Section>

                <Section id="kutular" title="Posta kutuları" description="Set bu kutulara gelen mailleri okur ve SetMessenger’da yalnız size yazar. Her sabah 09.00’da kalanların özeti gelir.">
                  <InboxPanel />
                </Section>

                <Section id="katmanlar" title="Model katmanları" description="İş başlatırken seçilen katmanın ağ geçidinde hangi modele gideceği.">
                  <div className="divide-y rounded-lg border">
                    {TIER_INFO.map(({ tier, label, hint }) => (
                      <div key={tier} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:gap-4">
                        <div className="min-w-0 sm:w-40">
                          <label htmlFor={`tier-${tier}`} className="text-sm font-medium">{label}</label>
                          <p className="text-xs text-muted-foreground">{hint}</p>
                        </div>
                        <div className="min-w-0 flex-1">
                          {models.length > 0 ? (
                            <Select
                              value={form.models[tier] || DEFAULT}
                              onValueChange={(v) => patch({ models: { ...form.models, [tier]: v === DEFAULT ? '' : v } })}
                            >
                              <SelectTrigger id={`tier-${tier}`} className="w-full font-mono text-[13px]"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectGroup>
                                  <SelectLabel>Ağ geçidindeki modeller</SelectLabel>
                                  {models.map((m) => <SelectItem key={m} value={m} className="font-mono text-[13px]">{m}</SelectItem>)}
                                  {form.models[tier] && !models.includes(form.models[tier]) && (
                                    <SelectItem value={form.models[tier]} className="font-mono text-[13px]">{form.models[tier]} (listede yok)</SelectItem>
                                  )}
                                </SelectGroup>
                                <SelectGroup>
                                  <SelectLabel>Diğer</SelectLabel>
                                  <SelectItem value={DEFAULT}>Takma ad: tier-{tier}</SelectItem>
                                </SelectGroup>
                              </SelectContent>
                            </Select>
                          ) : (
                            <Input
                              id={`tier-${tier}`}
                              value={form.models[tier]}
                              onChange={(e) => patch({ models: { ...form.models, [tier]: e.target.value } })}
                              placeholder={`tier-${tier}`}
                              spellCheck={false}
                              autoComplete="off"
                              className="font-mono text-[13px]"
                            />
                          )}
                        </div>
                      </div>
                    ))}
                    <div className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start sm:gap-4">
                      <div className="min-w-0 sm:w-40">
                        <label htmlFor="image-model" className="text-sm font-medium">Görsel</label>
                        <p className="text-xs text-muted-foreground">Fotoğraf ve görsel üretimi</p>
                      </div>
                      <div className="grid min-w-0 flex-1 gap-1.5">
                        <Input
                          id="image-model" value={form.imageModel} onChange={(e) => patch({ imageModel: e.target.value })}
                          placeholder="chatgpt" spellCheck={false} autoComplete="off" className="font-mono text-[13px]"
                          aria-invalid={!!errors.imageModel} {...(errors.imageModel ? { 'aria-describedby': 'image-model-error' } : {})}
                        />
                        {errors.imageModel
                          ? <p id="image-model-error" className="text-xs text-destructive">{errors.imageModel}</p>
                          : <p className="text-xs text-muted-foreground"><code className="font-mono">chatgpt</code>: ChatGPT hesabınla, abonelik içinde. <code className="font-mono">openai/gpt-image-2</code> gibi bir ad: OpenAI API anahtarıyla, ayrı ücretlendirilir. Arka planlı fotoğraf .jpg, saydam arka planlı görsel .png olarak kaydedilir.</p>}
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {models.length > 0
                      ? 'Liste son bağlantı denemesinden geldi.'
                      : 'Model listesi için bağlantıyı deneyin. Boş bırakılan katman tier-e, tier-d, tier-g takma adıyla gider.'}
                  </p>
                </Section>

                <Section id="sinirlar" title="Çalışma sınırları" description="Her çalıştırmaya uygulanır. Sınıra gelen iş durur ve nedeni akışta görünür.">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field id="tokens" label="Token tavanı" hint="Giriş + çıkış tokenı, çalıştırma başına" error={errors.tokenBudget}>
                      <Input
                        id="tokens" inputMode="numeric" value={form.tokenBudget}
                        onChange={(e) => patch({ tokenBudget: groupDigits(e.target.value) })}
                        className="font-mono tabular-nums"
                        aria-invalid={!!errors.tokenBudget}
                        {...(errors.tokenBudget ? { 'aria-describedby': 'tokens-error' } : {})}
                      />
                    </Field>
                    <Field id="steps" label="Adım sınırı" hint="Model çağrısı sayısı, çalıştırma başına" error={errors.maxSteps}>
                      <Input
                        id="steps" inputMode="numeric" value={form.maxSteps}
                        onChange={(e) => patch({ maxSteps: e.target.value.replace(/\D/g, '') })}
                        className="font-mono tabular-nums"
                        aria-invalid={!!errors.maxSteps}
                        {...(errors.maxSteps ? { 'aria-describedby': 'steps-error' } : {})}
                      />
                    </Field>
                  </div>
                  <p className="flex gap-2 rounded-md bg-muted/60 p-3 text-xs text-muted-foreground">
                    <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
                    Her model çağrısında konuşmanın tamamı yeniden gönderildiği için giriş tokenı adım adım birikir. Uzun bir ajan işi birkaç yüz bin token harcayabilir; varsayılan 2.000.000.
                  </p>
                </Section>

                </>}

                <Section id="yerel-modeller" title="Yerel modeller" description="Bu bilgisayarda Ollama ile çalışan modeller: indir, sil, işlerde kullan.">
                  <LocalModelsPanel />
                </Section>

                <Section id="hafiza" title="Hafıza" description="Studio'nun sohbetler arasında hatırladıkları. Her yeni konuşmada önemliler başta olmak üzere modele verilir. Yanlış ya da istemediğin bilgiyi buradan sil.">
                  <SetprojectField />
                  <CompanyField />
                  <MemoryPanel />
                </Section>

                <Section id="gorunum" title="Görünüm" description="Bu tarayıcıya kaydedilir; anında uygulanır.">
                  <div role="radiogroup" aria-label="Tema" className="grid grid-cols-3 gap-3 sm:max-w-md">
                    {([
                      { m: 'light', label: 'Açık', icon: Sun },
                      { m: 'dark', label: 'Koyu', icon: Moon },
                      { m: 'system', label: 'Sistem', icon: Monitor },
                    ] as const).map(({ m, label, icon: Icon }) => (
                      <button
                        key={m}
                        type="button"
                        role="radio"
                        aria-checked={theme === m}
                        aria-label={`${label} tema`}
                        onClick={() => chooseTheme(m)}
                        className={cn(
                          'flex flex-col items-center gap-2 rounded-lg border p-3 text-sm transition-colors outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50',
                          theme === m && 'border-primary bg-accent font-medium',
                        )}
                      >
                        <ThemeSwatch mode={m} />
                        <span className="flex items-center gap-1.5"><Icon className="size-3.5" aria-hidden />{label}</span>
                      </button>
                    ))}
                  </div>
                </Section>

                <Section id="sunucu" title="Sunucu" description="Arayüzün bağlandığı Studio sunucusu.">
                  <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[10rem_1fr]">
                    <dt className="text-muted-foreground">Adres</dt>
                    <dd className="font-mono text-[13px] break-all">{API || (typeof window !== 'undefined' ? window.location.origin : '')}</dd>
                    <dt className="text-muted-foreground">Durum</dt>
                    <dd className="flex items-center gap-1.5">
                      {loadError ? <><XCircle className="size-4 text-destructive" aria-hidden />Ulaşılamıyor</> : <><CheckCircle2 className="size-4 text-success" aria-hidden />Bağlı</>}
                    </dd>
                    <dt className="text-muted-foreground">Yüklü skill</dt>
                    <dd className="tabular-nums">{skillCount ?? '…'}</dd>
                  </dl>
                  <p className="text-xs text-muted-foreground">Adres derleme sırasında <code className="font-mono">NEXT_PUBLIC_STUDIO_API</code> ile belirlenir (apps/web/.env.local).</p>
                  {account?.auth && account.email && (
                    <div className="flex flex-wrap items-center gap-3 text-sm">
                      <span className="text-muted-foreground">Oturum: <span className="text-foreground">{account.email}</span></span>
                      <Button variant="outline" size="sm" onClick={() => void logout()}>Çıkış yap</Button>
                    </div>
                  )}
                </Section>

                <Section id="uygulama" title="Uygulama" description="Masaüstü uygulamasının sürümü. Yeni sürüm Setüstü sunucusundan arka planda iner; yeniden başlatınca kurulur.">
                  <AppUpdatePanel />
                </Section>
              </div>
            )}
          </main>
        </div>

        {isAdmin && form && saved && (dirty || saveMsg) && (
          <div className="pointer-events-none fixed inset-x-0 bottom-4 z-20 flex justify-center px-4 md:pl-[calc(var(--sidebar-width)+1rem)]">
            <div role="status" aria-live="polite" className="pointer-events-auto flex w-full max-w-xl flex-wrap items-center gap-3 rounded-xl border bg-popover px-4 py-3 text-sm shadow-lg">
              {dirty ? (
                <>
                  <span className="min-w-0 flex-1">{valid ? 'Kaydedilmemiş değişiklikler var.' : 'Kaydetmeden önce hatalı alanları düzeltin.'}</span>
                  <Button variant="ghost" size="sm" onClick={() => { setForm(toForm(saved)); setSaveMsg(null) }} disabled={saving}>Vazgeç</Button>
                  <Button size="sm" onClick={() => void save()} disabled={saving || !valid}>
                    {saving && <Loader2 className="animate-spin" />}Kaydet
                  </Button>
                </>
              ) : saveMsg && (
                <>
                  {saveMsg.ok ? <CheckCircle2 className="size-4 text-success" aria-hidden /> : <XCircle className="size-4 text-destructive" aria-hidden />}
                  <span className="min-w-0 flex-1">{saveMsg.text}</span>
                  <Button variant="ghost" size="sm" onClick={() => setSaveMsg(null)}>Kapat</Button>
                </>
              )}
            </div>
          </div>
        )}
      </SidebarInset>
    </ResizableSidebarProvider>
  )
}

function Section({ id, title, description, children }: { id: string; title: string; description: string; children: ReactNode }) {
  return (
    <Card id={id} className="scroll-mt-20 gap-4">
      <CardHeader>
        <CardTitle className="text-lg">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{children}</CardContent>
    </Card>
  )
}

function Field({ id, label, hint, error, status, children }: {
  id: string; label: string; hint?: string; error?: string | undefined; status?: ReactNode; children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">{label}</label>
        {status}
      </div>
      {children}
      {error ? <p id={`${id}-error`} className="text-xs text-destructive">{error}</p> : hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

function TestResult({ test, testing }: { test: ConnectionTest | null; testing: boolean }) {
  if (testing) return <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="size-4 animate-spin" aria-hidden />Ağ geçidi deneniyor…</p>
  if (!test) return null
  const tools = {
    supported: { icon: CheckCircle2, cls: 'text-success', text: 'Araç çağrısı destekleniyor: ajan bu geçitle çalışabilir.' },
    unsupported: { icon: CircleSlash, cls: 'text-warning', text: 'Araç çağrısı desteklenmiyor: ajan skill yükleme, dosya yazma ve onay adımlarını yapamaz.' },
    unknown: { icon: AlertTriangle, cls: 'text-muted-foreground', text: 'Araç desteği belirlenemedi.' },
  }[test.tools]
  return (
    <div role="status" className={cn('flex flex-col gap-3 rounded-lg border p-3 text-sm', test.ok ? 'bg-muted/40' : 'border-destructive/40 bg-destructive/5')}>
      <div className="flex items-start gap-2">
        {test.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> : <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />}
        <div className="min-w-0">
          <p className="font-medium">{test.ok ? 'Bağlantı kuruldu' : `Bağlantı kurulamadı${test.status ? ` (HTTP ${test.status})` : ''}`}</p>
          <p className="break-words text-muted-foreground">{test.message}</p>
        </div>
      </div>
      {test.ok && (
        <>
          <div className="flex items-start gap-2">
            <tools.icon className={cn('mt-0.5 size-4 shrink-0', tools.cls)} aria-hidden />
            <p>{tools.text}</p>
          </div>
          {test.models.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Modeller:</span>
              {test.models.map((m) => <Badge key={m} variant="outline" className="font-mono text-[11px] font-normal">{m}</Badge>)}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function ThemeSwatch({ mode }: { mode: ThemeMode }) {
  const pane = (dark: boolean) => (
    <div className={cn('flex h-full flex-1 flex-col gap-1 p-1.5', dark ? 'bg-neutral-900' : 'bg-white')}>
      <div className={cn('h-1.5 w-3/4 rounded-sm', dark ? 'bg-neutral-600' : 'bg-neutral-300')} />
      <div className={cn('h-1.5 w-1/2 rounded-sm', dark ? 'bg-neutral-700' : 'bg-neutral-200')} />
    </div>
  )
  return (
    <div className="flex h-12 w-full overflow-hidden rounded-md border" aria-hidden>
      {mode === 'light' && pane(false)}
      {mode === 'dark' && pane(true)}
      {mode === 'system' && <>{pane(false)}{pane(true)}</>}
    </div>
  )
}

function LoadingCards() {
  return (
    <div className="flex flex-col gap-6" aria-busy>
      {[0, 1, 2].map((i) => (
        <Card key={i}><CardContent className="flex flex-col gap-3"><Skeleton className="h-5 w-40" /><Skeleton className="h-4 w-72" /><Skeleton className="h-9 w-full" /></CardContent></Card>
      ))}
    </div>
  )
}
