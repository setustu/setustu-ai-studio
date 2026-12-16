'use client'
// Ayarlar > Model hesapları: Claude ve ChatGPT oturumlarını sunucuda bağlar, durumunu gösterir.
import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, Copy, ExternalLink, Loader2, LogOut, Plug, RotateCcw, XCircle } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { accountsApi, type Account, type LoginFlow, type Provider } from '@/lib/api'

const INFO: Record<Provider, { name: string; models: string }> = {
  claude: { name: 'Claude', models: 'Claude Haiku, Sonnet ve Opus modelleri bu hesapla çalışır.' },
  chatgpt: { name: 'ChatGPT', models: 'ChatGPT modeli ve görsel üretimi bu hesapla çalışır.' },
}

const date = (iso: string) => new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })

export function AccountsPanel() {
  const [list, setList] = useState<Account[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    try { setList(await accountsApi.list()); setError(null) } catch (e) { setError((e as Error).message) }
  }, [])
  useEffect(() => { void load() }, [load])

  if (error) return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <span>Hesap durumu alınamadı: {error}</span>
      <Button size="sm" variant="outline" onClick={() => void load()}><RotateCcw aria-hidden />Yeniden dene</Button>
    </div>
  )
  if (!list) return <div className="grid gap-3"><Skeleton className="h-16" /><Skeleton className="h-16" /></div>
  return (
    <ul className="grid gap-3">
      {list.map((a) => <li key={a.provider}><AccountRow account={a} onChange={load} /></li>)}
    </ul>
  )
}

