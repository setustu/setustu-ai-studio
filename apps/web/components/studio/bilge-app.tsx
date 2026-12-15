'use client'
// Bilge çeviri: TÜBİTAK BİLGEM'in Bilge çeviri modeliyle İngilizce↔Türkçe çeviri ve çıktı değerlendirmesi.
// Model bu makinede (Ollama) çalışır; değerlendirmeler yerelde kalır, rapor yalnız kullanıcı isteyince indirilir.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeftRight, Check, Copy, Download, ExternalLink, Loader2, RefreshCw, Square, ThumbsDown, ThumbsUp } from 'lucide-react'
import type { BilgeFeedback, BilgeStatus, BilgeTarget, BilgeTranslation } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { PageError, PageShell } from './page-shell'

const DISCUSSIONS = 'https://huggingface.co/BILGEM-AI/Bilge-gemma3-27b-translate/discussions'
const LICENSE = 'https://bilge.gov.tr/license'
const LANG: Record<BilgeTarget, { from: string; to: string }> = {
  tr: { from: 'İngilizce', to: 'Türkçe' },
  en: { from: 'Türkçe', to: 'İngilizce' },
}

type Rated = { rating: 'good' | 'bad'; saved: boolean }

export function BilgeApp() {
  const [status, setStatus] = useState<BilgeStatus | null>(null)
  const [target, setTarget] = useState<BilgeTarget>('tr')
  const [text, setText] = useState('')
  const [result, setResult] = useState<(BilgeTranslation & { source: string; target: BilgeTarget }) | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [rated, setRated] = useState<Rated | null>(null)
  const [correction, setCorrection] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [history, setHistory] = useState<BilgeFeedback[]>([])
  const [copied, setCopied] = useState(false)
  const abort = useRef<AbortController | null>(null)

  const loadStatus = useCallback(async () => {
    try { setStatus(await api.bilgeStatus()) } catch { setStatus({ model: '', available: false, message: 'Sunucuya ulaşılamadı' }) }
  }, [])
  useEffect(() => {
    void loadStatus()
    api.bilgeFeedback().then(setHistory).catch(() => setHistory([]))
  }, [loadStatus])
  useEffect(() => () => abort.current?.abort(), [])

  async function run() {
    const source = text.trim()
    if (!source || busy) return
    const c = new AbortController()
    abort.current = c
    setBusy(true); setError(null); setResult(null); setRated(null); setCorrection(''); setNote('')
    try {
      const r = await api.bilgeTranslate(source, target, c.signal)
      setResult({ ...r, source, target })
      setCorrection(r.output)
    } catch (e) {
      if (!c.signal.aborted) setError((e as Error).message)
    } finally {
      if (abort.current === c) abort.current = null
      setBusy(false)
    }
  }

  function swap() {
    setTarget((t) => (t === 'tr' ? 'en' : 'tr'))
    if (result) { setText(result.output); setResult(null); setRated(null) }
  }

  async function save(rating: 'good' | 'bad') {
    if (!result) return
    setSaving(true)
    try {
      const fixed = correction.trim()
      const item = await api.addBilgeFeedback({
        model: result.model, target: result.target, source: result.source, output: result.output, rating,
        ...(rating === 'bad' && fixed && fixed !== result.output ? { correction: fixed } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      setHistory((h) => [item, ...h])
      setRated({ rating, saved: true })
    } catch (e) {
      setError(`Değerlendirme kaydedilemedi: ${(e as Error).message}`)
    } finally {
      setSaving(false)
    }
  }

  async function copy() {
    if (!result) return
    await navigator.clipboard.writeText(result.output)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const bad = history.filter((h) => h.rating === 'bad').length
  const lang = LANG[target]

  return (
    <PageShell current="bilge" title="Bilge çeviri"
      actions={<Button size="sm" variant="ghost" onClick={() => void loadStatus()} aria-label="Model durumunu yenile"><RefreshCw />Durum</Button>}>
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8 md:px-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="grid gap-1">
            <h2 className="text-2xl font-semibold">Bilge çeviri</h2>
            <p className="max-w-2xl text-muted-foreground">
              TÜBİTAK BİLGEM’in Türkçe odaklı Bilge çeviri modeli bu bilgisayarda çalışır; metin dışarı gönderilmez.
              Hatalı çevirileri işaretleyip düzeltmesini yazarsan modelin gelişimine katkı için bir rapor birikir.
            </p>
          </div>
          <span role="status" className="flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium">
            <span className={cn('size-2 rounded-full', !status ? 'bg-muted-foreground/50' : status.available ? 'bg-success' : 'bg-warning')} aria-hidden />
            {!status ? 'Denetleniyor' : status.available ? 'Model hazır' : status.message}
          </span>
        </div>

        {status && !status.available && (
          <p role="note" className="rounded-lg border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
            Model <code className="font-mono text-xs">{status.model || 'bilge-translate'}</code> henüz kullanılamıyor.
            Ollama açık olmalı ve model yüklü olmalı; Gateway de Ayarlar’da çalışıyor görünmeli.
          </p>
        )}

        <section aria-label="Çeviri" className="grid gap-4 lg:grid-cols-2">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="bilge-src" className="text-sm font-medium">{lang.from}</label>
              <Button size="sm" variant="ghost" onClick={swap} disabled={busy} aria-label="Çeviri yönünü değiştir">
                <ArrowLeftRight />{lang.from} → {lang.to}
              </Button>
            </div>
            <Textarea id="bilge-src" value={text} onChange={(e) => setText(e.target.value)} rows={10} maxLength={20_000}
              placeholder={target === 'tr' ? 'Çevrilecek İngilizce metni yapıştır' : 'Çevrilecek Türkçe metni yapıştır'}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void run() } }}
              className="min-h-56 resize-y" />
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground tabular-nums">{text.length.toLocaleString('tr-TR')} / 20.000</span>
              {busy ? (
                <Button variant="outline" onClick={() => abort.current?.abort()}><Square />Durdur</Button>
              ) : (
                <Button onClick={() => void run()} disabled={!text.trim()}>{target === 'tr' ? 'Türkçeye çevir' : 'İngilizceye çevir'}</Button>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex h-8 items-center justify-between gap-2">
              <span className="text-sm font-medium">{lang.to}</span>
              {result && (
                <Button size="sm" variant="ghost" onClick={() => void copy()}>
                  {copied ? <Check className="text-success" /> : <Copy />}{copied ? 'Kopyalandı' : 'Kopyala'}
                </Button>
              )}
            </div>
            <div aria-live="polite" className="min-h-56 flex-1 whitespace-pre-wrap rounded-md border bg-muted/30 px-3 py-2 text-sm">
              {busy ? (
                <span className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 motion-safe:animate-spin" aria-hidden />Çevriliyor. İlk istek modeli belleğe yüklediği için uzun sürebilir.</span>
              ) : result ? result.output : <span className="text-muted-foreground">Çeviri burada görünür.</span>}
            </div>
            {result && <span className="text-xs text-muted-foreground">{(result.ms / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} sn · <code className="font-mono">{result.model}</code></span>}
          </div>
        </section>

        {error && <PageError>{error}</PageError>}

        {result && (
          <section aria-labelledby="bilge-rate" className="flex flex-col gap-3 rounded-xl border p-4">
            <h3 id="bilge-rate" className="text-sm font-medium">Bu çeviri doğru mu?</h3>
            {rated?.saved ? (
              <p role="status" className="flex items-center gap-2 text-sm"><Check className="size-4 text-success" aria-hidden />
                {rated.rating === 'good' ? 'Doğru olarak kaydedildi.' : 'Hatalı olarak kaydedildi. Rapora eklenecek.'}
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => void save('good')} disabled={saving}><ThumbsUp />Doğru</Button>
                  <Button variant={rated?.rating === 'bad' ? 'secondary' : 'outline'} onClick={() => setRated({ rating: 'bad', saved: false })} disabled={saving}><ThumbsDown />Hatalı</Button>
                </div>
                {rated?.rating === 'bad' && (
                  <div className="grid gap-3">
                    <div className="grid gap-1.5">
                      <label htmlFor="bilge-fix" className="text-sm font-medium">Doğrusu</label>
                      <Textarea id="bilge-fix" value={correction} onChange={(e) => setCorrection(e.target.value)} rows={4} />
                      <p className="text-xs text-muted-foreground">Çeviriyi düzelt. Değiştirmezsen yalnız “hatalı” işareti kaydedilir.</p>
                    </div>
                    <div className="grid gap-1.5">
                      <label htmlFor="bilge-note" className="text-sm font-medium">Not <span className="font-normal text-muted-foreground">(isteğe bağlı)</span></label>
                      <Textarea id="bilge-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={2000}
                        placeholder="Ör. terim yanlış, cümle eksik, anlam ters çevrilmiş" />
                    </div>
                    <div><Button onClick={() => void save('bad')} disabled={saving}>{saving && <Loader2 className="motion-safe:animate-spin" />}Kaydet</Button></div>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        <section aria-labelledby="bilge-report" className="flex flex-col gap-3 rounded-xl border p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 id="bilge-report" className="text-sm font-medium">Geri bildirim raporu</h3>
            <span className="text-xs text-muted-foreground tabular-nums">{history.length} değerlendirme · {bad} hatalı</span>
          </div>
          <p className="text-sm text-muted-foreground">
            Değerlendirmeler yalnız bu bilgisayarda tutulur. Rapor e-posta, telefon, IBAN, kimlik no ve adresleri maskeler.
            Göndermek için raporu indirip Bilge’nin Hugging Face sayfasındaki tartışma bölümüne kendin yapıştır.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm" className={cn(!bad && 'pointer-events-none opacity-50')} aria-disabled={!bad}>
              <a href={api.bilgeExportUrl()} download><Download />Hatalıları indir (.md)</a>
            </Button>
            <Button asChild variant="ghost" size="sm" className={cn(!history.length && 'pointer-events-none opacity-50')} aria-disabled={!history.length}>
              <a href={api.bilgeExportUrl(true)} download><Download />Tümünü indir</a>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <a href={DISCUSSIONS} target="_blank" rel="noreferrer"><ExternalLink />Bilge tartışma sayfası</a>
            </Button>
          </div>
        </section>

        <p className="text-xs text-muted-foreground">
          <a href={LICENSE} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">Bilge ile geliştirilmiştir</a>.
          Bilge, TÜBİTAK BİLGEM’in modelidir. Burada kullanılan GGUF dosyası topluluk dönüşümüdür; TÜBİTAK BİLGEM tarafından test edilmemiştir.
        </p>
      </div>
    </PageShell>
  )
}
