'use client'
// Ajanın tarayıcısı: ajanın açtığı sayfaları okuma görünümünde gösterir. Kullanıcı yalnız izler.
import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, ExternalLink, Globe, Lock, LockOpen } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import type { BrowseVisit } from './job-view'

export function BrowserPanel({ visits }: { visits: BrowseVisit[] }) {
  const [index, setIndex] = useState(visits.length - 1)
  const [follow, setFollow] = useState(true)
  // Yeni sayfa gelince, kullanıcı geçmişte gezinmiyorsa en sona geç.
  useEffect(() => { if (follow) setIndex(visits.length - 1) }, [visits.length, follow])

  if (!visits.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
        <Globe className="size-8 text-muted-foreground/60" aria-hidden />
        <p className="text-sm font-medium">Henüz sayfa açılmadı</p>
        <p className="max-w-64 text-xs text-muted-foreground">Ajan web'den bilgi aldığında açtığı sayfalar burada okunabilir hâlde görünür.</p>
      </div>
    )
  }

  const v = visits[Math.min(Math.max(index, 0), visits.length - 1)]!
  const go = (i: number) => { setIndex(i); setFollow(i === visits.length - 1) }
  let host = v.finalUrl
  let secure = false
  try { const u = new URL(v.finalUrl); host = u.host; secure = u.protocol === 'https:' } catch { /* ham adres */ }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b px-2 py-1.5">
        <Button variant="ghost" size="icon" className="size-7" disabled={index <= 0} onClick={() => go(index - 1)} aria-label="Önceki sayfa"><ArrowLeft /></Button>
        <Button variant="ghost" size="icon" className="size-7" disabled={index >= visits.length - 1} onClick={() => go(index + 1)} aria-label="Sonraki sayfa"><ArrowRight /></Button>
        <div className="flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md bg-muted px-2 text-xs" title={v.finalUrl}>
          {secure ? <Lock className="size-3 shrink-0 text-muted-foreground" aria-label="Güvenli bağlantı" /> : <LockOpen className="size-3 shrink-0 text-warning" aria-label="Şifresiz bağlantı" />}
          <span className="truncate font-mono"><span className="text-foreground">{host}</span><span className="text-muted-foreground">{v.finalUrl.slice(v.finalUrl.indexOf(host) + host.length)}</span></span>
        </div>
        <Button variant="ghost" size="icon" className="size-7" asChild>
          <a href={v.finalUrl} target="_blank" rel="noopener noreferrer nofollow" aria-label="Sayfayı yeni sekmede aç"><ExternalLink /></a>
        </Button>
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b px-3 py-1.5 text-[11px] text-muted-foreground">
        <span className="tabular-nums">{index + 1} / {visits.length}</span>
        <Badge variant="outline" className={cn('h-4 px-1 font-mono text-[10px]', v.status >= 400 && 'border-destructive/50 text-destructive')}>{v.status}</Badge>
        {v.finalUrl !== v.url && <span className="truncate">yönlendirildi: {v.url}</span>}
        <span className="ml-auto">Okuma görünümü</span>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <article className="px-5 py-4">
          <h3 className="mb-3 text-lg leading-snug font-semibold">{v.title || host}</h3>
          <ReaderText text={v.text} />
          {v.links.length > 0 && (
            <details className="mt-6 border-t pt-3">
              <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Sayfadaki bağlantılar ({v.links.length})</summary>
              <ul className="mt-2 flex flex-col gap-1 text-xs">
                {v.links.map((l, i) => (
                  <li key={i} className="truncate">
                    <a href={l.href} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline-offset-2 hover:underline">{l.text}</a>
                    <span className="ml-1 text-muted-foreground">{l.href}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </article>
      </ScrollArea>

      {visits.length > 1 && (
        <div className="flex shrink-0 gap-1 overflow-x-auto border-t p-1.5" role="tablist" aria-label="Açılan sayfalar">
          {visits.map((p, i) => {
            let h = p.finalUrl
            try { h = new URL(p.finalUrl).host } catch { /* ham */ }
            return (
              <button
                key={p.id} type="button" role="tab" aria-selected={i === index} onClick={() => go(i)} title={p.finalUrl}
                className={cn('max-w-40 shrink-0 truncate rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent', i === index && 'bg-accent font-medium text-foreground')}
              >
                {p.title || h}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Sayfa metnini başlık ve madde imleriyle gösterir; HTML olarak işlemez. */
function ReaderText({ text }: { text: string }) {
  const lines = text.split('\n').slice(0, 600)
  return (
    <div className="flex flex-col gap-2 text-sm leading-relaxed">
      {lines.map((l, i) => {
        const h = l.match(/^(#{1,6}) (.*)$/)
        if (h) return <p key={i} className={cn('font-heading font-semibold', h[1]!.length <= 2 ? 'mt-2 text-base' : 'text-sm')}>{h[2]}</p>
        if (l.startsWith('• ')) return <p key={i} className="pl-4 -indent-3">{l}</p>
        return <p key={i} className="text-foreground/90">{l}</p>
      })}
      {text.split('\n').length > 600 && <p className="text-xs text-muted-foreground">(Metnin devamı kısaltıldı.)</p>}
    </div>
  )
}