function AccountRow({ account, onChange }: { account: Account; onChange: () => Promise<void> }) {
  const { provider } = account
  const info = INFO[provider]
  const [flow, setFlow] = useState<LoginFlow | null>(account.flow?.state === 'waiting' ? account.flow : null)
  const [busy, setBusy] = useState<'start' | 'code' | 'logout' | null>(null)
  const [code, setCode] = useState('')
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const codeRef = useRef<HTMLInputElement>(null)

  const finish = useCallback(async (f: LoginFlow) => {
    setFlow(null)
    setCode('')
    setNote(f.state === 'done' ? { ok: true, text: `${info.name} hesabı bağlandı.` } : { ok: false, text: f.message ?? 'Giriş tamamlanamadı.' })
    await onChange()
  }, [info.name, onChange])

  // ChatGPT: kullanıcı kodu OpenAI sayfasına girince CLI kendiliğinden biter; durumu yokla.
  useEffect(() => {
    if (!flow || flow.needsCode || flow.state !== 'waiting') return
    const t = setInterval(() => {
      void accountsApi.flow(provider).then((f) => {
        if (!f) return void finish({ ...flow, state: 'failed', message: 'Giriş yarıda kaldı. Yeniden başlat.' })
        if (f.state === 'done' || f.state === 'failed') void finish(f)
      }).catch(() => undefined)
    }, 3000)
    return () => clearInterval(t)
  }, [flow, provider, finish])

  async function start() {
    setBusy('start'); setNote(null)
    try {
      const f = await accountsApi.start(provider)
      if (f.state === 'failed' || !f.url) { setNote({ ok: false, text: f.message ?? 'Giriş başlatılamadı.' }); return }
      setFlow(f)
    } catch (e) { setNote({ ok: false, text: (e as Error).message }) } finally { setBusy(null) }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!code.trim()) return
    setBusy('code')
    try { await finish(await accountsApi.code(code)) } catch (err) { setNote({ ok: false, text: (err as Error).message }) } finally { setBusy(null) }
  }

  async function cancel() {
    await accountsApi.cancel(provider).catch(() => undefined)
    setFlow(null); setCode(''); setNote(null)
  }

  async function disconnect() {
    setBusy('logout'); setNote(null)
    try { await accountsApi.logout(provider); await onChange() } catch (e) { setNote({ ok: false, text: (e as Error).message }) } finally { setBusy(null) }
  }

  async function copy(text: string) {
    await navigator.clipboard.writeText(text).catch(() => undefined)
    setCopied(true); setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="grid gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <div className="flex items-center gap-2">
            <span className="font-medium">{info.name}</span>
            {account.connected
              ? <Badge variant="secondary" className="gap-1"><CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />Bağlı</Badge>
              : <Badge variant="outline">Bağlı değil</Badge>}
          </div>
          <p className="text-sm text-muted-foreground">
            {account.connected
              ? [account.method, account.expiresAt ? `oturum ${date(account.expiresAt)} tarihine kadar geçerli` : null].filter(Boolean).join(' · ')
              : info.models}
          </p>
        </div>
        {!flow && (account.connected ? (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => void start()} disabled={!!busy}>
              {busy === 'start' ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCcw aria-hidden />}Yeniden bağla
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void disconnect()} disabled={!!busy}>
              {busy === 'logout' ? <Loader2 className="animate-spin" aria-hidden /> : <LogOut aria-hidden />}Bağlantıyı kes
            </Button>
          </div>
        ) : (
          <Button size="sm" onClick={() => void start()} disabled={!!busy}>
            {busy === 'start' ? <Loader2 className="animate-spin" aria-hidden /> : <Plug aria-hidden />}{info.name} hesabını bağla
          </Button>
        ))}
      </div>

      {flow?.needsCode && (
        <form onSubmit={(e) => void submit(e)} className="grid gap-2 rounded-md bg-muted/50 p-3 text-sm">
          <p>1. Giriş sayfasını aç, Claude hesabınla giriş yapıp izin ver.</p>
          <Button asChild size="sm" className="w-fit"><a href={flow.url ?? '#'} target="_blank" rel="noopener noreferrer" onClick={() => setTimeout(() => codeRef.current?.focus(), 300)}><ExternalLink aria-hidden />Claude giriş sayfasını aç</a></Button>
          <p>2. Sayfada çıkan kodu kopyala ve buraya yapıştır.</p>
          <label htmlFor={`${provider}-code`} className="sr-only">Claude giriş kodu</label>
          <div className="flex flex-wrap gap-2">
            <Input ref={codeRef} id={`${provider}-code`} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Kodu yapıştır" autoComplete="off" spellCheck={false} className="min-w-0 flex-1 font-mono" />
            <Button type="submit" size="sm" disabled={!code.trim() || busy === 'code'}>
              {busy === 'code' && <Loader2 className="animate-spin" aria-hidden />}Bağla
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => void cancel()} disabled={busy === 'code'}>Vazgeç</Button>
          </div>
        </form>
      )}

      {flow && !flow.needsCode && (
        <div className="grid gap-2 rounded-md bg-muted/50 p-3 text-sm">
          <p>1. Şu kodu kopyala:</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded-md border bg-background px-3 py-1.5 font-mono text-base tracking-widest">{flow.userCode}</code>
            <Button type="button" size="sm" variant="outline" onClick={() => void copy(flow.userCode ?? '')}><Copy aria-hidden />{copied ? 'Kopyalandı' : 'Kopyala'}</Button>
          </div>
          <p>2. OpenAI sayfasını aç, ChatGPT hesabınla giriş yap ve kodu gir.</p>
          <Button asChild size="sm" className="w-fit"><a href={flow.url ?? '#'} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden />OpenAI sayfasını aç</a></Button>
          <p role="status" aria-live="polite" className="flex items-center gap-1.5 text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" aria-hidden />Kodu girmeni bekliyorum. Kod 15 dakika geçerli.
          </p>
          <Button type="button" size="sm" variant="ghost" className="w-fit" onClick={() => void cancel()}>Vazgeç</Button>
        </div>
      )}

      {note && (
        <p role="status" className={`flex items-center gap-1.5 text-sm ${note.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-destructive'}`}>
          {note.ok ? <CheckCircle2 className="size-4" aria-hidden /> : <XCircle className="size-4" aria-hidden />}{note.text}
        </p>
      )}
    </div>
  )
}
