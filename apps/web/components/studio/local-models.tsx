'use client'
// Ayarlar > Yerel modeller: bu bilgisayardaki Ollama'nın durumu, yüklü modeller, indirme ve silme.
// Yalnız masaüstü uygulamasında çalışır; web'de kısa bir açıklama gösterir.
import { useEffect, useState } from 'react'
import { Cpu, Download, ExternalLink, Loader2, RefreshCw, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { desktopBridge, type LocalModelsBridge, type OllamaState } from '@/lib/desktop'
import { forgetModels } from './composer'

/** Başlangıç için öneriler (Ollama kütüphanesindeki adlar). Kullanıcı başka bir adı da yazabilir. */
const SUGGESTED: { name: string; note: string }[] = [
  { name: 'llama3.2:3b', note: 'Küçük ve hızlı; kısa işler' },
  { name: 'gemma3:4b', note: 'Küçük; görsel de okur' },
  { name: 'qwen3:8b', note: 'Orta boy; araç kullanımında iyi' },
  { name: 'qwen2.5-coder:7b', note: 'Kod yazımı için' },
]

const size = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`)

export function LocalModelsPanel() {
  const [bridge, setBridge] = useState<LocalModelsBridge | null>(null)
  const [st, setSt] = useState<OllamaState | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const b = desktopBridge()?.models ?? null
    setBridge(b)
    if (!b) return
    void b.refresh().then((s) => s && setSt(s))
    return b.onState((s) => {
      setSt(s)
      // Liste değişince model seçicisi de yeniden istesin.
      forgetModels()
    })
  }, [])

  if (!bridge) {
    return (
      <p className="text-sm text-muted-foreground">
        Bilgisayarındaki Ollama modellerini Studio'da kullanmak için masaüstü uygulamasını aç. Modeller orada indirilir; uygulama açıkken
        model seçicide "Bu bilgisayarda" grubunda görünür.
      </p>
    )
  }
  if (!st) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden />Ollama denetleniyor…</p>

  async function pull(model: string) {
    const m = model.trim()
    if (!m) return
    setError(null)
    if (!/^[\w][\w.:/-]{0,199}$/.test(m)) { setError('Model adı yalnız harf, rakam ve . : / - _ içerebilir (ör. qwen3:8b).'); return }
    await bridge!.pull(m)
    setName('')
  }
  async function remove(model: string) {
    setBusy(model)
    try { const s = await bridge!.remove(model); if (s) setSt(s) } finally { setBusy(null) }
  }

  const active = st.pulls.filter((p) => !p.done)
  const failed = st.pulls.filter((p) => p.done && p.error)
  const installed = new Set(st.models.map((m) => m.name))

  if (!st.running) {
    return (
      <div className="grid gap-3 text-sm">
        <p className="text-muted-foreground">{st.message}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => void bridge.install()}><ExternalLink aria-hidden />Ollama'yı indir</Button>
          <Button variant="outline" size="sm" onClick={() => void bridge.refresh().then((s) => s && setSt(s))}><RefreshCw aria-hidden />Yeniden denetle</Button>
        </div>
        <p className="text-xs text-muted-foreground">Ollama ücretsizdir. Kurup açtıktan sonra "Yeniden denetle"ye bas; modelleri buradan indirebilirsin.</p>
      </div>
    )
  }

  return (
    <div className="grid gap-4 text-sm">
      <p className="text-xs text-muted-foreground">
        Ollama {st.version} çalışıyor. Yerel modeller bu bilgisayarda çalışır; seçildiğinde istek sunucudan masaüstü uygulamasına,
        oradan Ollama'ya gider. Uygulama kapalıyken yerel modeller seçilemez.
      </p>

      <div className="grid gap-2">
        <p className="font-medium">Yüklü modeller</p>
        {st.models.length === 0 ? (
          <p className="text-muted-foreground">Henüz model yok.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {st.models.map((m) => (
              <li key={m.name} className="flex items-center gap-3 px-3 py-2">
                <Cpu className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate font-medium">{m.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{[m.params, m.quant, size(m.bytes)].filter(Boolean).join(' · ')}</span>
                <Button variant="ghost" size="icon" className="size-7" disabled={busy === m.name} aria-label={`${m.name} modelini sil`}
                  onClick={() => { if (window.confirm(`${m.name} bu bilgisayardan silinsin mi? Yeniden indirmek gerekir.`)) void remove(m.name) }}>
                  {busy === m.name ? <Loader2 className="animate-spin" aria-hidden /> : <Trash2 aria-hidden />}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {active.length > 0 && (
        <ul className="grid gap-2" aria-live="polite">
          {active.map((p) => (
            <li key={p.model} className="grid gap-1.5 rounded-lg border px-3 py-2">
              <div className="flex items-center gap-2">
                <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate font-medium">{p.model}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{p.status}{p.percent != null ? ` %${p.percent}` : ''}</span>
                <Button variant="ghost" size="icon" className="size-7" aria-label={`${p.model} indirmesinden vazgeç`} onClick={() => void bridge.cancel(p.model)}><X aria-hidden /></Button>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} {...(p.percent != null ? { 'aria-valuenow': p.percent } : {})} aria-label={`${p.model} indiriliyor`}>
                <div className="h-full bg-primary transition-[width]" style={{ width: `${p.percent ?? 0}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {failed.map((p) => <p key={p.model} role="alert" className="text-destructive">{p.model} indirilemedi: {p.error}</p>)}

      <div className="grid gap-2">
        <p className="font-medium">Model indir</p>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void pull(name) }}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ollama model adı, ör. qwen3:8b" aria-label="Model adı" className="max-w-xs" />
          <Button type="submit" size="sm" disabled={!name.trim()}><Download aria-hidden />İndir</Button>
        </form>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <div className="flex flex-wrap gap-2">
          {SUGGESTED.filter((s) => !installed.has(s.name)).map((s) => (
            <Button key={s.name} variant="outline" size="sm" className="h-auto flex-col items-start gap-0 py-1.5" disabled={active.some((p) => p.model === s.name)} onClick={() => void pull(s.name)}>
              <span>{s.name}</span>
              <span className="text-xs font-normal text-muted-foreground">{s.note}</span>
            </Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Tüm modeller için ollama.com/library sayfasına bak. Büyük modeller birkaç GB yer tutar ve yeterli bellek ister; çok küçük modeller araç kullanan işlerde zorlanabilir.</p>
      </div>
    </div>
  )
}
