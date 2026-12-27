// Mesajlaşma uçları. Her istek yalnız isteği yapan kullanıcının sohbetlerine erişir.
import type { Context, Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { type AccountDevice, MeetingInput, MessengerDecision, MessengerPrefs, MessengerRead, MessengerSend, PushSubscriptionInput, type MessengerEvent, type MessengerSettings } from '@setustu/shared'
import type { AuthStore } from '../auth.ts'
import type { Notifier } from './notify.ts'
import { isPushService } from './webpush.ts'
import type { Messenger } from './engine.ts'

export interface MessengerRouteOptions {
  notifier: Notifier
  /** Giriş kapalıysa yok: cihaz listesi boş kalır. */
  auth?: AuthStore | undefined
  studioUrl: string | null
  pingMs: number
}

export function messengerRoutes(app: Hono, m: Messenger, owner: (c: Context) => string, o: MessengerRouteOptions): void {
  const { notifier, auth, pingMs } = o
  /** Oturum kısa kimliği; giriş kapalıysa null. */
  const session = (c: Context) => (auth ? c.get('session') ?? '' : null)
  const body = (c: Context): Promise<unknown> => c.req.json().catch(() => null)
  const missing = (c: Context) => c.json({ error: 'Bulunamadı' }, 404)

  app.get('/api/messenger', (c) => c.json(m.overview(owner(c))))

  app.get('/api/messenger/events', (c) => {
    c.header('X-Accel-Buffering', 'no')
    const who = owner(c), ref = session(c)
    const live = () => ref === null || !!auth?.sessions(who).some((s) => s.ref === ref)
    const queue: MessengerEvent[] = []
    let wake: (() => void) | undefined
    const stop = m.subscribe(owner(c), (e) => { queue.push(e); wake?.() })
    return streamSSE(c, async (stream) => {
      stream.onAbort(() => { stop(); wake?.() })
      // İlk satır hemen gider: istemci bağlandığını bilir ve o ana kadar kaçırdıklarını ister.
      await stream.writeSSE({ event: 'ready', data: '{}' })
      while (!stream.aborted) {
        // Uzaktan kapatılan cihaza açık akıştan da mesaj gitmez.
        if (!live()) break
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

  const settings = (c: Context): MessengerSettings => ({ prefs: notifier.prefs(owner(c)), reminders: m.reminders(owner(c)), pushKey: notifier.publicKey, studioUrl: o.studioUrl })
  app.get('/api/messenger/settings', (c) => c.json(settings(c)))
  app.put('/api/messenger/settings', async (c) => {
    const p = MessengerPrefs.safeParse(await body(c))
    if (!p.success) return c.json({ error: p.error.issues[0]?.message ?? 'Geçersiz istek' }, 400)
    notifier.setPrefs(owner(c), p.data)
    return c.json(settings(c))
  })
  app.delete('/api/messenger/reminders/:id', (c) => (m.dropReminder(owner(c), c.req.param('id')) ? c.json({ ok: true as const }) : missing(c)))

  app.post('/api/messenger/push', async (c) => {
    const p = PushSubscriptionInput.safeParse(await body(c))
    if (!p.success || !isPushService(p.data.endpoint)) return c.json({ error: 'Bu tarayıcının bildirim servisi desteklenmiyor.' }, 400)
    notifier.subscribe(owner(c), session(c), p.data)
    return c.json({ ok: true as const })
  })
  const endpoint = async (c: Context) => { const b = await body(c) as { endpoint?: unknown } | null; return typeof b?.endpoint === 'string' ? b.endpoint : '' }
  app.delete('/api/messenger/push', async (c) => { notifier.unsubscribe(owner(c), await endpoint(c)); return c.json({ ok: true as const }) })
  app.post('/api/messenger/push/test', async (c) =>
    ((await notifier.test(owner(c), await endpoint(c))) ? c.json({ ok: true as const }) : c.json({ error: 'Deneme bildirimi gönderilemedi. Bildirimleri kapatıp yeniden aç.' }, 502)))

  app.get('/api/messenger/devices', (c) => {
    const on = notifier.sessions(owner(c))
    return c.json((auth?.sessions(owner(c)) ?? []).map((s): AccountDevice => ({ id: s.ref, name: s.name, current: s.ref === session(c), push: on.has(s.ref), seenAt: s.seenAt, expiresAt: s.expiresAt })))
  })
  app.delete('/api/messenger/devices/:id', async (c) => ((await auth?.closeSession(owner(c), c.req.param('id'))) ? c.json({ ok: true as const }) : missing(c)))

  app.post('/api/messenger/meetings', async (c) => {
    const p = MeetingInput.safeParse(await body(c))
    if (!p.success) return c.json({ error: p.error.issues[0]?.message ?? 'Geçersiz toplantı' }, 400)
    const meeting = m.meet(owner(c), p.data)
    return meeting ? c.json(meeting, 201) : c.json({ error: 'Toplantı sınırına ulaştın. Eski bir toplantıyı silip yeniden dene.' }, 409)
  })
  app.post('/api/messenger/meetings/:id/round', (c) =>
    (m.round(owner(c), c.req.param('id')) ? c.json({ ok: true as const }) : missing(c)))
  app.post('/api/messenger/meetings/:id/end', (c) =>
    (m.end(owner(c), c.req.param('id')) ? c.json({ ok: true as const }) : c.json({ error: 'Bu toplantı şu an bitirilemez.' }, 409)))

  app.use('/api/messenger/chats/:chief/*', async (c, next) => (m.room(owner(c), c.req.param('chief')) ? next() : missing(c)))
  app.use('/api/messenger/chats/:chief', async (c, next) => (m.room(owner(c), c.req.param('chief')) ? next() : missing(c)))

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
