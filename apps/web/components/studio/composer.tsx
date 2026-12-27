'use client'
// Yazma alanı: yeni iş, yön verme ve sürdürme için tek kutu.
import { useEffect, useRef, useState } from 'react'
import { ArrowUp, FileText, Loader2, Paperclip, Square, X } from 'lucide-react'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { JobMode, ModelList, Permission, SkillSummary, Tier } from '@setustu/shared'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { PermissionSelect } from './permission-select'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { chiefOf, deptName } from './departments'

export const TIERS: { value: Tier; label: string; hint: string }[] = [
  { value: 'e', label: 'Ekonomik', hint: 'Hızlı ve ucuz' },
  { value: 'd', label: 'Dengeli', hint: 'Çoğu iş için' },
  { value: 'g', label: 'Güçlü', hint: 'Zor işler, daha pahalı' },
]

/** Bilinen ağ geçidi adlarının okunur karşılığı; bilinmeyen ad olduğu gibi gösterilir. */
const MODEL_LABELS: Record<string, string> = {
  'claude-haiku': 'Claude Haiku', 'claude-sonnet': 'Claude Sonnet', 'claude-opus': 'Claude Opus', chatgpt: 'ChatGPT',
}
/** Kullanıcının bilgisayarındaki Ollama modeli (masaüstü köprüsüyle çalışır). */
export const LOCAL_MODEL = 'yerel/'
export const OPENROUTER_MODEL = 'openrouter/'
export const modelLabel = (m: string) => (m.startsWith(LOCAL_MODEL) ? m.slice(LOCAL_MODEL.length) : m.startsWith(OPENROUTER_MODEL) ? m.slice(OPENROUTER_MODEL.length) : MODEL_LABELS[m] ?? m)

// Model listesi bir dakika saklanır: yerel modeller masaüstü uygulaması açılıp kapandıkça ve model indikçe değişir.
let modelsOnce: { at: number; p: Promise<ModelList> } | null = null
function loadModels(): Promise<ModelList> {
  if (!modelsOnce || Date.now() - modelsOnce.at > 60_000) {
    const p = api.models().catch((e) => { modelsOnce = null; throw e })
    modelsOnce = { at: Date.now(), p }
  }
  return modelsOnce.p
}
/** Yerel model indirilince ya da silinince seçici yeniden istesin. */
export function forgetModels() { modelsOnce = null }

/** Seçici değeri: katman ('e' | 'd' | 'g') ya da 'm:<model>'. */
type Choice = string
const toChoice = (tier: Tier, model: string | null): Choice => (model ? `m:${model}` : tier)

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
  onSubmit(text: string, opts: { tier: Tier; model: string | null; skill: string | null; attachments: string[] }): Promise<boolean>
  /** Açık işin katmanı ve modeli; iş değişince seçici buna döner. */
  current?: { id: string; tier: Tier; model: string | null }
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
interface Attached { key: number; name: string; bytes: number; id?: string; error?: string; /** Görselin yerel önizleme adresi. */ preview?: string }
const MAX_ATTACH = 5
/** Sunucudaki sınırlarla aynı (UPLOAD_LIMITS); burada erken uyarı için. */
function limitFor(f: File): { bytes: number; label: string } {
  if (f.type.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(f.name)) return { bytes: 3_750_000, label: '3,75 MB' }
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) return { bytes: 15 * 1024 * 1024, label: '15 MB' }
  return { bytes: 2 * 1024 * 1024, label: '2 MB' }
}
const isImage = (f: File) => /^image\/(png|jpeg|gif|webp)$/.test(f.type)
const ACCEPT = '.pdf,application/pdf,image/png,image/jpeg,image/gif,image/webp,.txt,.md,.markdown,.csv,.tsv,.json,.jsonl,.xml,.yaml,.yml,.html,.htm,.css,.js,.jsx,.ts,.tsx,.py,.go,.rs,.java,.kt,.php,.rb,.sql,.sh,.log,.ini,.toml,.env.example,.svg,text/*'
let attachKey = 0

