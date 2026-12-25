// Kapak görseli. Sahneyi ajan tarif eder; çizdirmeyi, denetletmeyi ve yeniden denemeyi kod yapar. Böylece ajan adımı
// atlayamaz. Kapak çıkmadan yazı yayımlanmaz.
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { imageTool, readVersion, type ImageGenerator, type ImagePart } from '@setustu/agent'
import { NewsCover, NewsCoverCheck, type JobEvent } from '@setustu/shared'
import * as P from './prompts.ts'
import { Skipped, step, type StepDeps } from './step.ts'

export const COVER_TRIES = 5
export const COVER_FILE = 'kapak.jpg'
/** Çizim servisi çalışmıyor: bu yazının kusuru değildir, tur durur ve konu sonraki turda yeniden denenir. */
export class ImageDown extends Error {}

export type Wait = (ms: number, signal: AbortSignal) => Promise<unknown>
const pause: Wait = (ms, signal) => sleep(ms, undefined, { signal })

/** ChatGPT'nin görsel sınırı (HTTP 429) çoğu zaman birkaç dakikada açılır; 3 ve 10 dakika beklenip yeniden denenir. */
export const patient = (image: ImageGenerator, o: { signal: AbortSignal; say(s: string): void; wait?: Wait | undefined }): ImageGenerator => async (job, signal) => {
  for (let i = 0; ; i++) {
    try { return await image(job, signal) } catch (e) {
      if (!/HTTP 429/.test((e as Error).message)) throw e
      if (i >= 2) throw new ImageDown(`Görsel sınırı dolu: ${(e as Error).message}`)
      o.say(`Görsel sınırı dolu, ${i ? 10 : 3} dakika sonra yeniden denenecek.`)
      await (o.wait ?? pause)((i ? 10 : 3) * 60_000, o.signal)
    }
  }
}

export interface Cover { bytes: Uint8Array; alt: string; altEn: string; images: ImagePart[] }
export interface CoverInput {
  image: ImageGenerator; preview?: ((b: Uint8Array) => Promise<Uint8Array>) | undefined; wait?: Wait | undefined
  jobDir: string; folder: string; signal: AbortSignal; emit(e: JobEvent): void; say(s: string): void
  /** Yazının tamamı ya da en az başlığı ve özeti. */
  text: string; illustration: string
  /** Önceki kapağı geri çeviren onay ajanının gerekçesi. */
  rejected?: string | undefined
}

export async function makeCover(deps: StepDeps, o: CoverInput): Promise<Cover> {
  const image = patient(o.image, o)
  const notes = o.rejected ? [`Onay ajanı önceki kapağı geri çevirdi: ${o.rejected}`] : []
  let broken = 0
  for (let n = 1; n <= COVER_TRIES; n++) {
    o.signal.throwIfAborted()
    const { sahne } = await step(deps, {
      name: 'Kapak sahnesi', tier: 'd', system: P.coverSystem(o.illustration), schema: NewsCover, maxSteps: 4,
      task: `${o.text}${notes.length ? `\n\nÖnceki denemeler geçmedi. Aynı sahneyi yineleme, bu sorunları doğurmayacak daha sade bir sahne kur:\n${notes.map((x) => `- ${x}`).join('\n')}` : ''}`,
    })
    // Araç aynı dosyayı en çok üç kez üretir; deneme sayısını burası tuttuğu için her denemede yenisi kurulur.
    const draw = imageTool(image, join(o.jobDir, o.folder), { onWrite: (w) => o.emit({ type: 'file', ...w, path: `${o.folder}/${w.path}` }), ...(o.preview ? { preview: o.preview } : {}) })
    let made: Awaited<ReturnType<typeof draw.run>>
    try { made = await draw.run({ path: COVER_FILE, size: '1536x1024', prompt: P.coverPrompt(sahne) }) } catch (e) {
      if (o.signal.aborted || e instanceof ImageDown) throw e
      if (++broken >= 3) throw new ImageDown(`Görsel servisi yanıt vermiyor: ${(e as Error).message}`)
      o.emit({ type: 'tool_call', tool: 'kapak', input: { deneme: n, sonuc: 'çizilemedi', nedenler: [(e as Error).message.slice(0, 300)] } })
      continue
    }
    if (typeof made === 'string' || !made.images) throw new Error('Kapak denetlenemedi.')
    const v = await step(deps, { name: 'Görsel denetimi', tier: 'd', system: P.imageCheckSystem + P.COVER_ALT, schema: NewsCoverCheck, images: made.images, maxSteps: 4, task: 'Bu kapak görselini denetle.' })
    const issues = P.imageIssues(v)
    if (!issues.length) return { bytes: await readVersion(join(o.jobDir, o.folder), COVER_FILE), alt: v.aciklama, altEn: v.aciklama_en, images: made.images }
    o.emit({ type: 'tool_call', tool: 'gorsel_denetimi', input: { gorsel: COVER_FILE, deneme: n, sonuc: 'geri çevrildi', nedenler: issues.slice(0, 6) } })
    notes.push(`"${sahne.slice(0, 200)}": ${issues.join('; ')}`)
  }
  throw new Skipped(`Kapak görseli ${COVER_TRIES} denemede denetimden geçmedi; görselsiz yayımlanmaz.`)
}
