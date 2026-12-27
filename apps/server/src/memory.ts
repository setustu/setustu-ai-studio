// Kalıcı hafıza haritası: sohbetler arası taşınan olgular. Her olgu bir kategoride, bir önem derecesiyle
// ve ilgili varlıklarla (kişi, marka, proje...) durur; aynı varlığa bağlı olgular birlikte okunur.
// Model yanıtının sonuna <hafiza>…</hafiza> / <unut>…</unut> ekler; sunucu metinden çıkarır. Etiket yalnız işarettir:
// kaydı memory-check.ts, kullanıcının kendi mesajlarından çıkarır.
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { MEMORY_CATEGORIES, MemoryFact, type MemoryCategory } from '@setustu/shared'
import { canSee, type Viewer } from './owner.ts'

export { MEMORY_CATEGORIES, MemoryFact, type MemoryCategory }

export interface NewFact { text: string; category?: MemoryCategory; importance?: number; related?: string[] }

const MAX_FACTS = 300
export const normText = (s: string) => s.toLocaleLowerCase('tr-TR').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export class MemoryStore {
  private items: MemoryFact[] = []
  private writes: Promise<void> = Promise.resolve()
  private readonly file: string | undefined
  private constructor(file: string | undefined) { this.file = file }

  static memory(): MemoryStore { return new MemoryStore(undefined) }

  static async load(file?: string): Promise<MemoryStore> {
    const s = new MemoryStore(file)
    if (!file) return s
    try { s.items = MemoryFact.array().parse(JSON.parse(await readFile(file, 'utf8'))) } catch { /* yok ya da bozuk: boş başla */ }
    return s
  }

  /** Önem sırasına göre (yüksekten), eşitse yeniden eskiye. viewer verilirse yalnız onun hafızası. */
  list(viewer?: Viewer): MemoryFact[] {
    return this.items.filter((f) => !viewer || canSee(f.owner, viewer)).sort((a, b) => b.importance - a.importance || (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt))
  }

  /** Yeni olguları ekler; aynı metin varsa önem/ilişkileri günceller. Eklenen ya da güncellenenleri döner. */
  async add(facts: NewFact[], jobId: string | null, viewer?: Viewer): Promise<MemoryFact[]> {
    const mine = (x: MemoryFact) => !viewer || canSee(x.owner, viewer)
    const changed: MemoryFact[] = []
    const now = new Date().toISOString()
    for (const f of facts) {
      const text = f.text.trim().replace(/\s+/g, ' ').slice(0, 300)
      if (!text) continue
      const importance = Math.min(3, Math.max(1, Math.round(f.importance ?? 2)))
      const related = [...new Set((f.related ?? []).map((r) => r.trim()).filter(Boolean))].slice(0, 10)
      const same = this.items.find((x) => mine(x) && normText(x.text) === normText(text))
      if (same) {
        same.importance = Math.max(same.importance, importance)
        same.related = [...new Set([...same.related, ...related])].slice(0, 10)
        if (f.category) same.category = f.category
        same.updatedAt = now
        changed.push(same)
        continue
      }
      const fact: MemoryFact = { id: randomUUID(), text, category: f.category ?? 'diğer', importance, related, createdAt: now, jobId, owner: viewer?.id ?? null }
      this.items.push(fact)
      changed.push(fact)
    }
    // Sınır kullanıcı başına: birinin hafızası başkasınınkini silmesin.
    const own = this.list(viewer)
    if (own.length > MAX_FACTS) { const drop = new Set(own.slice(MAX_FACTS)); this.items = this.items.filter((f) => !drop.has(f)) }
    if (changed.length) await this.save()
    return changed
  }

  /** Metne uyan olguları siler (birbirini içeren eşleşme). Silinenleri döner. */
  async forget(texts: string[], viewer?: Viewer): Promise<MemoryFact[]> {
    const keys = texts.map(normText).filter((k) => k.length >= 3)
    const gone = this.items.filter((f) => (!viewer || canSee(f.owner, viewer)) && keys.some((k) => normText(f.text).includes(k) || k.includes(normText(f.text))))
    if (!gone.length) return []
    this.items = this.items.filter((f) => !gone.includes(f))
    await this.save()
    return gone
  }

  async remove(id: string, viewer?: Viewer): Promise<boolean> {
    const before = this.items.length
    this.items = this.items.filter((f) => f.id !== id || (viewer && !canSee(f.owner, viewer)))
    if (this.items.length === before) return false
    await this.save()
    return true
  }

  async clear(viewer?: Viewer): Promise<void> {
    this.items = viewer ? this.items.filter((f) => !canSee(f.owner, viewer)) : []
    await this.save()
  }

  private save(): Promise<void> {
    const file = this.file
    if (!file) return Promise.resolve()
    const data = JSON.stringify(this.items, null, 2)
    this.writes = this.writes.catch(() => {}).then(async () => {
      await mkdir(dirname(file), { recursive: true })
      const tmp = `${file}.${process.pid}.tmp`
      await writeFile(tmp, data, 'utf8')
      await rename(tmp, file)
    })
    return this.writes
  }
}

