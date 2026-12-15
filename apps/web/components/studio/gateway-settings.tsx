'use client'
// Setüstü AI Gateway (yalnız masaüstü uygulamasında): durum, adres ve anahtar, Claude | ChatGPT | Local seçimi,
// bağlantı testi, başlat/durdur. Gateway anahtarı sayfaya hiç gelmez; kopyalama ana süreçte yapılır.
import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, Copy, Loader2, LogIn, Play, RefreshCw, Square, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { GatewayBridge, GatewayState, GatewayTestResult } from '@/lib/desktop'
import { cn } from '@/lib/utils'

type Tab = 'claude' | 'chatgpt' | 'local'
type ChatMode = 'account' | 'api'
const CLAUDE = [
  { id: 'claude-opus', label: 'Opus' },
  { id: 'claude-sonnet', label: 'Sonnet' },
  { id: 'claude-haiku', label: 'Haiku' },
] as const
const PREFS = 'setustu-gateway-ui'

interface Prefs { tab: Tab; claude: string; chatMode: ChatMode; apiModel: string; local: string }
const DEFAULT_PREFS: Prefs = { tab: 'chatgpt', claude: 'claude-opus', chatMode: 'account', apiModel: 'gpt-4.1-mini', local: '' }

function readPrefs(): Prefs {
  try { return { ...DEFAULT_PREFS, ...(JSON.parse(localStorage.getItem(PREFS) ?? '{}') as Partial<Prefs>) } } catch { return DEFAULT_PREFS }
}

