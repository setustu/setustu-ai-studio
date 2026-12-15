'use client'
// Yazma alanı: yeni iş, yön verme ve sürdürme için tek kutu.
import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Square } from 'lucide-react'
import type { JobMode, Permission, SkillSummary, Tier } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { PermissionSelect } from './permission-select'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { deptName } from './distribution'

export const TIERS: { value: Tier; label: string; hint: string }[] = [
  { value: 'e', label: 'Ekonomik', hint: 'Hızlı ve ucuz' },
  { value: 'd', label: 'Dengeli', hint: 'Çoğu iş için' },
  { value: 'g', label: 'Güçlü', hint: 'Zor işler, daha pahalı' },
]

interface Props {
  /** Dışarıdan kutuya konacak metin (mesaj düzenleme); n her istekte değişir. */
  draft?: { text: string; n: number }
  mode: 'new' | 'steer' | 'continue'
  skills: SkillSummary[]
  busy: boolean
  canStop: boolean
  /** Yeni işte seçilen, açık işte işin kendi modu. */
  kind: JobMode
  /** Katalogdan gelinirse önceden seçili skill. */
  initialSkill?: string | null
  onSubmit(text: string, opts: { tier: Tier; skill: string | null }): Promise<boolean>
  onStop(): void
  /** İş modunda yetki düzeyi; açık işte değiştirmek hemen uygulanır. */
  permission?: Permission
  onPermission?(p: Permission): void
}


const PLACEHOLDER: Record<JobMode, Record<Props['mode'], string>> = {
  work: {
    new: 'Ne yaptırmak istersiniz? Örnek: "Ürün listemdeki başlıkları pazaryeri kurallarına göre denetle"',
    steer: 'Çalışırken yön verin: "başlıkta marka adı geçmesin"',
    continue: 'İşi sürdürün: bir düzeltme ya da sonraki adımı yazın',
  },
  chat: {
    new: 'Bir şey sorun ya da fikir danışın',
    steer: 'Yanıt yazılırken ekleyin',
    continue: 'Yanıtlayın',
  },
}

export function Composer({ mode, kind, initialSkill, skills, busy, canStop, onSubmit, onStop, permission, onPermission, draft }: Props) {
  const [text, setText] = useState('')
  // "Düzenle": mesaj metni kutuya gelir, imleç sona konur.
  useEffect(() => {
    if (!draft) return
    setText(draft.text)
    requestAnimationFrame(() => {
      const el = area.current
      if (!el) return
      el.focus()
      el.setSelectionRange(draft.text.length, draft.text.length)
    })
  }, [draft])
  const [tier, setTier] = useState<Tier>('d')
  const [skill, setSkill] = useState<string>('auto')
  useEffect(() => { if (initialSkill) setSkill(initialSkill) }, [initialSkill])
  const [sending, setSending] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)

  const groups = new Map<string, SkillSummary[]>()
  for (const s of skills) groups.set(s.group, [...(groups.get(s.group) ?? []), s])

  async function submit() {
    const t = text.trim()
    if (!t || sending || busy) return
    setSending(true)
    const ok = await onSubmit(t, { tier, skill: skill === 'auto' ? null : skill })
    setSending(false)
    if (ok) setText('')
    area.current?.focus()
  }

  return (
    <form
      className="rounded-2xl border bg-card shadow-sm focus-within:border-ring/60 focus-within:ring-[3px] focus-within:ring-ring/20"
      onSubmit={(e) => { e.preventDefault(); void submit() }}
    >
      <label htmlFor="composer" className="sr-only">{mode === 'new' ? 'Görev' : 'Mesaj'}</label>
      <Textarea
        id="composer"
        ref={area}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit() }
          if (e.key === 'Escape' && canStop) { e.preventDefault(); onStop() }
        }}
        placeholder={PLACEHOLDER[kind][mode]}
        rows={mode === 'new' ? 3 : 2}
        maxLength={20_000}
        className="max-h-60 min-h-0 resize-none border-0 bg-transparent px-4 pt-3 text-[15px] shadow-none focus-visible:ring-0 dark:bg-transparent"
      />
      <div className="flex flex-wrap items-center gap-1.5 px-2.5 pb-2.5">
        {mode === 'new' && (
          <Select value={skill} onValueChange={setSkill}>
            <SelectTrigger size="sm" className="h-8 max-w-56 border-0 shadow-none hover:bg-accent" aria-label="Skill">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-80">
              <SelectItem value="auto">{kind === 'chat' ? 'Skill yok' : "Skill'i ajan seçsin"}</SelectItem>
              <SelectSeparator />
              {skills.length === 0 && (
                <p className="px-2 py-1.5 text-xs text-muted-foreground">Skill listesi sunucudan gelir; sunucuya bağlanınca burada departmanlara göre görünür.</p>
              )}
              {[...groups].map(([g, list]) => (
                <SelectGroup key={g}>
                  <SelectLabel>{deptName(g)}</SelectLabel>
                  {list.map((s) => <SelectItem key={s.name} value={s.name}>{s.name}</SelectItem>)}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        )}
        {mode !== 'steer' && (
          <Select value={tier} onValueChange={(v) => setTier(v as Tier)}>
            <SelectTrigger size="sm" className="h-8 border-0 shadow-none hover:bg-accent" aria-label="Model katmanı">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TIERS.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {kind === 'work' && permission && onPermission && <PermissionSelect value={permission} onChange={onPermission} />}
        <div className="ml-auto flex items-center gap-1.5">
          {canStop && (
            <Button type="button" variant="outline" size="sm" onClick={onStop} className="h-8">
              <Square className="fill-current" />Durdur<Kbd className="ml-0.5">Esc</Kbd>
            </Button>
          )}
          <Button type="submit" size="icon" className="size-8 rounded-full" disabled={!text.trim() || sending || busy}
            aria-label={mode === 'new' ? (kind === 'chat' ? 'Gönder' : 'İşi başlat') : mode === 'steer' ? 'Yön ver' : 'Gönder'}>
            <ArrowUp />
          </Button>
        </div>
      </div>
    </form>
  )
}
