'use client'
// Yazma alanı: yeni iş, yön verme ve sürdürme için tek kutu.
import { useEffect, useRef, useState } from 'react'
import { ArrowUp, FileText, Loader2, Paperclip, Square, X } from 'lucide-react'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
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
  onSubmit(text: string, opts: { tier: Tier; skill: string | null; attachments: string[] }): Promise<boolean>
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

/** Yüklenen ya da yüklenmekte olan ek. */
interface Attached { key: number; name: string; bytes: number; id?: string; error?: string }
const MAX_ATTACH = 5
const MAX_BYTES = 2 * 1024 * 1024
const ACCEPT = '.txt,.md,.markdown,.csv,.tsv,.json,.jsonl,.xml,.yaml,.yml,.html,.htm,.css,.js,.jsx,.ts,.tsx,.py,.go,.rs,.java,.kt,.php,.rb,.sql,.sh,.log,.ini,.toml,.env.example,.svg,text/*'
let attachKey = 0

export function fmtBytes(n: number): string {
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`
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
  const picker = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<Attached[]>([])
  const [dragging, setDragging] = useState(false)
  const uploading = files.some((f) => !f.id && !f.error)
  const ready = files.filter((f) => f.id)

  function addFiles(list: FileList | File[]) {
    const room = MAX_ATTACH - files.length
    for (const file of [...list].slice(0, Math.max(0, room))) {
      const key = ++attachKey
      const tooBig = file.size > MAX_BYTES
      setFiles((fs) => [...fs, { key, name: file.name, bytes: file.size, ...(tooBig ? { error: '2 MB sınırını aşıyor' } : {}) }])
      if (tooBig) continue
      api.upload(file, file.name)
        .then((u) => setFiles((fs) => fs.map((f) => (f.key === key ? { ...f, id: u.id, name: u.name } : f))))
        .catch((e: Error) => setFiles((fs) => fs.map((f) => (f.key === key ? { ...f, error: e.message } : f))))
    }
  }
  function removeFile(f: Attached) {
    setFiles((fs) => fs.filter((x) => x.key !== f.key))
    if (f.id) void api.dropUpload(f.id).catch(() => {})
  }

  const groups = new Map<string, SkillSummary[]>()
  for (const s of skills) groups.set(s.group, [...(groups.get(s.group) ?? []), s])

  async function submit() {
    // Yalnız ek gönderilirse kısa bir istek metni eklenir.
    const t = text.trim() || (ready.length ? (ready.length > 1 ? 'Ekteki dosyalara bak.' : 'Ekteki dosyaya bak.') : '')
    if (!t || sending || busy || uploading) return
    setSending(true)
    const ok = await onSubmit(t, { tier, skill: skill === 'auto' ? null : skill, attachments: ready.map((f) => f.id!) })
    setSending(false)
    if (ok) { setText(''); setFiles([]) }
    area.current?.focus()
  }

  return (
    <form
      className={cn(
        'rounded-2xl border bg-card shadow-sm focus-within:border-ring/60 focus-within:ring-[3px] focus-within:ring-ring/20',
        dragging && 'border-primary/60 ring-[3px] ring-primary/20',
      )}
      onSubmit={(e) => { e.preventDefault(); void submit() }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false) }}
      onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); addFiles(e.dataTransfer.files) } setDragging(false) }}
    >
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-1.5 px-3 pt-3" aria-label="Ekler">
          {files.map((f) => (
            <li key={f.key} className={cn('flex max-w-64 items-center gap-1.5 rounded-lg border bg-muted/40 py-1 pr-1 pl-2 text-xs', f.error && 'border-destructive/40 bg-destructive/5')}>
              {f.id || f.error ? <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden /> : <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" aria-label="Yükleniyor" />}
              <span className="min-w-0 truncate" title={f.name}>{f.name}</span>
              <span className={cn('shrink-0', f.error ? 'text-destructive' : 'text-muted-foreground')}>{f.error ? 'Eklenemedi' : fmtBytes(f.bytes)}</span>
              <button type="button" onClick={() => removeFile(f)} aria-label={`${f.name} ekini kaldır`}
                className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground">
                <X className="size-3" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {files.some((f) => f.error) && (
        <p role="alert" className="px-3 pt-1.5 text-xs text-destructive">
          {[...new Set(files.filter((f) => f.error).map((f) => `${f.name}: ${f.error}`))].join(' · ')}
        </p>
      )}
      <label htmlFor="composer" className="sr-only">{mode === 'new' ? 'Görev' : 'Mesaj'}</label>
      <Textarea
        id="composer"
        ref={area}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); addFiles(e.clipboardData.files) } }}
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
        <input ref={picker} type="file" multiple accept={ACCEPT} className="hidden" tabIndex={-1} aria-hidden
          onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = '' }} />
        <Button type="button" variant="ghost" size="icon" className="size-8" onClick={() => picker.current?.click()}
          disabled={files.length >= MAX_ATTACH} aria-label="Dosya ekle" title="Dosya ekle (metin dosyaları, en çok 5 tane, her biri 2 MB)">
          <Paperclip />
        </Button>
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
          <Button type="submit" size="icon" className="size-8 rounded-full" disabled={(!text.trim() && !ready.length) || sending || busy || uploading}
            aria-label={mode === 'new' ? (kind === 'chat' ? 'Gönder' : 'İşi başlat') : mode === 'steer' ? 'Yön ver' : 'Gönder'}>
            <ArrowUp />
          </Button>
        </div>
      </div>
    </form>
  )
}
