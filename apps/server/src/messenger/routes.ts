// Mesajlaşma uçları. Her istek yalnız isteği yapan kullanıcının sohbetlerine erişir.
import type { Context, Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { chiefById, MessengerDecision, MessengerRead, MessengerSend, type MessengerEvent } from '@setustu/shared'
import type { Messenger } from './engine.ts'

export function messengerRoutes(app: Hono, m: Messenger, owner: (c: Context) => string, pingMs: number): void {
  const body = (c: Context): Promise<unknown> => c.req.json().catch(() => null)
  const missing = (c: Context) => c.json({ error: 'Bulunamadı' }, 404)

  app.get('/api/messenger', (c) => c.json(m.overview(owner(c))))

  app.get('/api/messenger/events', (c) => {
    c.header('X-Accel-Buffering', 'no')
    const queue: MessengerEvent[] = []
    let wake: (() => void) | undefined
    const stop = m.subscribe(owner(c), (e) => { queue.push(e); wake?.() })
    return streamSSE(c, async (stream) => {
      stream.onAbort(() => { stop(); wake?.() })
      // İlk satır hemen gider: istemci bağlandığını bilir ve o ana kadar kaçırdıklarını ister.
      await stream.writeSSE({ event: 'ready', data: '{}' })
      while (!stream.aborted) {
        const e = queue.shift()
        if (e) { await stream.writeSSE({ event: 'messenger', data: JSON.stringify(e) }); continue }
        let idle: ReturnType<typeof setTimeout> | undefined
        const quiet = await new Promise<boolean>((r) => { wake = () => r(false); idle = setTimeout(() => r(true), pingMs) })
        clearTimeout(idle)
        if (quiet && !stream.aborted) await stream.writeSSE({ event: 'ping', data: '{}' })
      }
      stop()
    })
  })

  app.use('/api/messenger/chats/:chief/*', async (c, next) => (chiefById(c.req.param('chief')) ? next() : missing(c)))
  app.use('/api/messenger/chats/:chief', async (c, next) => (chiefById(c.req.param('chief')) ? next() : missing(c)))

  app.get('/api/messenger/chats/:chief', (c) => {
    const n = Number(c.req.query('before'))
    return c.json(m.page(owner(c), c.req.param('chief'), Number.isInteger(n) && n > 0 ? n : undefined))
  })
  app.post('/api/messenger/chats/:chief', async (c) => {
    const p = MessengerSend.safeParse(await body(c))
    if (!p.success) return c.json({ error: p.error.issues[0]?.message ?? 'Geçersiz mesaj' }, 400)
    const r = m.send(owner(c), c.req.param('chief'), p.data.text, p.data.id)
    return c.json(r.message, r.duplicate ? 200 : 201)
  })
  app.delete('/api/messenger/chats/:chief', (c) =>
    (m.clear(owner(c), c.req.param('chief')) ? c.json({ ok: true as const }) : c.json({ error: 'Yanıt yazılırken sohbet silinemez. Biraz sonra yeniden dene.' }, 409)))
  app.post('/api/messenger/chats/:chief/read', async (c) => {
    const p = MessengerRead.safeParse(await body(c))
    if (!p.success) return c.json({ error: 'Geçersiz istek' }, 400)
    m.read(owner(c), c.req.param('chief'), p.data.seq)
    return c.json({ ok: true as const })
  })
  app.post('/api/messenger/chats/:chief/retry', (c) => {
    void m.reply(owner(c), c.req.param('chief'))
    return c.json({ ok: true as const })
  })
  app.post('/api/messenger/chats/:chief/proposals/:id', async (c) => {
    const p = MessengerDecision.safeParse(await body(c))
    if (!p.success) return c.json({ error: 'Geçersiz istek' }, 400)
    return (await m.decide(owner(c), c.req.param('chief'), c.req.param('id'), p.data.accept))
      ? c.json({ ok: true as const }) : c.json({ error: 'Bu öneri artık geçerli değil.' }, 409)
  })
}
