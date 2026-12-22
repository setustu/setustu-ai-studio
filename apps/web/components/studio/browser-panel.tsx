'use client'
// Panel tarayıcısı: sunucuda çalışan gerçek Chromium. Ekran kareleri akar; fare, tekerlek ve klavye
// sayfaya iletilir. Yerel ve özel ağdaki adresler (alt kaynaklar dahil) sunucuda engellenir.
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent } from 'react'
import { ArrowLeft, ArrowRight, Bot, Check, ExternalLink, Globe, Lock, LockOpen, Monitor, RotateCw, Scan, Smartphone, Tablet, TriangleAlert, X } from 'lucide-react'
import type { BrowserAction, BrowserState } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { API } from '@/lib/api'
import { desktopBridge, type DesktopBridge } from '@/lib/desktop'
import { cn } from '@/lib/utils'
import type { BrowseVisit } from './job-view'

type Mod = 'Alt' | 'Control' | 'Meta' | 'Shift'
const mods = (e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): Mod[] =>
  [e.altKey && 'Alt', e.ctrlKey && 'Control', e.metaKey && 'Meta', e.shiftKey && 'Shift'].filter(Boolean) as Mod[]
const BUTTONS = ['left', 'middle', 'right'] as const
const embeddedBrowser = () => { const b = desktopBridge(); return b?.remote ? undefined : b }

