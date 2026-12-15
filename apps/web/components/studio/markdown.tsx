// Model yanıtları için küçük markdown görünümü. HTML üretmez: yalnız React öğeleri, bağlantılar yalnız http(s).
import { Fragment, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

import { parseBlocks, svgSource } from './markdown-parse'
import { SvgBlock } from './svg-block'

/** Satır içi biçim: `kod`, **kalın**, *eğik*, [bağlantı](https://...). */
export function inline(text: string): ReactNode[] {
  const nodes: ReactNode[] = []
  const re = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*|__[^_\n]+__)|(\*[^*\s][^*\n]*\*|_[^_\s][^_\n]*_)|(\[[^\]\n]+\]\([^)\s]+\))/g
  let last = 0
  let k = 0
  for (const m of text.matchAll(re)) {
    if (m.index! > last) nodes.push(text.slice(last, m.index))
    const tok = m[0]
    if (m[1]) nodes.push(<code key={k++} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">{tok.slice(1, -1)}</code>)
    else if (m[2]) nodes.push(<strong key={k++} className="font-semibold">{inline(tok.slice(2, -2))}</strong>)
    else if (m[3]) nodes.push(<em key={k++}>{inline(tok.slice(1, -1))}</em>)
    else {
      const [, label, href] = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/)!
      nodes.push(/^https?:\/\//i.test(href!)
        ? <a key={k++} href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline underline-offset-2">{label}</a>
        : tok)
    }
    last = m.index! + tok.length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

const withBreaks = (text: string) => text.split('\n').map((l, i) => <Fragment key={i}>{i > 0 && <br />}{inline(l)}</Fragment>)

export function Markdown({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-3 text-[15px] leading-relaxed', className)}>
      {parseBlocks(text).map((b, i) => {
        switch (b.t) {
          case 'h':
            return <p key={i} role="heading" aria-level={Math.min(6, b.level + 2)} className={cn('font-heading font-semibold', b.level <= 2 ? 'mt-1 text-lg' : 'text-base')}>{inline(b.text)}</p>
          case 'p':
            return <p key={i}>{withBreaks(b.text)}</p>
          case 'code': {
            const svg = svgSource(b.lang, b.text)
            if (svg) return <SvgBlock key={i} svg={svg} />
            return (
              <pre key={i} className="overflow-x-auto rounded-lg border bg-muted/50 p-3 font-mono text-[13px] leading-5">
                {b.lang && <span className="mb-1 block text-[11px] text-muted-foreground">{b.lang}</span>}
                <code>{b.text}</code>
              </pre>
            )
          }
          case 'ul':
            return <ul key={i} className="ml-5 flex list-disc flex-col gap-1 marker:text-muted-foreground">{b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}</ul>
          case 'ol':
            return <ol key={i} start={b.start} className="ml-5 flex list-decimal flex-col gap-1 marker:text-muted-foreground">{b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}</ol>
          case 'quote':
            return <blockquote key={i} className="border-l-2 pl-3 text-muted-foreground">{withBreaks(b.text)}</blockquote>
          case 'hr':
            return <hr key={i} className="border-border" />
          case 'table':
            return (
              <div key={i} className="overflow-x-auto rounded-lg border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted/50"><tr>{b.head.map((h, j) => <th key={j} scope="col" className="px-3 py-2 font-medium">{inline(h)}</th>)}</tr></thead>
                  <tbody>{b.rows.map((r, j) => <tr key={j} className="border-t">{r.map((c, k) => <td key={k} className="px-3 py-2 align-top">{inline(c)}</td>)}</tr>)}</tbody>
                </table>
              </div>
            )
        }
      })}
    </div>
  )
}
