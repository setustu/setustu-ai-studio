'use client'
// Elle değiştirilebilen alan genişlikleri: sürükleme tutamacı, klavye desteği ve tarayıcıda saklama.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type KeyboardEvent, type PointerEvent } from 'react'
import { SidebarProvider } from '@/components/ui/sidebar'
import { cn } from '@/lib/utils'

export interface WidthSpec { key: string; initial: number; min: number; max: number }

export const SIDEBAR_WIDTH: WidthSpec = { key: 'setustu-w-sidebar', initial: 256, min: 200, max: 420 }
export const PANEL_WIDTH: WidthSpec = { key: 'setustu-w-panel', initial: 480, min: 320, max: 3000 }

const clamp = (v: number, s: WidthSpec) => Math.round(Math.min(s.max, Math.max(s.min, v)))

/** Genişlik değeri; ilk boyamada varsayılan, sonra tarayıcıda saklanan değer (hidrasyon uyuşmazlığı olmasın). */
export function useStoredWidth(spec: WidthSpec) {
  const [width, setWidth] = useState(spec.initial)
  useEffect(() => {
    const saved = Number(localStorage.getItem(spec.key))
    if (Number.isFinite(saved) && saved > 0) setWidth(clamp(saved, spec))
  }, [spec])
  const set = useCallback((v: number) => setWidth(clamp(v, spec)), [spec])
  const commit = useCallback((v: number) => localStorage.setItem(spec.key, String(clamp(v, spec))), [spec])
  const reset = useCallback(() => { setWidth(spec.initial); localStorage.removeItem(spec.key) }, [spec])
  return { width, set, commit, reset }
}

interface HandleProps {
  spec: WidthSpec
  width: number
  set(v: number): void
  commit(v: number): void
  reset(): void
  /** Tutamaç alanın hangi kenarında: 'end' sağ kenar (sağa çekince büyür), 'start' sol kenar (sola çekince büyür). */
  edge: 'start' | 'end'
  label: string
  className?: string
  /** O anki ekrana göre üst sınır (ör. ana alana yer bırakmak için). */
  limit?: () => number
}

/** Dikey ayırıcı. Sürükle, ok tuşlarıyla 16 px (Shift ile 64 px) değiştir, çift tıkla ya da Enter ile varsayılana dön. */
export function ResizeHandle({ spec, width, set, commit, reset, edge, label, className, limit }: HandleProps) {
  // Ekrana bağlı üst sınır yalnız tarayıcıda hesaplanır (sunucu çiziminde document yok).
  const [cap, setCap] = useState(spec.max)
  useEffect(() => {
    if (!limit) return
    const update = () => setCap(Math.max(spec.min, Math.min(spec.max, limit())))
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [limit, spec.min, spec.max])
  const fit = (v: number) => clamp(Math.min(v, limit ? Math.max(spec.min, limit()) : v), spec)
  const drag = useRef<{ x: number; w: number; last: number } | null>(null)
  const [active, setActive] = useState(false)
  const dir = edge === 'end' ? 1 : -1

  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, w: width, last: width }
    setActive(true)
    document.documentElement.dataset.resizing = 'true'
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d) return
    const next = fit(d.w + (e.clientX - d.x) * dir)
    if (next !== d.last) { d.last = next; set(next) }
  }
  function up() {
    const d = drag.current
    if (!d) return
    drag.current = null
    setActive(false)
    delete document.documentElement.dataset.resizing
    commit(d.last)
  }
  function key(e: KeyboardEvent<HTMLDivElement>) {
    const step = e.shiftKey ? 64 : 16
    let next: number | null = null
    if (e.key === 'ArrowRight') next = width + step * dir
    else if (e.key === 'ArrowLeft') next = width - step * dir
    else if (e.key === 'Home') next = spec.min
    else if (e.key === 'End') next = spec.max
    else if (e.key === 'Enter') { e.preventDefault(); reset(); return }
    if (next === null) return
    e.preventDefault()
    const v = fit(next)
    set(v)
    commit(v)
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={spec.min}
      aria-valuemax={cap}
      aria-valuetext={`${width} piksel`}
      tabIndex={0}
      title={`${label}: sürükleyin, çift tıklayınca varsayılana döner`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={reset}
      onKeyDown={key}
      className={cn(
        'group/resize absolute inset-y-0 z-30 flex w-3 cursor-col-resize touch-none justify-center outline-none',
        edge === 'end' ? '-right-1.5' : '-left-1.5',
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          'h-full w-px bg-transparent transition-colors group-hover/resize:bg-primary/40 group-focus-visible/resize:bg-primary',
          active && 'w-0.5 bg-primary',
        )}
      />
    </div>
  )
}

const SidebarWidthContext = createContext<ReturnType<typeof useStoredWidth> | null>(null)

/** Kenar çubuğu genişliğini taşıyan sağlayıcı: SidebarProvider'ın yerine kullanılır. */
export function ResizableSidebarProvider({ children }: { children: ReactNode }) {
  const w = useStoredWidth(SIDEBAR_WIDTH)
  return (
    <SidebarWidthContext.Provider value={w}>
      <SidebarProvider style={{ '--sidebar-width': `${w.width}px` } as React.CSSProperties}>{children}</SidebarProvider>
    </SidebarWidthContext.Provider>
  )
}

export function SidebarResizeHandle() {
  const w = useContext(SidebarWidthContext)
  if (!w) return null
  return <ResizeHandle spec={SIDEBAR_WIDTH} {...w} edge="end" label="Kenar çubuğu genişliği" className="hidden md:flex" />
}