/** Arayüz openai/ önekini bir kez ekler. */
export function openaiId(name: string): string {
  const n = name.trim().replace(/^openai\//, '')
  return n ? `openai/${n}` : ''
}

const STATUS: Record<GatewayState['status'], { label: string; dot: string }> = {
  starting: { label: 'Başlıyor', dot: 'bg-warning animate-pulse' },
  running: { label: 'Çalışıyor', dot: 'bg-success' },
  stopped: { label: 'Kapalı', dot: 'bg-muted-foreground/50' },
  error: { label: 'Hata', dot: 'bg-destructive' },
}

export function GatewaySettings({ bridge, id }: { bridge: GatewayBridge; id: string }) {
  const [state, setState] = useState<GatewayState | null>(null)
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS)
  const [localModels, setLocalModels] = useState<string[] | null>(null)
  const [discovering, setDiscovering] = useState(false)
  const [result, setResult] = useState<GatewayTestResult | null>(null)
  const [apiKey, setApiKey] = useState('')
  const [copied, setCopied] = useState<'url' | 'key' | null>(null)
  // Geç gelen keşif ya da test yanıtı daha yeni bir seçimin sonucunu silmesin.
  const seq = useRef(0)

  useEffect(() => { setPrefs(readPrefs()) }, [])
  useEffect(() => {
    void bridge.state().then((s) => { if (s) setState(s) })
    return bridge.onState(setState)
  }, [bridge])
  const update = (p: Partial<Prefs>) => setPrefs((cur) => {
    const next = { ...cur, ...p }
    localStorage.setItem(PREFS, JSON.stringify(next))
    return next
  })

  const running = state?.status === 'running'
  const testing = !!state?.testing

  const discover = useCallback(async () => {
    const my = ++seq.current
    setDiscovering(true)
    const all = (await bridge.models()) ?? []
    if (my !== seq.current) return
    setDiscovering(false)
    const local = all.filter((m) => m.startsWith('ollama/') || m.startsWith('lmstudio/'))
    setLocalModels(local)
    // Seçim hâlâ listedeyse korunur.
    setPrefs((cur) => {
      const keep = local.includes(cur.local) ? cur.local : local[0] ?? ''
      if (keep === cur.local) return cur
      const next = { ...cur, local: keep }
      localStorage.setItem(PREFS, JSON.stringify(next))
      return next
    })
  }, [bridge])

  useEffect(() => { if (prefs.tab === 'local' && running) void discover() }, [prefs.tab, running, discover])

  const model = prefs.tab === 'claude' ? prefs.claude
    : prefs.tab === 'chatgpt' ? (prefs.chatMode === 'account' ? 'chatgpt' : openaiId(prefs.apiModel))
    : prefs.local
  const needsApiKey = prefs.tab === 'chatgpt' && prefs.chatMode === 'api' && !state?.apiKeySet
  const canTest = running && !testing && !!model && !needsApiKey

  function chooseTab(t: string) {
    seq.current++
    setResult(null)
    update({ tab: t as Tab })
  }

  async function test() {
    const my = ++seq.current
    setResult(null)
    const r = await bridge.test(model)
    if (my === seq.current && r) setResult(r)
  }

  async function copy(what: 'url' | 'key') {
    if (await bridge.copy(what)) {
      setCopied(what)
      setTimeout(() => setCopied((c) => (c === what ? null : c)), 1500)
    }
  }

  async function toggle() {
    seq.current++
    setResult(null)
    if (state?.status === 'running' || state?.status === 'starting') await bridge.stop()
    else await bridge.start()
  }

  async function applyApiKey() {
    if (await bridge.setApiKey(apiKey || null)) setApiKey('')
  }

  const st = STATUS[state?.status ?? 'stopped']
  return (
    <Card id={id} className="scroll-mt-20 gap-4">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <CardTitle className="text-lg">Setüstü AI Gateway</CardTitle>
          <CardDescription>
            Claude ve ChatGPT hesaplarını ve yerel modelleri diğer uygulamalara tek bir yerel adres ve anahtarla sunar.
            Yalnız metin yanıtları; araç çağrısı yoktur.
          </CardDescription>
        </div>
        <span role="status" className="flex shrink-0 items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium">
          <span className={cn('size-2 rounded-full', st.dot)} aria-hidden />
          {state ? st.label : '…'}
        </span>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {state?.status === 'error' && (
          <p className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
            <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />{state.message}
          </p>
        )}

        <div className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3">
          <div className="flex items-center gap-2">
            <span className="w-16 shrink-0 text-xs text-muted-foreground">Adres</span>
            <code className="min-w-0 flex-1 truncate font-mono text-[13px]">{state?.url ?? `http://127.0.0.1:${state?.port ?? 8317}/v1`}</code>
            <Button size="sm" variant="outline" onClick={() => void copy('url')} disabled={!state?.url}>
              {copied === 'url' ? <CheckCircle2 className="text-success" /> : <Copy />}{copied === 'url' ? 'Kopyalandı' : 'Adresi kopyala'}
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-16 shrink-0 text-xs text-muted-foreground">Anahtar</span>
            <code className="min-w-0 flex-1 truncate font-mono text-[13px] text-muted-foreground">{state?.maskedKey ?? 'Servis hazır olunca oluşur'}</code>
            <Button size="sm" variant="outline" onClick={() => void copy('key')} disabled={!running}>
              {copied === 'key' ? <CheckCircle2 className="text-success" /> : <Copy />}{copied === 'key' ? 'Kopyalandı' : 'Anahtarı kopyala'}
            </Button>
          </div>
        </div>

        <Tabs value={prefs.tab} onValueChange={chooseTab}>
          <TabsList aria-label="Sağlayıcı">
            <TabsTrigger value="claude" disabled={testing}>Claude</TabsTrigger>
            <TabsTrigger value="chatgpt" disabled={testing}>ChatGPT</TabsTrigger>
            <TabsTrigger value="local" disabled={testing}>Local</TabsTrigger>
          </TabsList>
        </Tabs>

        {prefs.tab === 'claude' && (
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="gw-claude" className="text-sm font-medium">Model</label>
              <Select value={prefs.claude} onValueChange={(v) => { setResult(null); update({ claude: v }) }} disabled={testing}>
                <SelectTrigger id="gw-claude" className="w-44"><SelectValue /></SelectTrigger>
                <SelectContent>{CLAUDE.map((m) => <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <Button variant="outline" onClick={() => void bridge.login('claude')}><LogIn />Claude’a giriş yap</Button>
            <p className="w-full text-xs text-muted-foreground">Giriş Terminal’de ayrı bir oturumda açılır (~/.setustu-claude). Ana Claude Code profiline dokunulmaz.</p>
          </div>
        )}

        {prefs.tab === 'chatgpt' && (
          <div className="flex flex-col gap-3">
            <fieldset className="flex flex-col gap-2" disabled={testing}>
              <legend className="mb-1.5 text-sm font-medium">Bağlantı</legend>
              {([['account', 'ChatGPT hesabı · Codex'], ['api', 'OpenAI API · ayrı ücretlendirme']] as const).map(([v, label]) => (
                <label key={v} className="flex items-center gap-2 text-sm">
                  <input type="radio" name="gw-chat-mode" value={v} checked={prefs.chatMode === v}
                    onChange={() => { setResult(null); update({ chatMode: v }) }} className="size-4 accent-primary" />
                  {label}
                </label>
              ))}
            </fieldset>
            {prefs.chatMode === 'account' ? (
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="outline" onClick={() => void bridge.login('chatgpt')}><LogIn />ChatGPT ile giriş</Button>
                <p className="text-xs text-muted-foreground">API anahtarı gerekmez; hesabın Codex kullanım sınırları geçerlidir.</p>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="gw-api-model" className="text-sm font-medium">Model adı</label>
                  <Input id="gw-api-model" value={prefs.apiModel} disabled={testing} spellCheck={false}
                    onChange={(e) => { setResult(null); update({ apiModel: e.target.value }) }} className="font-mono text-[13px]" />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="gw-api-key" className="text-sm font-medium">OpenAI API anahtarı</label>
                  <div className="flex gap-2">
                    <Input id="gw-api-key" type="password" autoComplete="off" spellCheck={false} value={apiKey}
                      placeholder={state?.apiKeySet ? '•••••••• (bu oturumda tanımlı)' : 'sk-…'}
                      disabled={running || state?.status === 'starting'} onChange={(e) => setApiKey(e.target.value)} className="font-mono text-[13px]" />
                    <Button variant="outline" onClick={() => void applyApiKey()} disabled={running || state?.status === 'starting' || (!apiKey && !state?.apiKeySet)}>
                      {apiKey || !state?.apiKeySet ? 'Uygula' : 'Kaldır'}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">Yalnız bu oturumda bellekte tutulur. Servis dururken değiştirilir, başlatınca uygulanır.</p>
                </div>
              </div>
            )}
          </div>
        )}

        {prefs.tab === 'local' && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex min-w-56 flex-col gap-1.5">
                <label htmlFor="gw-local" className="text-sm font-medium">Yerel model</label>
                <Select value={prefs.local || undefined} onValueChange={(v) => { setResult(null); update({ local: v }) }} disabled={testing || !localModels?.length}>
                  <SelectTrigger id="gw-local" className="w-72"><SelectValue placeholder={discovering ? 'Aranıyor…' : 'Model bulunamadı'} /></SelectTrigger>
                  <SelectContent>{(localModels ?? []).map((m) => <SelectItem key={m} value={m} className="font-mono text-[13px]">{m}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <Button variant="outline" onClick={() => void discover()} disabled={!running || discovering || testing}>
                {discovering ? <Loader2 className="animate-spin" /> : <RefreshCw />}Yenile
              </Button>
            </div>
            {localModels && !localModels.length && !discovering && (
              <p className="text-sm text-muted-foreground">
                Yerel model yok. Ollama’yı (127.0.0.1:11434) ya da LM Studio sunucusunu (127.0.0.1:1234) başlatıp bir model yükle, sonra Yenile’ye bas.
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Adresler yereldir (127.0.0.1); istek bu makineden çıkmaz. Ollama veya LM Studio’nun kendi ağ davranışını Gateway denetleyemez.
            </p>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">İstemcide kullanılacak model kimliği</span>
          <code className="w-fit rounded-md border bg-muted/40 px-2 py-1 font-mono text-[13px] select-all">{model || '—'}</code>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t pt-4">
          <div role="status" aria-live="polite" className="min-w-0 flex-1 text-sm">
            {testing ? (
              <span className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden />Bağlantı deneniyor (en çok 190 sn)…</span>
            ) : result ? (
              <span className={cn('flex items-start gap-2', result.ok ? '' : 'text-destructive')}>
                {result.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> : <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />}
                <span className="break-words">{result.message}{result.reply ? ` Yanıt: “${result.reply}”` : ''}</span>
              </span>
            ) : needsApiKey ? (
              <span className="text-muted-foreground">Test için önce servisi durdurup OpenAI API anahtarını uygula.</span>
            ) : state?.status !== 'error' ? (
              <span className="text-muted-foreground">{state?.message ?? ''}</span>
            ) : null}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={!!state?.autostart} onChange={(e) => void bridge.setAutostart(e.target.checked)} className="size-4 accent-primary" />
            Uygulamayla başlat
          </label>
          <Button variant="outline" onClick={() => void test()} disabled={!canTest}>Bağlantıyı sına</Button>
          <Button variant={running || state?.status === 'starting' ? 'outline' : 'default'} onClick={() => void toggle()} disabled={!state}>
            {running || state?.status === 'starting' ? <><Square />Durdur</> : <><Play />Başlat</>}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
