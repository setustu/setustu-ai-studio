'use client'
// Ajanın terminali: çalıştırdığı komutlar ve çıktıları. Kullanıcı yalnız izler.
import { useEffect, useRef } from 'react'
import { TerminalSquare } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { TerminalCommand } from './job-view'

export function TerminalPanel({ commands, running }: { commands: TerminalCommand[]; running: boolean }) {
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [commands.length])

  if (!commands.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
        <TerminalSquare className="size-8 text-muted-foreground/60" aria-hidden />
        <p className="text-sm font-medium">Henüz komut çalışmadı</p>
        <p className="max-w-64 text-xs text-muted-foreground">Ajan kabuk komutu çalıştırdığında komut ve çıktısı burada görünür. Komutlar yalıtılmış, ağı kapalı bir ortamda çalışır.</p>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-neutral-950 text-neutral-200">
      <div className="flex shrink-0 items-center gap-2 border-b border-white/10 px-3 py-1.5 text-[11px] text-neutral-400">
        <span className="font-mono">sh · /work</span>
        <span className="ml-auto">ağ kapalı</span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-3 py-2 font-mono text-[12px] leading-5" role="log" aria-label="Terminal çıktısı">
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
        {running && <span className="inline-block h-4 w-2 animate-pulse bg-neutral-400 motion-reduce:animate-none" aria-hidden />}
        <div ref={end} />
      </div>
    </div>
  )
}
