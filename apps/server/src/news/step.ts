// Tek görevli ajan adımı: ajan sonucu yalnız `teslim` aracıyla verir. Biçim ya da kural hatası araç yanıtı olarak
// döner ve ajan düzeltir; kabul edilince modele bir daha gidilmeden adım biter.
import { runAgent, type ImagePart, type ModelClient, type Tool } from '@setustu/agent'
import { z, type JobEvent, type Tier, type Usage } from '@setustu/shared'

export interface StepDeps { model: ModelClient; signal: AbortSignal; onEvent(e: JobEvent): void; onUsage(u: Usage): void }
export interface StepOptions<S extends z.ZodType> {
  name: string; system: string; task: string; schema: S; tier: Tier
  tools?: Tool[]; images?: ImagePart[]; maxSteps?: number
  /** Biçimi geçen teslimin kural denetimi; boş liste kabul. */
  check?: (v: z.output<S>) => string[] | Promise<string[]>
  /** Verilirse ajan görevi gerekçesiyle bırakabilir (`atla` aracı). */
  canSkip?: boolean
  maxRejects?: number
}
/** Adım sonuç veremedi: bu haber elenir, akış sıradakiyle sürer. */
export class StepFailed extends Error {}
/** Ajan konunun haber olmaya uygun olmadığına karar verdi. */
export class Skipped extends Error {}

const FORWARD = new Set<JobEvent['type']>(['tool_call', 'browse', 'file'])

export async function step<S extends z.ZodType>(d: StepDeps, o: StepOptions<S>): Promise<z.output<S>> {
  let value: z.output<S> | undefined
  let accepted = false
  let skipped: string | undefined
  let fault: unknown
  let rejects = 0
  let last: string[] = []
  const over = () => accepted || skipped !== undefined || fault !== undefined || rejects > (o.maxRejects ?? 5)
  const tools: Tool[] = [
    ...(o.tools ?? []),
    {
      name: 'teslim', description: 'Sonucu teslim eder. Sorun dönerse düzeltip yeniden çağır. Adım yalnız bu araçla biter.', parameters: z.toJSONSchema(o.schema, { io: 'input' }) as Record<string, unknown>,
      run: async (raw) => {
        const p = o.schema.safeParse(raw)
        // Denetimin kendisi çalışmıyorsa bu ajanın hatası değildir; adım düzeltilmeye çalışılmaz, tur durur.
        try { last = p.success ? (await o.check?.(p.data)) ?? [] : p.error.issues.slice(0, 12).map((i) => `${i.path.join('.') || 'girdi'}: ${i.message}`) } catch (e) { fault = e; throw e }
        if (p.success && !last.length) { value = p.data; accepted = true; return 'Kabul edildi.' }
        rejects++
        // Geri çevrilme nedeni işte görünür: tur uzadığında ne düzeltildiği izlenebilsin.
        d.onEvent({ type: 'tool_call', tool: 'teslim', input: { adim: o.name, sonuc: 'geri çevrildi', nedenler: last.slice(0, 6) } })
        return `KABUL EDİLMEDİ. Düzelt ve teslim aracını yeniden çağır:\n${last.slice(0, 15).map((x) => `- ${x}`).join('\n')}`
      },
    },
    ...(o.canSkip ? [{
      name: 'atla', description: 'Konu haber olmaya uygun değilse görevi gerekçesiyle bırakır.',
      parameters: { type: 'object', properties: { neden: { type: 'string' } }, required: ['neden'] },
      run: async (i: Record<string, unknown>) => { skipped = String(i.neden ?? '').slice(0, 400) || 'Neden belirtilmedi'; return 'Bırakıldı.' },
    } satisfies Tool] : []),
  ]
  const model: ModelClient = { chat: (req) => (over() ? Promise.resolve({ content: 'bitti', toolCalls: [], promptTokens: 0, completionTokens: 0, costUsd: 0 }) : d.model.chat(req)) }
  let history: Parameters<typeof runAgent>[0]['history']
  let task = o.task
  let trouble = ''
  for (let turn = 0; turn < 2 && !over(); turn++) {
    const r = await runAgent({
      task, tier: o.tier, system: o.system, model, tools, ...(history ? { history } : {}), ...(o.images && !turn ? { images: o.images } : {}),
      approve: async () => false, requiresApproval: () => false, signal: d.signal, maxSteps: o.maxSteps ?? 12, tokenBudget: 900_000,
      onEvent: (e) => { if (e.type === 'error') trouble = e.message; else if (FORWARD.has(e.type) && !(e.type === 'tool_call' && e.tool === 'teslim')) d.onEvent(e) },
    })
    d.onUsage(r.usage)
    if (r.status === 'cancelled') throw new DOMException('Durduruldu', 'AbortError')
    if (r.status === 'failed') break
    history = r.messages
    task = 'Sonucu metin olarak değil, teslim aracını çağırarak ver.'
  }
  if (fault !== undefined) throw fault
  if (skipped !== undefined) throw new Skipped(skipped)
  if (!accepted) throw new StepFailed(`${o.name} tamamlanamadı: ${([...last.slice(0, 4), ...(trouble ? [`Model: ${trouble}`] : [])].join(' ') || 'ajan sonuç teslim etmedi').slice(0, 600)}`)
  return value as z.output<S>
}
