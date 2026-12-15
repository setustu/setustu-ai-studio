'use client'
// Ayarlar > Hafıza: sohbetler arası hafıza haritası. Kategoriye göre gruplu, önemliler başta; tek tek ya da toptan silinir.
import { useCallback, useEffect, useState } from 'react'
import { Brain, Loader2, Trash2 } from 'lucide-react'
import type { MemoryFact } from '@setustu/shared'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { stamp } from './time-stamp'

const CATEGORY_LABEL: Record<string, string> = {
  kimlik: 'Kimlik', iş: 'İş', marka: 'Marka', proje: 'Projeler', tercih: 'Tercihler', ilgi: 'İlgi alanları', kişiler: 'Kişiler', diğer: 'Diğer',
}
const IMPORTANCE = ['', 'Ayrıntı', 'Sık gerekli', 'Her zaman'] as const

export function MemoryPanel() {
  const [facts, setFacts] = useState<MemoryFact[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)

  const load = useCallback(() => {
    api.memory().then(setFacts).catch(() => setError('Hafıza yüklenemedi.'))
  }, [])
  useEffect(load, [load])

  async function remove(id: string) {
    setBusy(id)
    try { await api.deleteMemory(id); setFacts((f) => f?.filter((x) => x.id !== id) ?? f) } catch { setError('Silinemedi.') }
    setBusy(null)
  }
  async function clearAll() {
    setBusy('all')
    try { await api.clearMemory(); setFacts([]); setConfirmClear(false) } catch { setError('Hafıza temizlenemedi.') }
    setBusy(null)
  }

  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>
  if (!facts) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden />Yükleniyor</p>
  if (!facts.length) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
        <Brain className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p>Henüz bir şey hatırlanmıyor. Sohbette kendinden, işinden ya da tercihlerinden söz ettiğinde burada görünür.</p>
      </div>
    )
  }

  const groups = new Map<string, MemoryFact[]>()
  for (const f of facts) groups.set(f.category, [...(groups.get(f.category) ?? []), f])
  const entities = new Map<string, number>()
  for (const f of facts) for (const r of f.related) entities.set(r, (entities.get(r) ?? 0) + 1)
  const hubs = [...entities].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1])

  return (
    <div className="grid gap-4">
      {hubs.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span>Bağlantılı konular:</span>
          {hubs.map(([name, n]) => <Badge key={name} variant="secondary" className="font-normal">{name} · {n}</Badge>)}
        </div>
      )}
      {Object.keys(CATEGORY_LABEL).filter((c) => groups.has(c)).map((c) => (
        <section key={c} aria-labelledby={`mem-${c}`} className="grid gap-1.5">
          <h3 id={`mem-${c}`} className="text-xs font-medium text-muted-foreground">{CATEGORY_LABEL[c]}</h3>
          <ul className="divide-y rounded-lg border">
            {groups.get(c)!.map((f) => {
              const t = stamp(f.updatedAt ?? f.createdAt)
              return (
                <li key={f.id} className="flex items-start gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">{f.text}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                      <span title={`Önem ${f.importance}/3`}>{IMPORTANCE[f.importance]}</span>
                      {f.related.length > 0 && <span>· {f.related.join(', ')}</span>}
                      {t && <span title={t.full}>· {t.short}</span>}
                    </p>
                  </div>
                  <Button variant="ghost" size="icon" className="size-8 shrink-0" onClick={() => void remove(f.id)} disabled={busy !== null} aria-label={`Unut: ${f.text}`}>
                    {busy === f.id ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Trash2 className="size-4" aria-hidden />}
                  </Button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      <div className="flex items-center gap-2">
        {confirmClear ? (
          <>
            <span className="text-sm">Hafızadaki {facts.length} bilginin tamamı silinecek. Emin misin?</span>
            <Button variant="destructive" size="sm" onClick={() => void clearAll()} disabled={busy !== null}>Hepsini unut</Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmClear(false)}>Vazgeç</Button>
          </>
        ) : (
          <Button variant="outline" size="sm" onClick={() => setConfirmClear(true)}>Hafızayı temizle</Button>
        )}
      </div>
    </div>
  )
}
