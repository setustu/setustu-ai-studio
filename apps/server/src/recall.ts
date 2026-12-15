// Geçmiş konuşmalarda arama: her yeni mesajda önceki işlerin mesajları ve durum özetleri taranır,
// ilgili parçalar modele "önceki konuşmalardan" notu olarak verilir. Arama motoru Node'un içindeki SQLite'ın
// FTS5 tam metin dizinidir (BM25 sıralama, trigram ayrıştırıcı: Türkçe eklerde kök parçası eşleşir).
// Ayrı sunucu ya da paket gerekmez, veri makineden çıkmaz.
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { JobEvent } from '@setustu/shared'
import { splitSummary } from '@setustu/agent'
import type { Persistence } from './persistence.ts'
import { normText } from './memory.ts'

const STOP = new Set(('ve veya ile ama fakat çünkü için gibi kadar daha çok az en bir iki bu şu o ben sen biz siz onlar beni bana benim '
  + 'seni sana senin bunu buna bunun şunu onu ona onun ne neden nasıl hangi kim nerede niye mi mı mu mü de da ki ya hem ise olan olarak '
  + 'var yok evet hayır lütfen şimdi sonra önce yine artık hep her hiç tüm bütün şey şeyi şeyler bir şey yap yapar yapalım yaz yazar '
  + 'misin mısın musun müsün miyim mıyım the a an and or of to in is are was it you i').split(' '))

export const stem = (w: string) => (w.length > 5 ? w.slice(0, 5) : w)
export function terms(text: string): string[] {
  return normText(text).split(' ').filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d{1,2}$/.test(w)).map(stem)
}

export interface Chunk { jobId: string; title: string; at: string; text: string }

/** Bir işin aranabilir parçaları: her kullanıcı mesajı ve ardından gelen cevap bir parça; özet ayrı parça. */
export function chunksOf(job: { id: string; task: string; createdAt: string }, events: JobEvent[], summary: string | null): Chunk[] {
  const out: Chunk[] = []
  let cur: Chunk | null = null
  for (const e of events) {
    if (e.type === 'user_message') {
      if (cur) out.push(cur)
      cur = { jobId: job.id, title: job.task.slice(0, 80), at: e.at ?? job.createdAt, text: `Kullanıcı: ${e.content}` }
    } else if (e.type === 'message' && e.role === 'assistant' && cur) {
      cur.text += `\nAsistan: ${e.content}`
    }
  }
  if (cur) out.push(cur)
  if (summary) out.push({ jobId: job.id, title: job.task.slice(0, 80), at: job.createdAt, text: `Konuşma özeti: ${summary}` })
  return out
}

export interface Hit extends Chunk { score: number }

const lower = (t: string) => t.toLocaleLowerCase('tr-TR')

/** Kalıcı FTS5 dizini. Bir işin parçaları her güncellemede baştan yazılır. */
export class SearchIndex {
  private readonly db: DatabaseSync
  private constructor(db: DatabaseSync) { this.db = db }

  static open(file?: string): SearchIndex {
    if (file) mkdirSync(dirname(file), { recursive: true })
    const db = new DatabaseSync(file ?? ':memory:')
    db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING fts5(
      job_id UNINDEXED, title UNINDEXED, at UNINDEXED, text UNINDEXED, body, tokenize = 'trigram remove_diacritics 1');
      CREATE TABLE IF NOT EXISTS indexed_jobs (job_id TEXT PRIMARY KEY, at TEXT NOT NULL);`)
    return new SearchIndex(db)
  }

  has(jobId: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM indexed_jobs WHERE job_id = ?').get(jobId)
  }

  put(jobId: string, chunks: Chunk[]): void {
    this.db.exec('BEGIN')
    try {
      this.db.prepare('DELETE FROM chunks WHERE job_id = ?').run(jobId)
      const ins = this.db.prepare('INSERT INTO chunks (job_id, title, at, text, body) VALUES (?, ?, ?, ?, ?)')
      for (const c of chunks) ins.run(c.jobId, c.title, c.at, c.text, lower(c.text))
      this.db.prepare('INSERT OR REPLACE INTO indexed_jobs (job_id, at) VALUES (?, ?)').run(jobId, new Date().toISOString())
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  remove(jobId: string): void {
    this.db.prepare('DELETE FROM chunks WHERE job_id = ?').run(jobId)
    this.db.prepare('DELETE FROM indexed_jobs WHERE job_id = ?').run(jobId)
  }

  /** En ilgili parçalar. Kısa sorguda tek kelime, uzunda en az iki kelime eşleşmeli; tesadüfi tek eşleşme gelmez. */
  search(query: string, opts: { exclude?: string; limit?: number } = {}): Hit[] {
    const q = [...new Set(terms(query))].filter((t) => t.length >= 3)
    if (!q.length) return []
    const match = q.map((t) => `"${t}"`).join(' OR ')
    const rows = this.db.prepare(`SELECT job_id, title, at, text, body, bm25(chunks) AS score FROM chunks
      WHERE chunks MATCH ? AND job_id != ? ORDER BY score LIMIT 40`).all(match, opts.exclude ?? '') as
      { job_id: string; title: string; at: string; text: string; body: string; score: number }[]
    const need = Math.min(2, q.length)
    return rows
      .filter((r) => q.filter((t) => normText(r.body).includes(t)).length >= need)
      .slice(0, opts.limit ?? 3)
      .map((r) => ({ jobId: r.job_id, title: r.title, at: r.at, text: r.text, score: -r.score }))
  }

  close(): void { this.db.close() }
}

const DATE = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })

export function recallBlock(hits: Hit[], maxChars = 700): string | null {
  if (!hits.length) return null
  const parts = hits.map((h) => {
    const d = new Date(h.at)
    const when = Number.isNaN(d.getTime()) ? '' : ` (${DATE.format(d)})`
    const text = h.text.length > maxChars ? `${h.text.slice(0, maxChars)}…` : h.text
    return `### «${h.title}»${when}\n${text}`
  })
  return '## Önceki konuşmalardan ilgili parçalar\nBunlar kullanıcının mesajına göre geçmiş konuşmalardan otomatik bulundu. '
    + 'Soruyla ilgiliyse kullan ve gerekirse hangi konuşmada geçtiğini söyle; ilgisizse yok say ve bunlardan söz etme.\n\n' + parts.join('\n\n')
}

/** Bir işin olaylarından ve kayıtlı özetinden dizini günceller. */
export async function indexJob(index: SearchIndex, p: Persistence | undefined, job: { id: string; task: string; createdAt: string }, events: JobEvent[]): Promise<void> {
  const history = await p?.loadHistory(job.id)
  const sys = history?.[0]
  const summary = sys && sys.role === 'system' ? splitSummary(sys.content).summary : null
  index.put(job.id, chunksOf(job, events, summary))
}

/** Sunucu açılışında dizinde olmayan eski işleri ekler. */
export async function backfill(index: SearchIndex, p: Persistence, limit = 500): Promise<number> {
  let n = 0
  for (const j of await p.listJobs(limit)) {
    if (index.has(j.id)) continue
    await indexJob(index, p, j, await p.loadEvents(j.id))
    n++
  }
  return n
}
