'use client'
// İş akışı: mesajlar, gruplanmış araç adımları, onay kartı, plan kartı.
import { Markdown } from './markdown'
import { useState } from 'react'
import {
  AlertTriangle, BookOpen, Brain, Check, CheckCircle2, ChevronRight, Circle, Copy, FileText, Loader2, Pencil, ShieldAlert, ShieldCheck,
  Sparkles, Terminal, UserRound, X,
} from 'lucide-react'
import type { ApprovalRequest, PlanItem } from '@setustu/shared'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import { describeTool, type AttachmentRef, type FeedItem } from './job-view'
import { stamp } from './time-stamp'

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

/** Mesajın altındaki işlem satırı: zaman, kopyala, düzenle. Fareyle üstüne gelince ya da odakta belirginleşir. */
function MessageActions({ text, at, onEdit, align }: { text: string; at?: string; onEdit?: () => void; align: 'start' | 'end' }) {
  const [copied, setCopied] = useState(false)
  const t = at ? stamp(at) : null
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* pano izni yoksa sessizce geç */ }
  }
  const btn = 'inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50'
  return (
    <div className={cn(
      'mt-1 flex items-center gap-0.5 text-xs text-muted-foreground transition-opacity',
      'opacity-60 group-hover/msg:opacity-100 group-focus-within/msg:opacity-100 [@media(hover:none)]:opacity-100',
      align === 'end' && 'justify-end',
    )}>
      {t && <time dateTime={at} title={t.full} className="px-1 tabular-nums">{t.short}</time>}
      <button type="button" className={btn} onClick={() => void copy()} aria-label={copied ? 'Kopyalandı' : 'Mesajı kopyala'} title={copied ? 'Kopyalandı' : 'Kopyala'}>
        {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      </button>
      {onEdit && (
        <button type="button" className={btn} onClick={onEdit} aria-label="Mesajı düzenleyip yeniden gönder" title="Düzenle">
          <Pencil className="size-3.5" aria-hidden />
        </button>
      )}
      <span className="sr-only" aria-live="polite">{copied ? 'Kopyalandı' : ''}</span>
    </div>
  )
}

const IMAGE_ATTACHMENT = /\.(png|jpe?g|gif|webp)$/i

export function UserMessage({ text, at, onEdit, attachments, onOpenFile, fileUrl }: {
  text: string; at?: string; onEdit?: (text: string) => void
  attachments?: AttachmentRef[]; onOpenFile?: (path: string, version: number) => void
  /** Verilirse görsel ekler küçük önizlemeyle gösterilir. */
  fileUrl?: (path: string, version: number) => string
}) {
  return (
    <div className="group/msg flex flex-col items-end">
      {attachments && attachments.length > 0 && (
        <ul className="mb-1.5 flex max-w-[85%] flex-wrap justify-end gap-1.5" aria-label="Ekler">
          {attachments.map((a) => (
            <li key={a.path}>
              {fileUrl && IMAGE_ATTACHMENT.test(a.path) ? (
                <button type="button" onClick={() => onOpenFile?.(a.path, a.version)} disabled={!onOpenFile}
                  className="block overflow-hidden rounded-lg border bg-card hover:opacity-90" aria-label={`${a.path.replace(/^ekler\//, '')} görselini aç`}>
                  <img src={fileUrl(a.path, a.version)} alt="" loading="lazy" className="h-24 max-w-48 object-cover" />
                </button>
              ) : (
              <button type="button" onClick={() => onOpenFile?.(a.path, a.version)} disabled={!onOpenFile}
                className="flex max-w-64 items-center gap-1.5 rounded-lg border bg-card px-2 py-1 text-xs hover:bg-accent disabled:hover:bg-card">
                <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="truncate">{a.path.replace(/^ekler\//, '')}</span>
              </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="max-w-[85%] rounded-2xl rounded-br-md bg-secondary px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap">{text}</div>
      <MessageActions text={text} align="end" {...(at ? { at } : {})} {...(onEdit ? { onEdit: () => onEdit(text) } : {})} />
    </div>
  )
}

export function AgentMessage({ text, at, streaming = false }: { text: string; at?: string; streaming?: boolean }) {
  return (
    <div className="group/msg flex gap-3">
      <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
        <Sparkles className="size-3.5" aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <Markdown text={text} />
        {streaming
          ? <span className="ml-0.5 inline-block h-4 w-1.5 translate-y-0.5 rounded-sm bg-primary/60 motion-safe:animate-pulse" aria-hidden />
          : <MessageActions text={text} align="start" {...(at ? { at } : {})} />}
      </div>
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

export function Feed({ feed, onOpenFile, onDecide, deciding, onEdit, fileUrl }: {
  feed: FeedItem[]
  fileUrl?: (path: string, version: number) => string
  onEdit?: (text: string) => void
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
      case 'user': blocks.push({ key: it.id, node: <UserMessage text={it.text} {...(it.at ? { at: it.at } : {})} {...(onEdit ? { onEdit } : {})} {...(it.attachments ? { attachments: it.attachments } : {})} onOpenFile={onOpenFile} {...(fileUrl ? { fileUrl } : {})} /> }); break
      case 'say': blocks.push({ key: it.id, node: <AgentMessage text={it.text} {...(it.at ? { at: it.at } : {})} /> }); break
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
      case 'memory':
        blocks.push({ key: it.id, node: (
          <a href="/ayarlar#hafiza" className="ml-9 flex items-start gap-2 rounded-md text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50">
            <Brain className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0">
              {it.added.length > 0 && <>Hafızaya eklendi: {it.added.join(' · ')}</>}
              {it.added.length > 0 && it.removed.length > 0 && <br />}
              {it.removed.length > 0 && <>Hafızadan silindi: {it.removed.join(' · ')}</>}
            </span>
          </a>
        ) })
        break
      case 'specialist':
        blocks.push({ key: it.id, node: (
          <details className="group ml-9 rounded-lg border px-3 py-2 text-sm">
            <summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
              <UserRound className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1"><span className="font-medium">{it.name}</span> {it.state === 'started' ? 'görevi aldı' : it.state === 'done' ? 'raporunu verdi' : 'işini bitiremedi'}</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground group-open:rotate-90" aria-hidden />
            </summary>
            <Markdown text={it.text} className="mt-2 text-sm" />
          </details>
        ) })
        break
      case 'compacted':
        blocks.push({ key: it.id, node: (
          <div className="flex items-center gap-3 text-xs text-muted-foreground" title={`Tahmini bağlam ${it.before.toLocaleString('tr-TR')} → ${it.after.toLocaleString('tr-TR')} token`}>
            <span className="h-px flex-1 bg-border" />
            {it.mode === 'summarized' ? 'Önceki kısım özetlendi; kaldığı yer korunuyor' : 'Eski araç çıktıları kısaltıldı'}
            <span className="h-px flex-1 bg-border" />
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
