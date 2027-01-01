'use client'
// Skill kataloğu: ara, departmana göre süz, ayrıntısını oku, skill'le iş ya da sohbet başlat.
import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { Briefcase, MessageCircle, Search, X } from 'lucide-react'
import type { SkillDetail, SkillSummary } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ChiefAvatar, ChiefCard } from './chief'
import { chiefOf, deptName, HEAD_CHIEF } from './departments'
import { Markdown } from './markdown'
import { PageError, PageShell } from './page-shell'
import { useCanWork } from './use-can-work'

/** Türkçe büyük/küçük harf ve aksan farkını yok sayan arama anahtarı. */
const fold = (s: string) => s.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i')

export function CatalogApp() {
  const [skills, setSkills] = useState<SkillSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState<string>('all')
  const [open, setOpen] = useState<SkillSummary | null>(null)
  const search = useRef<HTMLInputElement>(null)

  useEffect(() => {
    api.skills().then(setSkills).catch((e) => { setSkills([]); setError(String(e)) })
  }, [])

  // "/" arama kutusuna odaklanır (yazı alanındayken değil).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(t.tagName) && !t.isContentEditable) { e.preventDefault(); search.current?.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const groups = useMemo(() => [...new Set((skills ?? []).map((s) => s.group))].sort((a, b) => deptName(a).localeCompare(deptName(b), 'tr')), [skills])
  const filtered = useMemo(() => {
    const q = fold(query.trim())
    return (skills ?? []).filter((s) => (group === 'all' || s.group === group) && (!q || fold(`${s.name} ${s.description}`).includes(q)))
  }, [skills, query, group])
  const sections = useMemo(() => {
    const m = new Map<string, SkillSummary[]>()
    for (const s of filtered) m.set(s.group, [...(m.get(s.group) ?? []), s])
    return groups.filter((g) => m.has(g)).map((g) => ({ group: g, items: m.get(g)!.sort((a, b) => a.name.localeCompare(b.name)) }))
  }, [filtered, groups])

  const chief = group === 'all' ? HEAD_CHIEF : chiefOf(group)

  return (
    <PageShell current="catalog" title="Skill kataloğu">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 md:px-8">
        <div className="grid gap-1">
          <h2 className="text-2xl font-semibold">Skill kataloğu</h2>
          <p className="text-muted-foreground">
            {skills ? `${skills.length} skill, ${groups.length} departman.` : 'Yükleniyor…'} Bir skill'i açıp talimatını okuyabilir, onunla iş ya da sohbet başlatabilirsiniz.
          </p>
        </div>

        <div className="flex flex-col gap-3">
          <div className="relative max-w-xl">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <label htmlFor="skill-search" className="sr-only">Skill ara</label>
            <Input id="skill-search" ref={search} value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder="Ad ya da açıklamada ara" className="h-10 pr-16 pl-9" autoComplete="off" />
            {query
              ? <button type="button" onClick={() => { setQuery(''); search.current?.focus() }} aria-label="Aramayı temizle"
                  className="absolute top-1/2 right-2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"><X className="size-4" /></button>
              : <Kbd className="absolute top-1/2 right-3 -translate-y-1/2">/</Kbd>}
          </div>
          <div role="radiogroup" aria-label="Departman" className="flex flex-wrap gap-1.5">
            {[{ id: 'all', label: 'Tümü', n: skills?.length ?? 0 }, ...groups.map((g) => ({ id: g, label: deptName(g), n: skills!.filter((s) => s.group === g).length }))].map((c) => {
              const on = group === c.id
              return (
                <button key={c.id} type="button" role="radio" aria-checked={on} onClick={() => setGroup(c.id)}
                  className={cn('flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50',
                    on ? 'border-foreground bg-foreground text-background' : 'bg-background text-muted-foreground hover:text-foreground')}>
                  {c.label}<span className={cn('font-mono text-[11px] tabular-nums', on ? 'opacity-70' : 'opacity-60')}>{c.n}</span>
                </button>
              )
            })}
          </div>
        </div>

        {error && <PageError>Skill listesi alınamadı: {error}</PageError>}

        {chief && !query && groups.length > 0 && (
          <ChiefCard chief={chief} role={group === 'all' ? 'Genel lider' : `${deptName(group)} lideri`} />
        )}

        {skills === null ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
            {Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}
          </div>
        ) : sections.length === 0 && !error ? (
          <div className="rounded-xl border border-dashed px-6 py-10 text-center">
            <p className="font-medium">Eşleşen skill yok</p>
            <p className="mt-1 text-sm text-muted-foreground">Başka bir kelime deneyin ya da departman süzgecini kaldırın.</p>
            <Button variant="outline" size="sm" className="mt-4" onClick={() => { setQuery(''); setGroup('all') }}>Süzgeçleri temizle</Button>
          </div>
        ) : (
          <div className="flex flex-col gap-8" aria-live="polite">
            {sections.map((sec) => {
              const lead = chiefOf(sec.group)
              return (
              <section key={sec.group} aria-labelledby={`dept-${sec.group}`} className="flex flex-col gap-3">
                <h3 id={`dept-${sec.group}`} className="flex items-center gap-2 text-sm font-medium">
                  {lead && <ChiefAvatar chief={lead} />}
                  {deptName(sec.group)}{lead && <span className="font-normal text-muted-foreground">{lead.name}</span>}<span className="font-mono text-xs text-muted-foreground tabular-nums">{sec.items.length}</span>
                </h3>
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {sec.items.map((s) => (
                    <li key={s.name}>
                      <button type="button" onClick={() => setOpen(s)}
                        className="flex h-full w-full flex-col gap-1.5 rounded-xl border bg-card p-4 text-left outline-none transition-colors hover:border-foreground/30 hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50">
                        <span className="font-mono text-sm font-medium">{s.name}</span>
                        <span className="line-clamp-3 text-sm text-muted-foreground">{s.description}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
              )
            })}
          </div>
        )}
      </div>
      <SkillSheet skill={open} onClose={() => setOpen(null)} />
    </PageShell>
  )
}

function SkillSheet({ skill, onClose }: { skill: SkillSummary | null; onClose(): void }) {
  const [detail, setDetail] = useState<SkillDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    setDetail(null); setError(null)
    if (!skill) return
    let live = true
    api.skill(skill.name).then((d) => live && setDetail(d)).catch((e) => live && setError(String(e)))
    return () => { live = false }
  }, [skill])

  const canWork = useCanWork()
  const q = (mode: 'work' | 'chat') => `/?skill=${encodeURIComponent(skill?.name ?? '')}&mode=${mode}`
  return (
    <Sheet open={!!skill} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-2xl">
        {skill && (
          <>
            <SheetHeader className="gap-2 border-b pr-12">
              <span className="text-xs text-muted-foreground">{[deptName(skill.group), chiefOf(skill.group)?.name].filter(Boolean).join(' · ')}</span>
              <SheetTitle className="font-mono text-lg">{skill.name}</SheetTitle>
              <SheetDescription>{skill.description}</SheetDescription>
              <div className="flex flex-wrap gap-2 pt-2">
                {canWork && <Button asChild size="sm"><Link href={q('work')}><Briefcase />İş modunda başlat</Link></Button>}
                <Button asChild size="sm" variant="outline"><Link href={q('chat')}><MessageCircle />Sohbette kullan</Link></Button>
              </div>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5">
              {error && <PageError>Skill içeriği alınamadı: {error}</PageError>}
              {!detail && !error && (
                <div className="flex flex-col gap-3" aria-hidden>
                  {['40%', '90%', '75%', '85%', '60%'].map((w) => <Skeleton key={w} className="h-4" style={{ width: w }} />)}
                </div>
              )}
              {detail && <Markdown text={detail.body} />}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
