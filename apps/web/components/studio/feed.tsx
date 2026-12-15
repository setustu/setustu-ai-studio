'use client'
// İş akışı: mesajlar, gruplanmış araç adımları, onay kartı, plan kartı.
import { Markdown } from './markdown'
import { useState } from 'react'
import {
  AlertTriangle, BookOpen, Check, CheckCircle2, ChevronRight, Circle, FileText, Loader2, ShieldAlert, ShieldCheck,
  Sparkles, Terminal, X,
} from 'lucide-react'
import type { ApprovalRequest, PlanItem } from '@setustu/shared'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import { describeTool, type FeedItem } from './job-view'

export function PlanCard({ plan }: { plan: PlanItem[] }) {
  const [open, setOpen] = useState(true)
  const done = plan.filter((p) => p.status === 'completed').length
  const current = plan.find((p) => p.status === 'in_progress')
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <Card className="gap-0 py-0 shadow-none">
        <CollapsibleTrigger className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <span className="font-heading text-[15px] font-semibold">Plan</span>
          <span className="min-w-0 truncate text-sm text-muted-foreground">{current ? current.content : done === plan.length ? 'Tüm adımlar tamam' : 'Bekliyor'}</span>
          <span className="ml-auto font-mono text-xs tabular-nums text-muted-foreground">{done}/{plan.length}</span>
          <Progress value={(done / plan.length) * 100} className="h-1.5 w-16 shrink-0" aria-hidden />
          <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} aria-hidden />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ol className="grid gap-1.5 border-t px-4 py-3" aria-label={`Plan, ${done} / ${plan.length} tamam`}>
            {plan.map((p, i) => (
              <li key={i} className="flex items-center gap-2.5 text-sm">
                {p.status === 'completed' && <CheckCircle2 className="size-4 shrink-0 text-success" aria-label="tamam" />}
                {p.status === 'in_progress' && <Loader2 className="size-4 shrink-0 text-info motion-safe:animate-spin" aria-label="sürüyor" />}
                {p.status === 'pending' && <Circle className="size-4 shrink-0 text-muted-foreground/60" aria-label="bekliyor" />}
                <span className={cn(p.status === 'completed' && 'text-muted-foreground', p.status === 'in_progress' && 'font-medium')}>{p.content}</span>
              </li>
            ))}
          </ol>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  )
}

export function UserMessage({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-2xl rounded-br-md bg-secondary px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap">{text}</div>
    </div>
  )
}

export function AgentMessage({ text }: { text: string }) {
  return (
    <div className="flex gap-3">
      <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
        <Sparkles className="size-3.5" aria-hidden />
      </div>
      <Markdown text={text} className="min-w-0 flex-1" />
    </div>
  )
}

const TOOL_ICON: Record<string, typeof BookOpen> = { load_skill: BookOpen, read_file: FileText, run_script: Terminal }

export function StepGroup({ items, onOpenFile }: { items: FeedItem[]; onOpenFile(path: string, version: number): void }) {
  return (
    <div className="ml-9 divide-y overflow-hidden rounded-lg border bg-card text-sm">
      {items.map((it) => {
        if (it.k === 'file') {
          return (
            <button key={it.id} onClick={() => onOpenFile(it.path, it.version)}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-left outline-none hover:bg-accent/60 focus-visible:bg-accent">
              <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 truncate"><span className="font-mono">{it.path}</span> yazıldı</span>
              <Badge variant="secondary" className="font-mono text-[11px]">v{it.version}</Badge>
              <span className="ml-auto shrink-0 text-xs font-medium text-primary">Aç</span>
            </button>
          )
        }
        if (it.k !== 'tool') return null
        const { title, tone } = describeTool(it)
        const running = it.output === undefined
        const Icon = tone === 'ok' ? ShieldCheck : tone === 'warn' ? ShieldAlert : tone === 'error' ? AlertTriangle : TOOL_ICON[it.tool] ?? Terminal
        return (
          <Collapsible key={it.id}>
            <CollapsibleTrigger disabled={running} className="group/step flex w-full items-center gap-2.5 px-3 py-2 text-left outline-none hover:bg-accent/60 focus-visible:bg-accent disabled:hover:bg-transparent">
              {running
                ? <Loader2 className="size-4 shrink-0 text-info motion-safe:animate-spin" aria-label="sürüyor" />
                : <Icon className={cn('size-4 shrink-0 text-muted-foreground', tone === 'ok' && 'text-success', tone === 'warn' && 'text-warning', tone === 'error' && 'text-destructive')} aria-hidden />}
              <span className="min-w-0 truncate">{title}</span>
              {!running && <ChevronRight className="ml-auto size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[state=open]/step:rotate-90" aria-hidden />}
            </CollapsibleTrigger>
            {!running && (
              <CollapsibleContent>
                <pre className="max-h-72 overflow-auto border-t bg-muted/40 px-3 py-2 pl-9 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{it.output}</pre>
              </CollapsibleContent>
            )}
          </Collapsible>
        )
      })}
    </div>
  )
}

