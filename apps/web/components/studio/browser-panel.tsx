'use client'
// Panel tarayıcısı: sunucuda çalışan gerçek Chromium. Ekran kareleri akar; fare, tekerlek ve klavye
// sayfaya iletilir. Yerel ve özel ağdaki adresler (alt kaynaklar dahil) sunucuda engellenir.
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent } from 'react'
import { ArrowLeft, ArrowRight, Bot, ExternalLink, Globe, Lock, LockOpen, RotateCw, TriangleAlert, X } from 'lucide-react'
import type { BrowserAction, BrowserState } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { API } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { BrowseVisit } from './job-view'

type Mod = 'Alt' | 'Control' | 'Meta' | 'Shift'
const mods = (e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): Mod[] =>
  [e.altKey && 'Alt', e.ctrlKey && 'Control', e.metaKey && 'Meta', e.shiftKey && 'Shift'].filter(Boolean) as Mod[]
const BUTTONS = ['left', 'middle', 'right'] as const

/** sid: tarayıcı oturumu. Açık işte işin oturumu (ajanın kullandığı), yoksa kullanıcının kendi oturumu. */
export function BrowserPanel({ visits, sid, agentActive = false }: { visits: BrowseVisit[]; sid: string; agentActive?: boolean }) {
  const base = `${API.replace(/\/$/, '')}/api/browser/${sid}`

  const [state, setState] = useState<BrowserState | null>(null)
  const [frame, setFrame] = useState<string | null>(null)
  const [fatal, setFatal] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState(false)
  const [focused, setFocused] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const screen = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  // Klavye girdisi görünmez bir yazı alanında toplanır: ölü tuşlar, Türkçe karakterler ve IME doğru çalışır.
  const keys = useRef<HTMLTextAreaElement>(null)
  const composing = useRef(false)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const chain = useRef<Promise<unknown>>(Promise.resolve())

  // Eylemler sırayla gider (tıklama, yazma sırası korunur).
  const send = useCallback((a: BrowserAction) => {
    chain.current = chain.current.then(() =>
      fetch(`${base}/action`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) }).catch(() => {}))
  }, [base])

  // Sahne boyutu: tarayıcının görünüm alanı panelin boyutunu izler.
  useEffect(() => {
    const el = stage.current
    if (!el) return
    let t: ReturnType<typeof setTimeout> | undefined
    const ro = new ResizeObserver(([e]) => {
      const w = Math.max(200, Math.round(e!.contentRect.width))
      const h = Math.max(200, Math.round(e!.contentRect.height))
      clearTimeout(t)
      t = setTimeout(() => setSize((s) => (s && s.w === w && s.h === h ? s : { w, h })), 150)
    })
    ro.observe(el)
    return () => { ro.disconnect(); clearTimeout(t) }
  }, [])

  // Akış bir kez açılır; sonraki boyut değişiklikleri eylem olarak gider.
  const sizeRef = useRef(size)
  sizeRef.current = size
  const ready = !!size
  useEffect(() => {
    if (!ready) return
    const s = sizeRef.current!
    // Retina ekranda kareler 2x üretilir; yoksa büyütülüp bulanık görünür.
    const dpr = Math.min(2, Math.max(1, Math.round(window.devicePixelRatio || 1)))
    const es = new EventSource(`${base}/stream?w=${s.w}&h=${s.h}&dpr=${dpr}`)
    es.addEventListener('frame', (e) => { const f = JSON.parse((e as MessageEvent<string>).data) as { data: string }; setFrame(f.data) })
    es.addEventListener('state', (e) => { setState(JSON.parse((e as MessageEvent<string>).data) as BrowserState); setFatal(null) })
    es.addEventListener('fatal', (e) => { setFatal((JSON.parse((e as MessageEvent<string>).data) as { message: string }).message); es.close() })
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) setFatal((f) => f ?? 'Tarayıcıya bağlanılamadı. Sunucu çalışıyor mu?') }
    return () => es.close()
  }, [ready, base])
  useEffect(() => {
    if (size && state && (size.w !== state.width || size.h !== state.height)) send({ type: 'resize', w: size.w, h: size.h })
    // state.width/height değişince yeniden tetiklenmesin: yalnız panel boyutu değişince.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, send])

  const url = state?.url && state.url !== 'about:blank' ? state.url : ''
  useEffect(() => { if (!editing) setDraft(url) }, [url, editing])

  // Ajan yeni bir sayfa açınca kullanıcı henüz gezinmediyse aynısı canlı açılır.
  const seen = useRef(0)
  useEffect(() => {
    if (visits.length <= seen.current) return
    const last = visits[visits.length - 1]!
    seen.current = visits.length
    if (state && !url) send({ type: 'navigate', url: last.finalUrl })
  }, [visits, state, url, send])

  function navigate(raw: string) {
    const t = raw.trim()
    if (!t) return
    setEditing(false)
    input.current?.blur()
    send({ type: 'navigate', url: t })
    keys.current?.focus()
  }

  // Ekran koordinatı → sayfa koordinatı.
  const point = (e: { clientX: number; clientY: number }) => {
    const r = screen.current!.getBoundingClientRect()
    const w = state?.width ?? r.width
    const h = state?.height ?? r.height
    return { x: Math.max(0, Math.round(((e.clientX - r.left) / r.width) * w)), y: Math.max(0, Math.round(((e.clientY - r.top) / r.height) * h)) }
  }
  const moving = useRef<number | null>(null)
  const onPointer = (e: PointerEvent<HTMLDivElement>) => {
    if (!state || !url) return
    const p = point(e)
    if (e.type === 'pointermove') {
      if (moving.current !== null) return
      moving.current = requestAnimationFrame(() => { moving.current = null; send({ type: 'move', ...p }) })
      return
    }
    e.preventDefault()
    keys.current?.focus()
    const button = BUTTONS[e.button] ?? 'left'
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId)
    send({ type: e.type === 'pointerdown' ? 'down' : 'up', ...p, button, clickCount: Math.min(3, Math.max(1, e.detail || 1)), mods: mods(e) })
  }

  // Tekerlek: React'in pasif dinleyicisi sayfayı kaydırmayı engelleyemez, elle bağlanır.
  const pointRef = useRef(point)
  pointRef.current = point
  useEffect(() => {
    const el = screen.current
    if (!el) return
    let acc = { dx: 0, dy: 0, x: 0, y: 0 }
    let raf: number | null = null
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const p = pointRef.current(e)
      const k = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 400 : 1
      acc = { dx: acc.dx + e.deltaX * k, dy: acc.dy + e.deltaY * k, ...p }
      raf ??= requestAnimationFrame(() => {
        raf = null
        const a = acc
        acc = { dx: 0, dy: 0, x: 0, y: 0 }
        send({ type: 'wheel', x: a.x, y: a.y, dx: Math.max(-5000, Math.min(5000, a.dx)), dy: Math.max(-5000, Math.min(5000, a.dy)) })
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [send])

  // Karakterler input olayıyla gelir; burada yalnız özel tuşlar ve kısayollar.
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!state || !url || composing.current || e.nativeEvent.isComposing) return
    const cmd = e.metaKey || e.ctrlKey
    if (cmd && e.key.toLowerCase() === 'v') return // yapıştırma olayına bırak
    if (cmd && e.key.toLowerCase() === 'l') { e.preventDefault(); input.current?.focus(); return }
    if (e.key.length === 1 && !cmd) return // karakter: input olayı gönderir
    if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Dead', 'Unidentified', 'Process'].includes(e.key)) return
    e.preventDefault()
    send({ type: 'key', key: e.key === ' ' ? 'Space' : e.key, mods: mods(e) })
  }
  const flush = (el: HTMLTextAreaElement) => {
    const t = el.value
    el.value = ''
    if (t && state && url) send({ type: 'text', text: t.slice(0, 5000) })
  }
  const onInput = (e: FormEvent<HTMLTextAreaElement>) => { if (!composing.current) flush(e.currentTarget) }

  let secure = false
  try { secure = new URL(url).protocol === 'https:' } catch { /* boş */ }
  const loading = !!state?.loading

  return (
    <div className="flex h-full min-h-0 flex-col">
      <form className="flex shrink-0 items-center gap-0.5 border-b px-2 py-1.5" onSubmit={(e) => { e.preventDefault(); navigate(draft) }} role="search" aria-label="Tarayıcı adres çubuğu">
        <Button type="button" variant="ghost" size="icon" className="size-7" disabled={!state?.canGoBack} onClick={() => send({ type: 'back' })} aria-label="Geri" title="Geri"><ArrowLeft /></Button>
        <Button type="button" variant="ghost" size="icon" className="size-7" disabled={!state?.canGoForward} onClick={() => send({ type: 'forward' })} aria-label="İleri" title="İleri"><ArrowRight /></Button>
        {loading
          ? <Button type="button" variant="ghost" size="icon" className="size-7" onClick={() => send({ type: 'stop' })} aria-label="Durdur" title="Durdur"><X /></Button>
          : <Button type="button" variant="ghost" size="icon" className="size-7" disabled={!url} onClick={() => send({ type: 'reload' })} aria-label="Yenile" title="Yenile"><RotateCw /></Button>}
        <div className={cn(
          'ml-1 flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-full border border-transparent bg-muted px-3 text-xs transition-colors',
          'focus-within:border-ring/60 focus-within:bg-background focus-within:ring-[3px] focus-within:ring-ring/20',
        )}>
          {url && !editing
            ? (secure ? <Lock className="size-3 shrink-0 text-muted-foreground" aria-label="Güvenli bağlantı" /> : <LockOpen className="size-3 shrink-0 text-warning" aria-label="Şifresiz bağlantı" />)
            : <Globe className="size-3 shrink-0 text-muted-foreground" aria-hidden />}
          <label htmlFor="browser-address" className="sr-only">Adres</label>
          <input
            id="browser-address" ref={input} value={draft} spellCheck={false} autoComplete="off" autoCapitalize="off" inputMode="url"
            placeholder="Adres yazın, örnek: esensogutma.com"
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => { setEditing(true); e.currentTarget.select() }}
            onBlur={() => setEditing(false)}
            onKeyDown={(e) => { if (e.key === 'Escape') { setDraft(url); e.currentTarget.blur() } }}
            className="h-full min-w-0 flex-1 bg-transparent font-mono outline-none placeholder:font-sans placeholder:text-muted-foreground"
          />
        </div>
        {url && (
          <Button variant="ghost" size="icon" className="size-7" asChild>
            <a href={url} target="_blank" rel="noopener noreferrer nofollow" aria-label="Kendi tarayıcınızda açın" title="Kendi tarayıcınızda açın"><ExternalLink /></a>
          </Button>
        )}
      </form>

      <div className="relative h-0.5 shrink-0 overflow-hidden" aria-hidden>
        {loading && <div className="absolute inset-y-0 w-1/3 bg-primary motion-safe:animate-[browser-progress_1.1s_ease-in-out_infinite]" />}
      </div>

      {agentActive && (
        <div className="flex shrink-0 items-center gap-2 border-b bg-primary/5 px-3 py-1.5 text-xs" role="status">
          <Bot className="size-3.5 shrink-0 text-primary" aria-hidden />
          <span>Ajan bu tarayıcıyı kullanıyor. İzleyebilir, gerekirse araya girebilirsiniz.</span>
        </div>
      )}

      {state?.error && (
        <div role="alert" className="flex shrink-0 items-center gap-2 border-b bg-destructive/5 px-3 py-1.5 text-xs">
          <TriangleAlert className="size-3.5 shrink-0 text-destructive" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{state.error}</span>
          {url && <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => send({ type: 'reload' })}>Tekrar dene</Button>}
        </div>
      )}

      <div ref={stage} className="relative min-h-0 flex-1 overflow-hidden bg-white">
        <div
          ref={screen} tabIndex={-1} role="application" aria-roledescription="uzak tarayıcı"
          aria-label={state?.title ? `Sayfa: ${state.title}` : 'Tarayıcı ekranı'}
          onPointerDown={onPointer} onPointerUp={onPointer} onPointerMove={onPointer}
          onContextMenu={(e) => e.preventDefault()}
          onFocus={() => keys.current?.focus()}
          className={cn('absolute inset-0 cursor-default select-none outline-none', focused && 'ring-2 ring-inset ring-ring/40')}
        >
          <textarea
            ref={keys} aria-label="Sayfaya yazın" autoCapitalize="off" autoComplete="off" autoCorrect="off" spellCheck={false}
            onKeyDown={onKey} onInput={onInput}
            onCompositionStart={() => { composing.current = true }}
            onCompositionEnd={(e) => { composing.current = false; flush(e.currentTarget) }}
            onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
            className="pointer-events-none absolute top-0 left-0 size-px resize-none opacity-0"
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {frame && url && <img src={`data:image/jpeg;base64,${frame}`} alt="" draggable={false} className="pointer-events-none size-full object-fill" />}
        </div>

        {(!url || fatal) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background p-8 text-center">
            {fatal ? <TriangleAlert className="size-8 text-warning" aria-hidden /> : <Globe className="size-8 text-muted-foreground/60" aria-hidden />}
            <p className="text-sm font-medium">{fatal ? 'Tarayıcı açılamadı' : state ? 'Bir adres yazın' : 'Tarayıcı başlatılıyor…'}</p>
            <p className="max-w-72 text-xs text-muted-foreground">
              {fatal ?? 'Sayfa gerçek bir tarayıcıda açılır; tıklayabilir, yazabilir, kaydırabilirsiniz. Yerel ve özel ağdaki adresler açılmaz.'}
            </p>
          </div>
        )}
      </div>

      {visits.length > 0 && (
        <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-t p-1.5" aria-label="Ajanın açtığı sayfalar">
          <span className="flex shrink-0 items-center gap-1 px-1 text-[11px] text-muted-foreground"><Bot className="size-3" aria-hidden />Ajan açtı:</span>
          {visits.map((v) => {
            let h = v.finalUrl
            try { h = new URL(v.finalUrl).host } catch { /* ham */ }
            return (
              <button key={v.id} type="button" onClick={() => send({ type: 'navigate', url: v.finalUrl })} title={v.finalUrl}
                className="max-w-40 shrink-0 truncate rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground">
                {v.title || h}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
