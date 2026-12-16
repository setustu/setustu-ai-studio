'use client'
// Terminal paneli. "Ajan" sekmesi ajanın çalıştırdığı komutları ve çıktılarını gösterir (masaüstünde canlı akar);
// masaüstü uygulamasında ayrıca kullanıcının kendi kabuğu sekmeler hâlinde açılır (gerçek terminal, xterm).
import '@xterm/xterm/css/xterm.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Bot, Plus, SquareTerminal, TerminalSquare, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { desktopBridge, type AgentOutput, type TerminalBridge, type TerminalInfo } from '@/lib/desktop'
import type { TerminalCommand } from './job-view'

interface Props {
  commands: TerminalCommand[]
  running: boolean
  /** İşin çalıştığı yerel klasör (yoksa sunucudaki yalıtılmış ortam). */
  workspace?: { id: string; name: string; path: string } | null
}

type Shell = TerminalInfo & { buffer: string }

export function TerminalPanel({ commands, running, workspace }: Props) {
  // Köprü yalnız tarayıcıda okunur (sunucu çizimiyle uyuşsun).
  const [term, setTerm] = useState<TerminalBridge | undefined>()
  useEffect(() => setTerm(desktopBridge()?.terminal), [])
  const [shells, setShells] = useState<Shell[]>([])
  const [tab, setTab] = useState<string>('agent')
  const [error, setError] = useState<string | null>(null)

  // Uygulamada açık kabuklar: panel yeniden açılınca kaldığı yerden (tampondan) devam eder.
  useEffect(() => {
    if (!term) return
    void term.list().then((l) => setShells(l ?? []))
    const off = term.onExit((id) => setShells((s) => s.map((x) => (x.id === id ? { ...x, alive: false } : x))))
    return off
  }, [term])

  const open = useCallback(async () => {
    if (!term) return
    setError(null)
    const ok = await term.available()
    if (!ok?.ok) { setError(`Terminal açılamadı${ok?.error ? `: ${ok.error}` : ''}`); return }
    try {
      const s = await term.create(workspace ? { workspaceId: workspace.id } : {})
      if (!s) return
      setShells((l) => [...l, { ...s, buffer: '' }])
      setTab(s.id)
    } catch (e) { setError(String(e)) }
  }, [term, workspace])

  function close(id: string) {
    void term?.close(id)
    setShells((l) => l.filter((s) => s.id !== id))
    if (tab === id) setTab('agent')
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-neutral-950 text-neutral-200">
      <div className="flex h-9 shrink-0 items-stretch gap-0.5 overflow-x-auto border-b border-white/10 px-1.5" role="tablist" aria-label="Terminaller">
        <TabButton active={tab === 'agent'} onClick={() => setTab('agent')} icon={<Bot className="size-3.5" aria-hidden />} label="Ajan" />
        {shells.map((s) => (
          <TabButton key={s.id} active={tab === s.id} onClick={() => setTab(s.id)} onClose={() => close(s.id)}
            icon={<SquareTerminal className={cn('size-3.5', !s.alive && 'opacity-50')} aria-hidden />} label={s.title} title={s.cwd} />
        ))}
        {term && (
          <button type="button" onClick={() => void open()} aria-label={workspace ? `${workspace.name} klasöründe yeni terminal` : 'Yeni terminal'}
            title={workspace ? `${workspace.name} klasöründe yeni terminal` : 'Yeni terminal (ana klasörde)'}
            className="my-1 flex w-7 shrink-0 items-center justify-center rounded text-neutral-400 hover:bg-white/10 hover:text-neutral-100 focus-visible:outline-2 focus-visible:outline-neutral-400">
            <Plus className="size-4" />
          </button>
        )}
        <span className="ml-auto self-center truncate pl-2 pr-1.5 font-mono text-[11px] text-neutral-500" title={workspace?.path}>
          {tab === 'agent' ? (workspace ? workspace.path : 'sunucu · ağ kapalı') : shells.find((s) => s.id === tab)?.cwd}
        </span>
      </div>
      {error && <p role="alert" className="border-b border-white/10 px-3 py-1.5 text-xs text-red-400">{error}</p>}
      <div className="relative min-h-0 flex-1">
        <div className={cn('absolute inset-0', tab !== 'agent' && 'hidden')}>
          <AgentLog commands={commands} running={running} local={!!workspace} canOpen={!!term} onOpen={() => void open()} />
        </div>
        {term && shells.map((s) => (
          <div key={s.id} className={cn('absolute inset-0 p-1.5', tab !== s.id && 'hidden')}>
            <XTerm bridge={term} shell={s} active={tab === s.id} />
          </div>
        ))}
      </div>
    </div>
  )
}