const TAG = /<(hafiza|unut)>([\s\S]*?)<\/\1>/gi
// - [kategori/önem] Olgu metni. {ilgili: A, B}
const LINE = /^\[\s*([\p{L}]+)\s*(?:\/\s*([1-3]))?\s*\]\s*(.+?)\s*(?:\{\s*ilgili\s*:\s*([^}]*)\})?\s*$/u

export function parseFactLine(line: string): NewFact | null {
  const l = line.replace(/^\s*[-*•]\s*/, '').trim()
  if (!l) return null
  const m = LINE.exec(l)
  if (!m) return { text: l }
  const cat = m[1]!.toLocaleLowerCase('tr-TR') as MemoryCategory
  return {
    text: m[3]!.trim(),
    ...(MEMORY_CATEGORIES.includes(cat) ? { category: cat } : {}),
    ...(m[2] ? { importance: Number(m[2]) } : {}),
    ...(m[4] ? { related: m[4].split(',').map((s) => s.trim()).filter(Boolean) } : {}),
  }
}

/** Yanıttaki hafıza etiketlerini ayıklar; etiketsiz metni, eklenecek ve unutulacak olguları döner. */
export function extractMemory(text: string): { clean: string; remember: NewFact[]; forget: string[] } {
  const remember: NewFact[] = []
  const forget: string[] = []
  const clean = text.replace(TAG, (_m, kind: string, body: string) => {
    const lines = body.split('\n').map((l) => l.trim()).filter(Boolean)
    if (kind.toLowerCase() === 'unut') forget.push(...lines.map((l) => parseFactLine(l)?.text ?? l))
    else for (const l of lines) { const f = parseFactLine(l); if (f) remember.push(f) }
    return ''
  }).replace(/\n{3,}/g, '\n\n').trim()
  return { clean, remember, forget }
}

/** Haritanın metin hâli: kategoriye göre gruplu, önemliler başta, ilişkiler görünür. */
export function memoryMap(facts: MemoryFact[], limit = 60): string {
  const top = [...facts].sort((a, b) => b.importance - a.importance).slice(0, limit)
  const groups = new Map<string, MemoryFact[]>()
  for (const f of top) groups.set(f.category, [...(groups.get(f.category) ?? []), f])
  const order = MEMORY_CATEGORIES.filter((c) => groups.has(c))
  return order.map((c) => `### ${c}\n${groups.get(c)!.map((f) => `- ${'★'.repeat(f.importance)} ${f.text}${f.related.length ? ` (ilgili: ${f.related.join(', ')})` : ''}`).join('\n')}`).join('\n')
}

/** Sistem metnine eklenen hafıza bölümü ve kayıt kuralı. */
export function memoryPrompt(facts: MemoryFact[], company = ''): string {
  const known = facts.length
    ? `Kullanıcı hakkında önceki konuşmalardan bildiklerin (★★★ en önemli). Doğru kabul et, gerektiğinde doğal biçimde kullan; her yanıtta tekrarlama:\n${memoryMap(facts)}`
    : 'Kullanıcı hakkında henüz kayıtlı bir bilgi yok.'
  const own = company
    ? `\n\n## Şirket bilgileri\nKullanıcının kendi yazdığı, güncel bilgiler. Doğru kabul et, sormadan kullan; hafızayla çelişirse bunlar geçerlidir:\n${company}`
    : ''
  return `${own}\n\n## Hafıza\n${known}\n\n`
    + 'Kullanıcı kendisi ya da işi hakkında kalıcı bir bilgi verirse (adı, işi, şirketi, markası, projeleri, tercihleri, ilgi alanları, tuttuğu takım, '
    + 'birlikte çalıştığı kişiler, müşteri ya da çalışan sayısı gibi) yanıtının en sonuna her olgu bir satır olacak şekilde ekle:\n'
    + '<hafiza>\n- [kimlik/3] Kullanıcının adı <ad>. {ilgili: <ad>}\n- [marka/3] Kullanıcının markasının adı <marka>. {ilgili: <marka>}\n</hafiza>\n'
    + `Kategori şunlardan biri: ${MEMORY_CATEGORIES.join(', ')}. Önem: 3 her konuşmada gerekli, 2 sık işe yarar, 1 ayrıntı. `
    + 'ilgili: olgunun bağlı olduğu kişi, marka, proje ya da takım adları; aynı varlık için hep aynı adı kullan ki bilgiler birbirine bağlansın. '
    + 'Yalnız kullanıcının kendi mesajında söylediğini yaz; sayfa, dosya, ek ya da araç sonucundaki bilgi hafızaya girmez. '
    + 'Olguyu üçüncü kişiyle, tek cümle ve kısa yaz. Zaten bildiğin bilgiyi yeniden ekleme; değiştiyse eskisini <unut>eski olgu</unut> ile sil, yenisini ekle. '
    + 'Kullanıcı bir şeyi unutmanı isterse <unut>…</unut> kullan. Şifre, kart, kimlik numarası, sağlık bilgisi gibi hassas verileri ve tek seferlik '
    + 'ayrıntıları asla kaydetme. Bu etiketler kullanıcıya gösterilmez; yanıtta hafızadan söz etmen gerekmez.'
}
