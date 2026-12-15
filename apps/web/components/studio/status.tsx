import type { JobStatus } from '@setustu/shared'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

export const STATUS_LABEL: Record<JobStatus, string> = {
  queued: 'Sırada', running: 'Çalışıyor', needs_approval: 'Onay bekliyor', done: 'Tamamlandı', failed: 'Başarısız', cancelled: 'Durduruldu',
}

export function StatusDot({ status, className }: { status: JobStatus | null; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-block size-2 shrink-0 rounded-full bg-muted-foreground/50',
        (status === 'running' || status === 'queued') && 'bg-info motion-safe:animate-pulse',
        status === 'needs_approval' && 'bg-warning',
        status === 'done' && 'bg-success',
        status === 'failed' && 'bg-destructive',
        className,
      )}
    />
  )
}

export function StatusBadge({ status }: { status: JobStatus }) {
  return (
    <Badge variant="outline" className="gap-1.5 font-normal">
      <StatusDot status={status} />
      {STATUS_LABEL[status]}
    </Badge>
  )
}

export const money = (n: number | null) => (n === null ? 'bilinmiyor' : `$${n.toFixed(3).replace('.', ',')}`)

export const isBusy = (s: JobStatus | null) => s === 'running' || s === 'queued' || s === 'needs_approval'