function TabButton({ active, onClick, onClose, icon, label, title }: { active: boolean; onClick(): void; onClose?(): void; icon: React.ReactNode; label: string; title?: string }) {
  return (
    <div className={cn('group my-1 flex max-w-44 shrink-0 items-center rounded text-xs', active ? 'bg-white/10 text-neutral-50' : 'text-neutral-400 hover:bg-white/5 hover:text-neutral-200')}>
      <button type="button" role="tab" aria-selected={active} onClick={onClick} title={title}
        className="flex min-w-0 items-center gap-1.5 rounded px-2 py-1 focus-visible:outline-2 focus-visible:outline-neutral-400">
        {icon}<span className="truncate">{label}</span>
      </button>
      {onClose && (
        <button type="button" onClick={onClose} aria-label={`${label} terminalini kapat`}
          className="mr-0.5 flex size-5 items-center justify-center rounded text-neutral-500 hover:bg-white/10 hover:text-neutral-100 focus-visible:outline-2 focus-visible:outline-neutral-400">
          <X className="size-3" />
        </button>
      )}
    </div>
  )
}

/** Ajanın komutları. Masaüstünde yerel komutun çıktısı bitmeden de akar. */
function AgentLog({ commands, running, local, canOpen, onOpen }: { commands: TerminalCommand[]; running: boolean; local: boolean; canOpen: boolean; onOpen(): void }) {
  const end = useRef<HTMLDivElement>(null)
  const [live, setLive] = useState<Record<string, { command: string; out: string }>>({})
  useEffect(() => {
    const t = desktopBridge()?.terminal
    if (!t) return
    return t.onAgent((o: AgentOutput) => setLive((m) => {
      if (o.done) { const { [o.id]: _gone, ...rest } = m; return rest }
      const cur = m[o.id] ?? { command: o.command, out: '' }
      return { ...m, [o.id]: { command: cur.command, out: (cur.out + (o.chunk ?? '')).slice(-50_000) } }
    }))
  }, [])
  const liveList = Object.entries(live)
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [commands.length, liveList.length, liveList.at(-1)?.[1].out.length])

  if (!commands.length && !liveList.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
        <TerminalSquare className="size-8 text-neutral-600" aria-hidden />
        <p className="text-sm font-medium text-neutral-200">Henüz komut çalışmadı</p>
        <p className="max-w-72 text-xs text-neutral-400">
          {local
            ? 'Ajanın bu klasörde çalıştırdığı komutlar ve çıktıları burada görünür. Her komut önce onayınıza gelir.'
            : 'Ajan kabuk komutu çalıştırdığında komut ve çıktısı burada görünür. Sunucuda komutlar yalıtılmış, ağı kapalı bir ortamda çalışır.'}
        </p>
        {canOpen && (
          <button type="button" onClick={onOpen} className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-white/15 px-2.5 py-1 text-xs text-neutral-200 hover:bg-white/10">
            <Plus className="size-3.5" aria-hidden />Kendi terminalini aç
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="h-full overflow-auto px-3 py-2 font-mono text-[12px] leading-5" role="log" aria-label="Ajan komutları">
      {commands.map((c) => (
        <div key={c.id} className="mb-3">
          <div className="flex gap-2">
            <span className="select-none text-emerald-400">$</span>
            <span className="break-all whitespace-pre-wrap text-neutral-50">{c.command}</span>
          </div>
          {c.stdout && <pre className="break-all whitespace-pre-wrap text-neutral-300">{c.stdout.replace(/\n$/, '')}</pre>}
          {c.stderr && <pre className="break-all whitespace-pre-wrap text-amber-300/90">{c.stderr.replace(/\n$/, '')}</pre>}
          <div className={cn('mt-0.5 text-[11px]', c.exitCode === 0 ? 'text-neutral-500' : 'text-red-400')}>
            çıkış {c.exitCode} · {c.ms < 1000 ? `${c.ms} ms` : `${(c.ms / 1000).toFixed(1)} sn`}
          </div>
        </div>
      ))}
      {liveList.map(([id, l]) => (
        <div key={id} className="mb-3">
          <div className="flex gap-2">
            <span className="select-none text-emerald-400">$</span>
            <span className="break-all whitespace-pre-wrap text-neutral-50">{l.command}</span>
          </div>
          {l.out && <pre className="break-all whitespace-pre-wrap text-neutral-300">{l.out.replace(/\n$/, '')}</pre>}
          <div className="mt-0.5 text-[11px] text-sky-300" role="status">çalışıyor…</div>
        </div>
      ))}
      {running && !liveList.length && <span className="inline-block h-4 w-2 animate-pulse bg-neutral-400 motion-reduce:animate-none" aria-hidden />}
      <div ref={end} />
    </div>
  )
}

/** Gerçek terminal görünümü. xterm yalnız tarayıcıda yüklenir. */
function XTerm({ bridge, shell, active }: { bridge: TerminalBridge; shell: Shell; active: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const api = useRef<{ focus(): void; fit(): void } | null>(null)
  const { id, buffer } = shell

  useEffect(() => {
    let disposed = false
    const cleanup: (() => void)[] = []
    void (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')])
      const el = host.current
      if (disposed || !el) return
      const t = new Terminal({
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12, lineHeight: 1.2,
        cursorBlink: true, scrollback: 5000, macOptionIsMeta: true,
        theme: { background: '#0a0a0a', foreground: '#e5e5e5', cursor: '#e5e5e5', selectionBackground: '#3a3a3a' },
      })
      const fit = new FitAddon()
      t.loadAddon(fit)
      t.open(el)
      const refit = () => { if (el.offsetWidth > 0 && el.offsetHeight > 0) { try { fit.fit() } catch { /* görünmüyor */ } } }
      refit()
      if (buffer) t.write(buffer)
      const d = t.onData((s) => void bridge.write(id, s))
      const r = t.onResize(({ cols, rows }) => void bridge.resize(id, cols, rows))
      void bridge.resize(id, t.cols, t.rows)
      cleanup.push(bridge.onData((tid, chunk) => { if (tid === id) t.write(chunk) }))
      cleanup.push(bridge.onExit((tid, code) => { if (tid === id) t.write(`\r\n\x1b[90m[süreç bitti, çıkış ${code}]\x1b[0m\r\n`) }))
      const ro = new ResizeObserver(refit)
      ro.observe(el)
      cleanup.push(() => { ro.disconnect(); d.dispose(); r.dispose(); t.dispose() })
      api.current = { focus: () => t.focus(), fit: refit }
      t.focus()
    })()
    return () => { disposed = true; api.current = null; for (const c of cleanup) c() }
    // Tampon yalnız ilk açılışta yazılır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridge, id])

  useEffect(() => { if (active) requestAnimationFrame(() => { api.current?.fit(); api.current?.focus() }) }, [active])

  return <div ref={host} className="h-full w-full" aria-label={`Terminal: ${shell.title}`} />
}
