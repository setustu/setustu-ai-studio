import { cn } from '@/lib/utils'

/** Etiketi ve açıklaması olan aç/kapat anahtarı. */
export function Toggle({ label, hint, on, disabled, onChange }: { label: string; hint: string; on: boolean; disabled: boolean; onChange(v: boolean): void }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0"><p className="text-sm font-medium">{label}</p><p className="text-sm text-muted-foreground">{hint}</p></div>
      <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
        className={cn('relative h-6 w-11 shrink-0 rounded-full border outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-60', on ? 'border-primary bg-primary' : 'bg-muted')}>
        <span aria-hidden className={cn('absolute top-1/2 left-0.5 size-4.5 -translate-y-1/2 rounded-full bg-background shadow-sm ring-1 ring-border transition-transform motion-reduce:transition-none', on && 'translate-x-5')} />
      </button>
    </div>
  )
}
