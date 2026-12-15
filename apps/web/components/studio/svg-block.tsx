'use client'
// Model yanıtındaki SVG kodunu çizim olarak gösterir. Güvenilmeyen içerik: yalnız <img> ile, data: adresinden
// çizilir; bu yolla SVG içindeki betikler çalışmaz ve dış kaynak yüklenmez.
import { useState } from 'react'
import { Code2, Copy, Download, Image as ImageIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function SvgBlock({ svg }: { svg: string }) {
  const [code, setCode] = useState(false)
  const [copied, setCopied] = useState(false)
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  return (
    <figure className="overflow-hidden rounded-lg border">
      <div className="flex h-9 items-center gap-1 border-b bg-muted/40 px-2">
        <span className="px-1 text-xs font-medium text-muted-foreground">SVG çizimi</span>
        <Button variant="ghost" size="sm" className="ml-auto h-7 gap-1.5 px-2 text-xs" onClick={() => setCode((v) => !v)} aria-pressed={code}>
          {code ? <ImageIcon aria-hidden /> : <Code2 aria-hidden />}{code ? 'Çizimi göster' : 'Kodu göster'}
        </Button>
        <Button
          variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs"
          onClick={() => { void navigator.clipboard.writeText(svg).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }) }}
        >
          <Copy aria-hidden />{copied ? 'Kopyalandı' : 'Kopyala'}
        </Button>
        <Button asChild variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs">
          <a href={src} download="cizim.svg"><Download aria-hidden />İndir</a>
        </Button>
      </div>
      {code ? (
        <pre className="max-h-96 overflow-auto bg-muted/30 p-3 font-mono text-[13px] leading-5"><code>{svg}</code></pre>
      ) : (
        <img src={src} alt="Modelin çizdiği SVG görseli" className="max-h-[480px] w-full bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:16px_16px] object-contain p-2" />
      )}
    </figure>
  )
}