/** Görünüm ölçüleri. "Panele sığdır" panelin boyutunu kullanır; diğerleri sabit ölçüdür ve panele ölçeklenir. */
const DEVICES = {
  fit: { label: 'Panele sığdır', hint: 'Panel boyutu', icon: Scan, w: 0, h: 0, mobile: false },
  desktop: { label: 'Masaüstü', hint: '1440 × 900', icon: Monitor, w: 1440, h: 900, mobile: false },
  tablet: { label: 'Tablet', hint: '768 × 1024', icon: Tablet, w: 768, h: 1024, mobile: true },
  mobile: { label: 'Mobil', hint: '390 × 844', icon: Smartphone, w: 390, h: 844, mobile: true },
} as const
type Device = keyof typeof DEVICES
const DEVICE_KEY = 'setustu-browser-device'
const ACTUAL_KEY = 'setustu-browser-actual'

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
  const [device, setDevice] = useState<Device>('fit')
  // %100: sabit ölçü küçültülmeden gösterilir, sahne kaydırılır.
  const [actual, setActual] = useState(false)
  useEffect(() => {
    const d = localStorage.getItem(DEVICE_KEY)
    if (d && d in DEVICES) setDevice(d as Device)
    setActual(localStorage.getItem(ACTUAL_KEY) === '1')
  }, [])
  const chooseDevice = (d: Device) => { setDevice(d); localStorage.setItem(DEVICE_KEY, d) }
  const toggleActual = () => setActual((a) => { localStorage.setItem(ACTUAL_KEY, a ? '0' : '1'); return !a })
  const preset = DEVICES[device]
  // Tarayıcının görünüm alanı: sığdırmada panel, aksi halde cihaz ölçüsü.
  const target = !size ? null : device === 'fit' ? { ...size, mobile: false } : { w: preset.w, h: preset.h, mobile: preset.mobile }
  const chain = useRef<Promise<unknown>>(Promise.resolve())
  // Masaüstü uygulamasında sayfa, pencereye gömülü gerçek bir tarayıcı görünümünde açılır; kare akışı yoktur.
  // Uygulama uzak sunucuya bağlıysa ajan sunucunun tarayıcısını kullanır; panel web'deki gibi onu gösterir.
  // Köprü ilk boyamadan sonra okunur (sunucu çiziminde window yok).
  const [desk, setDesk] = useState<DesktopBridge | undefined>(undefined)
  useEffect(() => { setDesk(embeddedBrowser()) }, [])

  // Eylemler sırayla gider (tıklama, yazma sırası korunur). Fare hareketi sıraya girmez: biri yoldayken
  // yalnız son konum bekletilir, böylece hareketler tıklamaları geciktirmez.
  const post = useCallback((a: BrowserAction) =>
    fetch(`${base}/action`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) }).catch(() => {}), [base])
  const moveBusy = useRef(false)
  const moveNext = useRef<BrowserAction | null>(null)
  const send = useCallback((a: BrowserAction) => {
    if (desk) {
      // Girdi (fare, klavye, tekerlek) gömülü görünüme doğrudan gider; yalnız gezinme komutları iletilir.
      if (a.type === 'navigate') void desk.browser.act(sid, { type: 'navigate', url: a.url })
      else if (a.type === 'back' || a.type === 'forward' || a.type === 'reload' || a.type === 'stop') void desk.browser.act(sid, { type: a.type })
      return
    }
    if (a.type === 'move') {
      if (moveBusy.current) { moveNext.current = a; return }
      moveBusy.current = true
      const run = (m: BrowserAction) => void post(m).then(() => {
        const n = moveNext.current
        moveNext.current = null
        if (n) run(n)
        else moveBusy.current = false
      })
      run(a)
      return
    }
    chain.current = chain.current.then(() => post(a))
  }, [post, desk, sid])
  const [cursor, setCursor] = useState('default')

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
  const sizeRef = useRef(target)
  sizeRef.current = target
  const ready = !!target
  useEffect(() => {
    if (!desk) return
    const off = desk.browser.onState((id, st) => { if (id === sid) { setState(st); setFatal(null) } })
    void desk.browser.attach(sid).then((st) => { if (st) setState(st) })
    return () => { off(); void desk.browser.detach(sid) }
  }, [desk, sid])
  useEffect(() => {
    if (!ready || desk !== undefined || embeddedBrowser()) return
    const s = sizeRef.current!
    // Retina ekranda kareler 2x üretilir; yoksa büyütülüp bulanık görünür.
    const dpr = Math.min(2, Math.max(1, Math.round(window.devicePixelRatio || 1)))
    const es = new EventSource(`${base}/stream?w=${s.w}&h=${s.h}&dpr=${dpr}`)
    es.addEventListener('frame', (e) => { const f = JSON.parse((e as MessageEvent<string>).data) as { data: string }; setFrame(f.data) })
    es.addEventListener('cursor', (e) => {
      const c = (JSON.parse((e as MessageEvent<string>).data) as { cursor: string }).cursor
      // Yalnız bilinen imleç adları (sayfanın url() imleçleri uygulanmaz).
      setCursor(/^[a-z-]{1,20}$/.test(c) ? c : 'default')
    })
    es.addEventListener('state', (e) => { setState(JSON.parse((e as MessageEvent<string>).data) as BrowserState); setFatal(null) })
    es.addEventListener('fatal', (e) => { setFatal((JSON.parse((e as MessageEvent<string>).data) as { message: string }).message); es.close() })
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) setFatal((f) => f ?? 'Tarayıcıya bağlanılamadı. Sunucu çalışıyor mu?') }
    return () => es.close()
  }, [ready, base, desk])
  const live = !!state
  useEffect(() => {
    if (!desk) return
    void desk.browser.device(sid, device === 'fit' ? null : { w: preset.w, h: preset.h, mobile: preset.mobile })
  }, [desk, sid, device, preset.w, preset.h, preset.mobile])
  useEffect(() => {
    if (!target || !live || desk) return
    send({ type: 'resize', w: target.w, h: target.h, mobile: target.mobile })
    // Yalnız hedef ölçü değişince gönderilir (sunucu aynı ölçüyü yok sayar).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.w, target?.h, target?.mobile, live, send])

  // Sabit ölçü panele sığacak şekilde küçültülür (%100 seçiliyse küçültülmez).
  const vw = state?.width ?? target?.w ?? 0
  const vh = state?.height ?? target?.h ?? 0
  const fixed = device !== 'fit'
  const scale = !fixed || !size || !vw ? 1 : actual && !desk ? 1 : Math.min(1, (size.w - 24) / vw, (size.h - 24) / vh)

  // Gömülü görünüm ekran kutusunun üstüne yerleşir. Konum her karede ölçülür (panel sürüklenince de izler).
  // Arayüzün açılır menü ve pencereleri görünümün altında kalacağı için onlar açıkken görünüm gizlenir.
  useEffect(() => {
    if (!desk) return
    let raf = 0
    let last = ''
    const tick = () => {
      const el = screen.current
      const overlay = document.querySelector('[data-radix-popper-content-wrapper], [role="dialog"][data-state="open"], [role="alertdialog"]')
      const r = el?.getBoundingClientRect()
      const b = !r || overlay ? { x: 0, y: 0, width: 0, height: 0 } : { x: r.left, y: r.top, width: r.width, height: r.height }
      const key = `${Math.round(b.x)},${Math.round(b.y)},${Math.round(b.width)},${Math.round(b.height)}`
      if (key !== last) { last = key; void desk.browser.bounds(sid, b) }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [desk, sid])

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
    <div className="@container/browser flex h-full min-h-0 flex-col">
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
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="sm" className="ml-0.5 h-7 gap-1 px-1.5 text-xs text-muted-foreground" aria-label={`Görünüm ölçüsü: ${preset.label}`} title="Görünüm ölçüsü">
              <preset.icon className="size-3.5" aria-hidden />
              {fixed && <span className="hidden font-mono tabular-nums @[28rem]/browser:inline">{Math.round(scale * 100)}%</span>}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuLabel className="text-xs text-muted-foreground">Görünüm ölçüsü</DropdownMenuLabel>
            {(Object.keys(DEVICES) as Device[]).map((id) => {
              const d = DEVICES[id]
              return (
                <DropdownMenuItem key={id} onSelect={() => chooseDevice(id)} className="gap-2.5">
                  <d.icon className="size-4" aria-hidden />
                  <span className="flex-1 whitespace-nowrap">{d.label}</span>
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{d.hint}</span>
                  <Check className={cn('size-3.5', device !== id && 'invisible')} aria-hidden />
                </DropdownMenuItem>
              )
            })}
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem checked={actual && !desk} disabled={!fixed || !!desk} onCheckedChange={toggleActual}>
              Gerçek boyut (%100)
            </DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>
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

      <div ref={stage} className={cn('relative min-h-0 flex-1', fixed ? 'bg-muted/60' : 'bg-white', fixed && actual ? 'overflow-auto' : 'overflow-hidden')}>
        <div className={cn(fixed && 'flex min-h-full min-w-full p-3', fixed && 'items-center justify-center')}>
        <div
          ref={screen} tabIndex={-1} role="application" aria-roledescription="uzak tarayıcı"
          aria-label={state?.title ? `Sayfa: ${state.title}` : 'Tarayıcı ekranı'}
          onPointerDown={onPointer} onPointerUp={onPointer} onPointerMove={onPointer}
          onContextMenu={(e) => e.preventDefault()}
          onFocus={() => keys.current?.focus()}
          style={{ cursor: url ? cursor : 'default', ...(fixed && vw ? { width: Math.round(vw * scale), height: Math.round(vh * scale) } : {}) }}
          className={cn(
            'select-none overflow-hidden bg-white outline-none',
            fixed ? 'relative shrink-0 shadow-sm ring-1 ring-border' : 'absolute inset-0',
            fixed && device !== 'desktop' && 'rounded-xl',
            focused && (fixed ? 'ring-2 ring-ring/40' : 'ring-2 ring-inset ring-ring/40'),
          )}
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
