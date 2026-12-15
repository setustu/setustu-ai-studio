'use client'
// İş dağılımı: işin adımlarını insan, ajan ve departman şeritlerine yerleştirir.
// Departman = skill'in grubu (setustu-ai-marketing → Pazarlama). Atama yalnız olaydaki skill adından yapılır;
// tahmin yok: dosya yazımı ajanın şeridinde kalır.
import type { SkillSummary } from '@setustu/shared'
import { ArrowRight, Bot, Check, FileText, MessageSquare, ShieldAlert, Terminal, User, X, BookOpen, ListChecks, AlertTriangle } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import type { FeedItem } from './job-view'

const DEPT: Record<string, string> = {
  engineering: 'Mühendislik', design: 'Tasarım', content: 'İçerik', marketing: 'Pazarlama', business: 'İş ve operasyon',
  research: 'Araştırma', agents: 'Ajan ekibi', game: 'Oyun',
}
export const deptName = (group: string) => DEPT[group.replace(/^setustu-ai-/, '')] ?? group.replace(/^setustu-ai-/, '')

type Lane = { id: string; label: string; kind: 'human' | 'agent' | 'dept'; color: string }
/** İki taraf arasındaki ilişki: kimden kime, ne türden kaç iş. */
export type Link = { from: string; to: string; parts: Map<string, number> }
const DEPT_COLORS = ['bg-dept-1', 'bg-dept-2', 'bg-dept-3', 'bg-dept-4', 'bg-dept-5']
type Tone = 'neutral' | 'ok' | 'warn' | 'error' | 'human'
type Cell = { lane: string; label: string; detail: string; icon: typeof Bot; tone: Tone }

export function buildDistribution(feed: FeedItem[], skills: SkillSummary[]) {
  const groupOf = new Map(skills.map((s) => [s.name, s.group]))
  const lanes = new Map<string, Lane>([
    ['human', { id: 'human', label: 'Siz', kind: 'human', color: 'bg-warning' }],
    ['agent', { id: 'agent', label: 'Setüstü ajanı', kind: 'agent', color: 'bg-primary' }],
  ])
  const links = new Map<string, Link>()
  const link = (from: string, to: string, part: string) => {
    const k = `${from}>${to}`
    const l = links.get(k) ?? { from, to, parts: new Map<string, number>() }
    l.parts.set(part, (l.parts.get(part) ?? 0) + 1)
    links.set(k, l)
  }
  const deptSkills = new Map<string, Set<string>>()
  const dept = (skill: string) => {
    const g = groupOf.get(skill)
    if (!g) return 'agent'
    const id = `dept:${g}`
    if (!lanes.has(id)) lanes.set(id, { id, label: deptName(g), kind: 'dept', color: DEPT_COLORS[(lanes.size - 2) % DEPT_COLORS.length]! })
    if (!deptSkills.has(id)) deptSkills.set(id, new Set())
    deptSkills.get(id)!.add(skill)
    return id
  }
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  let firstUser = true
  const cells: Cell[] = []
  for (const it of feed) {
    switch (it.k) {
      case 'user':
        cells.push({ lane: 'human', label: firstUser ? 'Görev' : 'Yönlendirme', detail: it.text, icon: MessageSquare, tone: 'human' })
        link('human', 'agent', firstUser ? 'görev' : 'yönlendirme')
        firstUser = false
        break
      case 'say':
        cells.push({ lane: 'agent', label: 'Yanıt', detail: it.text, icon: Bot, tone: 'neutral' })
        break
      case 'file':
        cells.push({ lane: 'agent', label: `Dosya v${it.version}`, detail: it.path, icon: FileText, tone: 'neutral' })
        break
      case 'approval':
        cells.push({ lane: 'agent', label: 'Onay istedi', detail: it.request.action, icon: ShieldAlert, tone: 'warn' })
        link('agent', 'human', 'onay isteği')
        if (it.decided) {
          link('human', 'agent', it.decided === 'approved' ? 'onay' : 'ret')
          cells.push({ lane: 'human', label: it.decided === 'approved' ? 'Onayladı' : 'Reddetti', detail: it.request.action, icon: it.decided === 'approved' ? Check : X, tone: it.decided === 'approved' ? 'ok' : 'human' })
        }
        break
      case 'error':
        cells.push({ lane: 'agent', label: 'Hata', detail: it.message, icon: AlertTriangle, tone: 'error' })
        break
      case 'tool': {
        if (it.tool === 'update_plan') { cells.push({ lane: 'agent', label: 'Plan', detail: 'Adım listesini güncelledi', icon: ListChecks, tone: 'neutral' }); break }
        if (it.tool === 'write_file' || it.tool === 'request_approval') break
        if (it.tool === 'load_skill') {
          const name = str(it.input.name)
          const d = dept(name)
          cells.push({ lane: d, label: 'Skill', detail: name, icon: BookOpen, tone: 'neutral' })
          if (d !== 'agent') link('agent', d, 'skill')
          break
        }
        if (it.tool === 'run_script') {
          const code = it.output?.match(/^çıkış kodu: (-?\d+)/)?.[1]
          const d = dept(str(it.input.skill))
          if (d !== 'agent') link('agent', d, 'denetim')
          cells.push({
            lane: d, label: 'Denetim', detail: `${str(it.input.skill)} / ${str(it.input.script)}`, icon: Terminal,
            tone: it.output === undefined ? 'neutral' : code === '0' ? 'ok' : 'warn',
          })
          break
        }
        cells.push({ lane: 'agent', label: it.tool, detail: it.tool, icon: Terminal, tone: 'neutral' })
      }
    }
  }
  return { lanes: [...lanes.values()], cells, deptSkills, links: [...links.values()] }
}