export function ApprovalCard({ request, onDecide, busy }: { request: ApprovalRequest; onDecide(approved: boolean): void; busy: boolean }) {
  return (
    <Card role="group" aria-labelledby={`ap-${request.id}`} className="ml-9 gap-0 overflow-hidden border-warning/50 py-0 shadow-sm">
      <div className="flex items-center gap-2.5 border-b border-warning/30 bg-warning-soft px-4 py-2.5">
        <ShieldAlert className="size-4 text-warning" aria-hidden />
        <h3 className="text-sm font-medium">Onayınız gerekiyor</h3>
        <span className="ml-auto text-xs text-muted-foreground">Ajan bu adımda bekliyor</span>
      </div>
      <div className="grid gap-3 px-4 py-4">
        <p id={`ap-${request.id}`} className="text-[15px] font-medium">{request.action}</p>
        <div className="grid gap-1 text-sm">
          <span className="text-xs text-muted-foreground">Ajanın gerekçesi</span>
          <p className="whitespace-pre-wrap">{request.reason}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button disabled={busy} onClick={() => onDecide(true)}><Check />Onayla</Button>
          <Button disabled={busy} variant="outline" onClick={() => onDecide(false)}>Reddet</Button>
          <span className="ml-auto text-xs text-muted-foreground">Reddederseniz ajan bu adımı atlar</span>
        </div>
      </div>
    </Card>
  )
}

export function DecisionRow({ action, approved }: { action: string; approved: boolean }) {
  return (
    <div className="ml-9 flex items-center gap-2.5 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">
      {approved ? <Check className="size-4 shrink-0 text-success" aria-hidden /> : <X className="size-4 shrink-0" aria-hidden />}
      <span className="min-w-0 truncate">{action}: {approved ? 'onaylandı' : 'reddedildi'}</span>
    </div>
  )
}

export function Feed({ feed, onOpenFile, onDecide, deciding }: {
  feed: FeedItem[]
  onOpenFile(path: string, version: number): void
  onDecide(id: string, approved: boolean): void
  deciding: boolean
}) {
  const visible = feed.filter((it) => !(it.k === 'tool' && it.hidden))
  const blocks: { key: number; node: React.ReactNode }[] = []
  for (let i = 0; i < visible.length; i++) {
    const it = visible[i]!
    if (it.k === 'tool' || it.k === 'file') {
      const group: FeedItem[] = []
      while (i < visible.length && (visible[i]!.k === 'tool' || visible[i]!.k === 'file')) group.push(visible[i++]!)
      i--
      blocks.push({ key: it.id, node: <StepGroup items={group} onOpenFile={onOpenFile} /> })
      continue
    }
    switch (it.k) {
      case 'user': blocks.push({ key: it.id, node: <UserMessage text={it.text} /> }); break
      case 'say': blocks.push({ key: it.id, node: <AgentMessage text={it.text} /> }); break
      case 'approval':
        blocks.push({
          key: it.id,
          node: it.decided
            ? <DecisionRow action={it.request.action} approved={it.decided === 'approved'} />
            : <ApprovalCard request={it.request} busy={deciding} onDecide={(a) => onDecide(it.request.id, a)} />,
        })
        break
      case 'error':
        blocks.push({ key: it.id, node: (
          <div role="alert" className="ml-9 flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
            <span className="min-w-0 break-words">{it.message}</span>
          </div>
        ) })
        break
      case 'ended':
        blocks.push({ key: it.id, node: (
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            {it.status === 'cancelled' ? 'İş durduruldu' : 'İş başarısız oldu'}
            <span className="h-px flex-1 bg-border" />
          </div>
        ) })
        break
    }
  }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5" aria-live="polite">
      {blocks.map((b) => (
        <div key={b.key} className="min-w-0 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-300">{b.node}</div>
      ))}
    </div>
  )
}
