'use client'
// Sohbet / İş seçici. Her zaman görünür; iş çalışırken yalnız modu gösterir, durunca değiştirilebilir.
import { Briefcase, MessageCircle } from 'lucide-react'
import type { JobMode } from '@setustu/shared'
import { cn } from '@/lib/utils'

export const MODES: { value: JobMode; label: string; hint: string; icon: typeof Briefcase }[] = [
  { value: 'chat', label: 'Sohbet', hint: 'Doğrudan konuşma; araç kullanılmaz', icon: MessageCircle },
  { value: 'work', label: 'İş', hint: 'Plan, dosya, tarayıcı, terminal ve onaylarla çalışan ajan', icon: Briefcase },
]

export function ModeSwitch({ value, onChange, className }: { value: JobMode; onChange?: (m: JobMode) => void; className?: string }) {
  if (!onChange) {
    const m = MODES.find((x) => x.value === value)!
    return (
      <span className={cn('inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-muted px-2 text-xs text-muted-foreground', className)} title={m.hint}>
        <m.icon className="size-3.5" aria-hidden />{m.label}
      </span>
    )
  }
  return (
    <div role="radiogroup" aria-label="Mod" className={cn('flex h-8 shrink-0 items-center rounded-lg bg-muted p-0.5', className)}>
      {MODES.map((m, i) => {
        const on = value === m.value
        return (
          <button
            key={m.value} type="button" role="radio" aria-checked={on} title={m.hint}
            tabIndex={on ? 0 : -1} data-mode={m.value}
            onClick={() => onChange(m.value)}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
              e.preventDefault()
              const next = MODES[(i + (e.key === 'ArrowRight' ? 1 : MODES.length - 1)) % MODES.length]!
              onChange(next.value)
              ;(e.currentTarget.parentElement?.querySelector(`[data-mode="${next.value}"]`) as HTMLElement | null)?.focus()
            }}
            className={cn(
              'flex h-7 items-center gap-1.5 rounded-md px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50',
              on ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <m.icon className="size-3.5" aria-hidden />{m.label}
          </button>
        )
      })}
    </div>
  )
}