export function Distribution({ feed, skills }: { feed: FeedItem[]; skills: SkillSummary[] }) {
  const { lanes, cells, deptSkills, links } = buildDistribution(feed, skills)
  const laneOf = new Map(lanes.map((l) => [l.id, l]))
  if (!cells.length) return <p className="p-6 text-sm text-muted-foreground">İş başlayınca adımlar burada kişilere ve departmanlara göre dağılır.</p>
  const count = (lane: string) => cells.filter((c) => c.lane === lane).length

  return (
    <div className="grid gap-6 p-5">
      {/* Özet: kim ne kadar adım üstlendi */}
      <section aria-label="Dağılım özeti" className="grid gap-2">
        <h3 className="text-sm font-medium">Kim ne yaptı</h3>
        <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          {lanes.map((l) => (
            <div key={l.id} style={{ width: `${(count(l.id) / cells.length) * 100}%` }} className={cn('h-full', l.color)} />
          ))}
        </div>
        <ul className="grid gap-1.5 text-sm">
          {lanes.map((l) => (
            <li key={l.id} className="flex items-center gap-2">
              <span className={cn('size-2.5 shrink-0 rounded-sm', l.color)} aria-hidden />
              <span className="font-medium">{l.label}</span>
              {l.kind === 'dept' && <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">{[...(deptSkills.get(l.id) ?? [])].join(', ')}</span>}
              <span className="ml-auto shrink-0 font-mono text-xs tabular-nums text-muted-foreground">{count(l.id)} adım</span>
            </li>
          ))}
        </ul>
      </section>

      {/* İlişkiler: kim kime ne devretti */}
      <section aria-label="İlişkiler" className="grid gap-2">
        <h3 className="text-sm font-medium">İlişkiler</h3>
        <ul className="divide-y rounded-lg border text-sm">
          {links.map((l) => {
            const a = laneOf.get(l.from)!, b = laneOf.get(l.to)!
            return (
              <li key={`${l.from}>${l.to}`} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2">
                <span className="flex items-center gap-1.5 font-medium"><span className={cn('size-2.5 rounded-sm', a.color)} aria-hidden />{a.label}</span>
                <ArrowRight className="size-3.5 text-muted-foreground" aria-label="şuna" />
                <span className="flex items-center gap-1.5 font-medium"><span className={cn('size-2.5 rounded-sm', b.color)} aria-hidden />{b.label}</span>
                <span className="ml-auto text-xs text-muted-foreground">{[...l.parts].map(([k, n]) => `${n} ${k}`).join(', ')}</span>
              </li>
            )
          })}
        </ul>
      </section>

      {/* Şeritler: satır = kişi/departman, sütun = zaman sırası */}
      <section aria-label="Adım şeritleri" className="grid gap-2">
        <h3 className="text-sm font-medium">Akış</h3>
        <div className="overflow-x-auto rounded-lg border">
          <div className="grid min-w-max" style={{ gridTemplateColumns: `9.5rem repeat(${cells.length}, 2.25rem)` }}>
            {lanes.map((l, li) => (
              <div key={l.id} className="contents">
                <div className={cn('sticky left-0 z-10 flex items-center gap-2 border-r bg-card px-3 py-2.5 text-xs font-medium', li > 0 && 'border-t')}>
                  {l.kind === 'human' ? <User className="size-3.5 shrink-0" aria-hidden /> : l.kind === 'agent' ? <Bot className="size-3.5 shrink-0" aria-hidden /> : <span className={cn('size-2.5 shrink-0 rounded-sm', l.color)} aria-hidden />}
                  <span className="truncate">{l.label}</span>
                </div>
                {cells.map((c, ci) => (
                  <div key={ci} className={cn('relative flex items-center justify-center', li > 0 && 'border-t')}>
                    <span className="absolute inset-x-0 top-1/2 h-px bg-border" aria-hidden />
                    {c.lane === l.id && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            className={cn('relative z-[1] flex size-7 items-center justify-center rounded-full border-2 bg-card outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', toneRing(c.tone))}
                            aria-label={`${ci + 1}. adım, ${l.label}: ${c.label}, ${c.detail.slice(0, 80)}`}
                          >
                            <c.icon className="size-3.5" aria-hidden />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-64">
                          <span className="font-medium">{ci + 1}. {c.label}</span>
                          <span className="block opacity-80">{c.detail.slice(0, 160)}</span>
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Kararları siz verirsiniz: ajan geri alınamayan her adımda onay ister. Bir adım, olayda skill adı geçiyorsa departmana yazılır; dosyalar ajanın şeridinde kalır.</p>
      </section>
    </div>
  )
}


function toneRing(t: Tone) {
  switch (t) {
    case 'ok': return 'border-success text-success'
    case 'warn': return 'border-warning text-warning'
    case 'error': return 'border-destructive text-destructive'
    case 'human': return 'border-warning/70 text-foreground'
    default: return 'border-border text-muted-foreground'
  }
}
