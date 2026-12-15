'use client'
// Çıktı paneli: işin dosyaları, sürüm seçimi, son betik sonucu ve dosya önizlemesi.
import { useEffect, useState } from 'react'
import { CircleDashed, Download, FileText, ShieldAlert, ShieldCheck } from 'lucide-react'
import type { FileEntry } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'

const TEXT = /\.(md|txt|json|csv|ya?ml|html|ics|srt|vtt|xml)$/i
const IMAGE = /\.(svg|png|jpe?g|webp|gif)$/i

export interface OutputPanelProps {
  files: FileEntry[]
  selected: { path: string; version: number } | null
  onSelect(path: string, version: number): void
  fileUrl(path: string, version?: number): string
  script: { script: string; ok: boolean; summary: string } | null
  inSheet?: boolean
}

export function OutputPanel({ files, selected, onSelect, fileUrl, script, inSheet = false }: OutputPanelProps) {
  const file = files.find((f) => f.path === selected?.path) ?? null
  const version = selected?.version ?? file?.version ?? 1
  const url = file ? fileUrl(file.path, version) : null
  const [content, setContent] = useState<{ url: string; text: string } | { url: string; error: string } | null>(null)

  useEffect(() => {
    if (!url || !file || !TEXT.test(file.path)) return
    let live = true
    fetch(url).then(async (r) => {
      if (!r.ok) throw new Error(`${r.status}`)
      const text = await r.text()
      if (live) setContent({ url, text })
    }).catch((e: unknown) => { if (live) setContent({ url, error: String(e) }) })
    return () => { live = false }
  }, [url, file])

  if (!files.length || !file) {
    return (
      <div className="flex h-full flex-col gap-4 p-6">
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><CircleDashed className="size-4" aria-hidden />Henüz çıktı yok</div>
        <div className="grid gap-3" aria-hidden>
          <Skeleton className="h-10 w-full" /><Skeleton className="h-4 w-2/3" /><Skeleton className="h-4 w-1/2" /><Skeleton className="h-24 w-full" />
        </div>
        <p className="text-sm text-muted-foreground">Ajan bir dosya yazınca burada açılır; her yeni yazım ayrı bir sürüm olarak saklanır.</p>
      </div>
    )
  }

  const shown = content && content.url === url ? content : null
  const pretty = shown && 'text' in shown && file.path.endsWith('.json') ? tryPretty(shown.text) : null

  return (
    <div className="flex h-full flex-col">
      <div className={cn('flex h-12 shrink-0 items-center gap-2 border-b px-4', inSheet && 'pr-12')}>
        <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <Select value={file.path} onValueChange={(p) => onSelect(p, files.find((f) => f.path === p)?.version ?? 1)}>
          <SelectTrigger size="sm" className="h-7 min-w-0 gap-1 border-0 px-1.5 font-mono text-sm font-medium shadow-none hover:bg-accent" aria-label="Dosya">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {files.map((f) => <SelectItem key={f.path} value={f.path} className="font-mono">{f.path}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={String(version)} onValueChange={(v) => onSelect(file.path, Number(v))}>
          <SelectTrigger size="sm" className="h-7 w-auto shrink-0 gap-1 px-2 text-xs" aria-label="Sürüm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Array.from({ length: file.version }, (_, i) => file.version - i).map((v) => (
              <SelectItem key={v} value={String(v)}>Sürüm {v}{v === file.version ? ' · güncel' : ''}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button asChild variant="ghost" size="icon-sm" className="ml-auto" aria-label="İndir">
          <a href={url!} download={file.path.split('/').pop()}><Download /></a>
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="grid gap-5 p-5">
          {script && (
            <div role="status" className={cn('flex items-center gap-3 rounded-lg border px-4 py-3', script.ok ? 'border-success/30 bg-success-soft' : 'border-warning/40 bg-warning-soft')}>
              {script.ok ? <ShieldCheck className="size-5 shrink-0 text-success" aria-hidden /> : <ShieldAlert className="size-5 shrink-0 text-warning" aria-hidden />}
              <div className="grid min-w-0">
                <span className="text-sm font-medium">{script.ok ? 'Son denetim geçti' : 'Son denetimde uyarı var'}</span>
                <span className="truncate text-xs text-muted-foreground">{script.script}{script.summary ? ` · ${script.summary}` : ''}</span>
              </div>
            </div>
          )}

          {IMAGE.test(file.path) ? (
            // Ajan çıktısı güvenilmez içerik: img olarak gösterilir, betik çalışmaz.
            <img src={url!} alt={`${file.path}, sürüm ${version}`} className="max-h-[60vh] w-full rounded-lg border bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:16px_16px] object-contain" />
          ) : !TEXT.test(file.path) ? (
            <p className="text-sm text-muted-foreground">Bu dosya türü önizlenemiyor. İndirerek açabilirsiniz.</p>
          ) : !shown ? (
            <div className="grid gap-2" aria-label="Yükleniyor"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-5/6" /><Skeleton className="h-4 w-2/3" /></div>
          ) : 'error' in shown ? (
            <p role="alert" className="text-sm text-destructive">Dosya okunamadı ({shown.error}).</p>
          ) : pretty ? (
            <Tabs defaultValue="fields">
              <TabsList><TabsTrigger value="fields">Alanlar</TabsTrigger><TabsTrigger value="json">JSON</TabsTrigger></TabsList>
              <TabsContent value="fields" className="mt-3"><Fields value={pretty.value} /></TabsContent>
              <TabsContent value="json" className="mt-3"><Pre text={pretty.text} /></TabsContent>
            </Tabs>
          ) : (
            <Pre text={shown.text} />
          )}
        </div>
      </div>
    </div>
  )
}

function tryPretty(text: string): { value: unknown; text: string } | null {
  try {
    const value: unknown = JSON.parse(text)
    return { value, text: JSON.stringify(value, null, 2) }
  } catch {
    return null
  }
}

function Pre({ text }: { text: string }) {
  return <pre className="overflow-x-auto rounded-lg border bg-muted/40 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">{text}</pre>
}

/** Düz JSON nesnesini alan listesi olarak gösterir; iç içe değerler JSON metni olarak kalır. */
function Fields({ value }: { value: unknown }) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return <Pre text={JSON.stringify(value, null, 2)} />
  return (
    <dl className="divide-y rounded-lg border">
      {Object.entries(value as Record<string, unknown>).map(([k, v]) => (
        <div key={k} className="grid gap-1 px-4 py-3">
          <dt className="flex justify-between text-xs text-muted-foreground">
            <span className="font-mono">{k}</span>
            {typeof v === 'string' && <span className="font-mono tabular-nums">{v.length} kr.</span>}
          </dt>
          <dd className="text-sm break-words whitespace-pre-wrap">
            {v === null || v === '' ? <span className="text-warning">Boş</span> : typeof v === 'object' ? <code className="font-mono text-xs">{JSON.stringify(v)}</code> : String(v)}
          </dd>
        </div>
      ))}
    </dl>
  )
}