export function fmtBytes(n: number): string {
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function Composer({ mode, kind, initialSkill, skills, busy, canStop, onSubmit, onStop, permission, onPermission, draft, current }: Props) {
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
  const [choice, setChoice] = useState<Choice>('d')
  const [lastTier, setLastTier] = useState<Tier>('d')
  // İş değişince seçici o işin katman/modeline döner; yeni işte son seçim kalır.
  const currentKey = current ? `${current.id}|${current.tier}|${current.model ?? ''}` : ''
  useEffect(() => {
    if (!current) return
    setChoice(toChoice(current.tier, current.model))
    setLastTier(current.tier)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentKey])
  const [models, setModels] = useState<ModelList | null>(null)
  useEffect(() => { loadModels().then(setModels).catch(() => {}) }, [])
  const chosenModel = choice.startsWith('m:') ? choice.slice(2) : null
  const tier: Tier = chosenModel ? lastTier : (choice as Tier)
  // Katmana eşli modeller de listelenir: işi Ayarlar'daki katman değişikliğinden bağımsız sabitler. Takma adlar (tier-e) gösterilmez.
  const extraModels = (models?.models ?? []).filter((m) => !/^tier-[edg]$/.test(m) && !m.startsWith(LOCAL_MODEL) && !m.startsWith(OPENROUTER_MODEL))
  const localModels = (models?.models ?? []).filter((m) => m.startsWith(LOCAL_MODEL))
  const routerModels = (models?.models ?? []).filter((m) => m.startsWith(OPENROUTER_MODEL))
  if (chosenModel && !extraModels.includes(chosenModel) && !localModels.includes(chosenModel) && !routerModels.includes(chosenModel)) {
    (chosenModel.startsWith(LOCAL_MODEL) ? localModels : chosenModel.startsWith(OPENROUTER_MODEL) ? routerModels : extraModels).unshift(chosenModel)
  }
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
      const limit = limitFor(file)
      const tooBig = file.size > limit.bytes
      const preview = isImage(file) ? URL.createObjectURL(file) : undefined
      setFiles((fs) => [...fs, { key, name: file.name, bytes: file.size, ...(preview ? { preview } : {}), ...(tooBig ? { error: `${limit.label} sınırını aşıyor` } : {}) }])
      if (tooBig) continue
      api.upload(file, file.name)
        .then((u) => setFiles((fs) => fs.map((f) => (f.key === key ? { ...f, id: u.id, name: u.name } : f))))
        .catch((e: Error) => setFiles((fs) => fs.map((f) => (f.key === key ? { ...f, error: e.message } : f))))
    }
  }
  function removeFile(f: Attached) {
    setFiles((fs) => fs.filter((x) => x.key !== f.key))
    if (f.preview) URL.revokeObjectURL(f.preview)
    if (f.id) void api.dropUpload(f.id).catch(() => {})
  }

  const groups = new Map<string, SkillSummary[]>()
  for (const s of skills) groups.set(s.group, [...(groups.get(s.group) ?? []), s])

  async function submit() {
    // Yalnız ek gönderilirse kısa bir istek metni eklenir.
    const t = text.trim() || (ready.length ? (ready.length > 1 ? 'Ekteki dosyalara bak.' : 'Ekteki dosyaya bak.') : '')
    if (!t || sending || busy || uploading) return
    setSending(true)
    const ok = await onSubmit(t, { tier, model: chosenModel, skill: skill === 'auto' ? null : skill, attachments: ready.map((f) => f.id!) })
    setSending(false)
    if (ok) { setText(''); for (const f of files) if (f.preview) URL.revokeObjectURL(f.preview); setFiles([]) }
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
        <ul className="flex flex-wrap items-end gap-2 px-3 pt-3" aria-label="Ekler">
          {files.map((f) => f.preview ? (
            // Görsel: büyük kare önizleme; ad ve boyut üstüne binmez, ipucunda durur.
            <li key={f.key} className="group relative" title={`${f.name} · ${f.error ?? fmtBytes(f.bytes)}`}>
              <img src={f.preview} alt={f.name}
                className={cn('size-28 rounded-xl border object-cover', f.error && 'border-destructive opacity-60')} />
              {!f.id && !f.error && (
                <span className="absolute inset-0 flex items-center justify-center rounded-xl bg-background/60">
                  <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Yükleniyor" />
                </span>
              )}
              {f.error && <span className="absolute inset-x-1 bottom-1 rounded bg-destructive px-1 text-center text-[11px] text-white">Eklenemedi</span>}
              <button type="button" onClick={() => removeFile(f)} aria-label={`${f.name} ekini kaldır`}
                className="absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm hover:text-foreground">
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ) : (
            <li key={f.key} className={cn('flex max-w-64 items-center gap-1.5 rounded-lg border bg-muted/40 py-1 pr-1 pl-2 text-xs', f.error && 'border-destructive/40 bg-destructive/5')}>
              {!f.id && !f.error ? <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" aria-label="Yükleniyor" />
                : <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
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
          disabled={files.length >= MAX_ATTACH} aria-label="Dosya ekle" title="Dosya ekle: metin, PDF ya da görsel (en çok 5 tane)">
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
                  <SelectLabel>{[deptName(g), chiefOf(g)?.name].filter(Boolean).join(' · ')}</SelectLabel>
                  {list.map((s) => <SelectItem key={s.name} value={s.name}>{s.name}</SelectItem>)}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        )}
        {mode !== 'steer' && (
          <Select value={choice} onValueChange={(v) => { setChoice(v); if (!v.startsWith('m:')) setLastTier(v as Tier) }}>
            <SelectTrigger size="sm" className="h-8 max-w-44 border-0 shadow-none hover:bg-accent" aria-label="Model">
              <SelectValue>{chosenModel ? modelLabel(chosenModel) : TIERS.find((t) => t.value === choice)?.label}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectLabel>Katman</SelectLabel>
                {TIERS.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    <span className="flex flex-col">
                      <span>{t.label}</span>
                      <span className="text-xs text-muted-foreground">{models?.tiers[t.value] ? modelLabel(models.tiers[t.value]) : t.hint}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectGroup>
              {extraModels.length > 0 && (
                <>
                  <SelectSeparator />
                  <SelectGroup>
                    <SelectLabel>Bu iş için model</SelectLabel>
                    {extraModels.map((m) => <SelectItem key={m} value={`m:${m}`}>{modelLabel(m)}</SelectItem>)}
                  </SelectGroup>
                </>
              )}
              {routerModels.length > 0 && (
                <>
                  <SelectSeparator />
                  <SelectGroup>
                    <SelectLabel>OpenRouter</SelectLabel>
                    {routerModels.map((m) => <SelectItem key={m} value={`m:${m}`}>{modelLabel(m)}</SelectItem>)}
                  </SelectGroup>
                </>
              )}
              {localModels.length > 0 && (
                <>
                  <SelectSeparator />
                  <SelectGroup>
                    <SelectLabel>Bu bilgisayarda (yerel)</SelectLabel>
                    {localModels.map((m) => <SelectItem key={m} value={`m:${m}`}>{modelLabel(m)}</SelectItem>)}
                  </SelectGroup>
                </>
              )}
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
