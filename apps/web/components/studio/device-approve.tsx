'use client'
// Terminal (setustu CLI) girişini onaylama: CLI'ın gösterdiği kodu ve isteği yapan cihazı gösterir.
// Onaylanınca o terminal bu hesapla çalışır; kod 10 dakika geçerli ve tek kullanımlıktır.
import { useEffect, useState, type FormEvent } from 'react'
import { AlertCircle, CheckCircle2, Loader2, Terminal, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { API, toLogin } from '@/lib/api'

interface Info { name: string; ip: string; createdAt: string }
type State =
  | { kind: 'enter' }
  | { kind: 'loading' }
  | { kind: 'ask'; code: string; info: Info }
  | { kind: 'done'; approved: boolean }
  | { kind: 'error'; message: string }

const CODE = /^[A-Za-z0-9]{4}-?[A-Za-z0-9]{4}$/
const norm = (c: string) => { const s = c.trim().toUpperCase().replace('-', ''); return `${s.slice(0, 4)}-${s.slice(4)}` }

async function req(path: string, init?: RequestInit): Promise<Response | null> {
  const r = await fetch(`${API}${path}`, { credentials: 'include', ...init }).catch(() => null)
  if (r?.status === 401) toLogin()
  return r
}

export function DeviceApprove() {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)

  async function load(code: string) {
    setState({ kind: 'loading' })
    const r = await req(`/api/auth/device/${encodeURIComponent(code)}`)
    if (!r) return setState({ kind: 'error', message: 'Sunucuya ulaşılamıyor.' })
    if (r.status === 401) return
    if (!r.ok) return setState({ kind: 'error', message: 'Kod bulunamadı ya da süresi doldu. Terminalde girişi yeniden başlat.' })
    setState({ kind: 'ask', code, info: (await r.json()) as Info })
  }

  useEffect(() => {
    const k = new URLSearchParams(window.location.search).get('kod') ?? ''
    if (CODE.test(k)) void load(norm(k))
    else setState({ kind: 'enter' })
  }, [])

  async function decide(code: string, approve: boolean) {
    setBusy(true)
    try {
      const r = await req(`/api/auth/device/${encodeURIComponent(code)}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ approve }),
      })
      if (!r || r.status === 401) return
      if (!r.ok) {
        const d = (await r.json().catch(() => null)) as { error?: string } | null
        return setState({ kind: 'error', message: d?.error ?? `İşlem yapılamadı (${r.status}).` })
      }
      setState({ kind: 'done', approved: approve })
    } finally { setBusy(false) }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (CODE.test(input.trim())) void load(norm(input))
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
        <div className="mb-5 flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-muted"><Terminal className="size-5" aria-hidden /></span>
          <div>
            <h1 className="text-lg font-semibold">Terminal girişi</h1>
            <p className="text-sm text-muted-foreground">setustu komutunun hesabına bağlanması</p>
          </div>
        </div>

        {state.kind === 'loading' && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden />Kod denetleniyor…</p>
        )}

        {state.kind === 'enter' && (
          <form onSubmit={submit} className="grid gap-3">
            <label htmlFor="kod" className="text-sm">Terminalde görünen kodu yaz:</label>
            <Input id="kod" value={input} onChange={(e) => setInput(e.target.value)} placeholder="ABCD-EFGH" autoComplete="off" autoFocus
              className="font-mono text-lg tracking-widest uppercase" maxLength={9} />
            <Button type="submit" disabled={!CODE.test(input.trim())}>Devam</Button>
          </form>
        )}

        {state.kind === 'ask' && (
          <div className="grid gap-4">
            <div className="rounded-xl bg-muted px-4 py-3 text-center font-mono text-2xl font-semibold tracking-[0.2em]">{state.code}</div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-muted-foreground">Cihaz</dt><dd className="font-medium">{state.info.name}</dd>
              <dt className="text-muted-foreground">Adres</dt><dd className="font-mono">{state.info.ip}</dd>
              <dt className="text-muted-foreground">İstek</dt><dd>{new Date(state.info.createdAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</dd>
            </dl>
            <p className="flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
              <span>Yalnız bu kodu kendi terminalinde gördüysen onayla. Onaylanan terminal 30 gün boyunca senin hesabınla iş açabilir.</span>
            </p>
            <div className="flex gap-2">
              <Button className="flex-1" disabled={busy} onClick={() => void decide(state.code, true)}>
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}Onayla
              </Button>
              <Button variant="outline" className="flex-1" disabled={busy} onClick={() => void decide(state.code, false)}>Reddet</Button>
            </div>
          </div>
        )}

        {state.kind === 'done' && (
          <p className="flex items-start gap-2 text-sm" role="status">
            {state.approved
              ? <><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />Onaylandı. Terminale dönebilirsin; birkaç saniye içinde giriş tamamlanır.</>
              : <><XCircle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />Reddedildi. Terminal giriş yapamaz.</>}
          </p>
        )}

        {state.kind === 'error' && (
          <div className="grid gap-3">
            <p role="alert" className="flex items-start gap-2 text-sm text-destructive"><AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />{state.message}</p>
            <Button variant="outline" onClick={() => setState({ kind: 'enter' })}>Kodu elle yaz</Button>
          </div>
        )}
      </div>
    </main>
  )
}
