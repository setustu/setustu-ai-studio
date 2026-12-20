'use client'
// Ayarlar > OpenRouter: anahtar (yalnız yazılır) ve model seçicide görünecek modeller.
// Katalog OpenRouter'ın herkese açık listesinden gelir; ücretsizler önce, ucuzdan pahalıya sıralıdır.
import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, ExternalLink, Loader2, Search, Wrench, X } from 'lucide-react'
import type { OpenrouterModel, Settings } from '@setustu/shared'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'

const short = (id: string) => id.replace(/^openrouter\//, '')
const ctx = (n: number | null) => (n ? (n >= 1000 ? `${Math.round(n / 1000)}K bağlam` : `${n} bağlam`) : null)

export function OpenrouterPanel({ saved, onSaved }: { saved: Settings; onSaved: (s: Settings) => void }) {
  const [key, setKey] = useState('')
  const [chosen, setChosen] = useState<string[]>(saved.openrouterModels)
  const [catalog, setCatalog] = useState<OpenrouterModel[] | null>(null)
  const [query, setQuery] = useState('')
  const [onlyTools, setOnlyTools] = useState(true)
  const [busy, setBusy] = useState<'save' | 'list' | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => { setChosen(saved.openrouterModels) }, [saved.openrouterModels])

  async function loadCatalog() {
    setBusy('list'); setMsg(null)
    try { setCatalog(await api.openrouterModels()) }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }) }
    finally { setBusy(null) }
  }

  const shown = useMemo(() => {
    if (!catalog) return []
    const q = query.trim().toLowerCase()
    return catalog
      .filter((m) => (!onlyTools || m.tools) && (!q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)))
      .slice(0, 60)
  }, [catalog, query, onlyTools])

  const dirty = key.trim() !== '' || chosen.join('\n') !== saved.openrouterModels.join('\n')

  async function save(patch?: { openrouterKey: string }) {
    setBusy('save'); setMsg(null)
    try {
      const s = await api.updateSettings(patch ?? { ...(key.trim() ? { openrouterKey: key.trim() } : {}), openrouterModels: chosen })
      setKey('')
      onSaved(s)
      setMsg({ ok: true, text: patch ? 'Anahtar silindi.' : 'Kaydedildi.' })
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }) }
    finally { setBusy(null) }
  }

  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]))

  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <div className="flex items-center gap-2">
          <label htmlFor="or-key" className="text-sm font-medium">API anahtarı</label>
          {saved.hasOpenrouterKey
            ? <Badge variant="secondary" className="gap-1"><CheckCircle2 className="size-3 text-success" aria-hidden />Kayıtlı</Badge>
            : <Badge variant="outline">Yok</Badge>}
        </div>
        <div className="flex gap-2">
          <Input
            id="or-key" type="password" value={key} onChange={(e) => setKey(e.target.value)}
            placeholder={saved.hasOpenrouterKey ? '••••••••••••' : 'sk-or-v1-…'} spellCheck={false} autoComplete="off" className="font-mono text-[13px]"
          />
          {saved.hasOpenrouterKey && (
            <Button variant="outline" onClick={() => void save({ openrouterKey: '' })} disabled={busy !== null}>Anahtarı sil</Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Anahtarı <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline underline-offset-2">OpenRouter hesabından<ExternalLink className="size-3" aria-hidden /></a> oluştur.
          Sunucuda saklanır, tarayıcıya geri gönderilmez. İstekler, istemi saklayan ya da eğitimde kullanan sağlayıcılara gönderilmez.
        </p>
      </div>

      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium">Seçili modeller ({chosen.length})</span>
          {!catalog && (
            <Button variant="outline" size="sm" onClick={() => void loadCatalog()} disabled={busy !== null}>
              {busy === 'list' ? <Loader2 className="animate-spin" /> : <Search />}Model ekle
            </Button>
          )}
        </div>
        {chosen.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5" aria-label="Seçili OpenRouter modelleri">
            {chosen.map((id) => (
              <li key={id}>
                <Badge variant="secondary" className="gap-1 font-mono text-[12px]">
                  {short(id)}
                  <button type="button" onClick={() => toggle(id)} aria-label={`${short(id)} modelini çıkar`} className="rounded-sm opacity-70 hover:opacity-100">
                    <X className="size-3" aria-hidden />
                  </button>
                </Badge>
              </li>
            ))}
          </ul>
        ) : <p className="text-xs text-muted-foreground">Henüz model seçilmedi.</p>}
      </div>

      {catalog && (
        <div className="grid gap-2 rounded-lg border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ara: deepseek, qwen, llama…" aria-label="OpenRouter modellerinde ara" className="h-8 max-w-xs" />
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <input type="checkbox" checked={onlyTools} onChange={(e) => setOnlyTools(e.target.checked)} className="accent-primary" />
              Yalnız araç kullanabilenler
            </label>
            <span className="ml-auto text-xs text-muted-foreground">Ucuzdan pahalıya</span>
          </div>
          <ul className="max-h-72 divide-y overflow-y-auto rounded-md border" aria-label="OpenRouter kataloğu">
            {shown.map((m) => {
              const on = chosen.includes(m.id)
              return (
                <li key={m.id}>
                  <button
                    type="button" onClick={() => toggle(m.id)} aria-pressed={on}
                    className={cn('flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/60', on && 'bg-muted')}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{m.name}</span>
                      <span className="block truncate font-mono text-[11px] text-muted-foreground">{short(m.id)}{ctx(m.context) ? ` · ${ctx(m.context)}` : ''}</span>
                    </span>
                    {m.free && <Badge variant="outline">Ücretsiz</Badge>}
                    {m.tools && <Wrench className="size-3.5 shrink-0 text-muted-foreground" aria-label="Araç kullanabilir" />}
                    {on && <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden />}
                  </button>
                </li>
              )
            })}
            {shown.length === 0 && <li className="px-3 py-4 text-center text-xs text-muted-foreground">Eşleşen model yok.</li>}
          </ul>
          <p className="text-xs text-muted-foreground">Ajan işleri için araç kullanabilen modelleri seç; diğerleri yalnız sohbette işe yarar. Ücretsiz modellerin hız sınırı düşüktür.</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t pt-4">
        <Button onClick={() => void save()} disabled={!dirty || busy !== null || (!saved.hasOpenrouterKey && !key.trim() && chosen.length > 0)}>
          {busy === 'save' && <Loader2 className="animate-spin" />}Kaydet
        </Button>
        {!saved.hasOpenrouterKey && !key.trim() && chosen.length > 0 && <span className="text-xs text-muted-foreground">Modelleri kullanmak için önce anahtarı gir.</span>}
        {msg && <span role="status" className={cn('text-xs', msg.ok ? 'text-success' : 'text-destructive')}>{msg.text}</span>}
      </div>
    </div>
  )
}
