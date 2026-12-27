// Posta kutusu uçları. Yalnız yönetici; herkes yalnız kendi kutularını görür. Şifre hiçbir yanıtta dönmez.
import type { Context, Hono, MiddlewareHandler } from 'hono'
import { InboxInput, z } from '@setustu/shared'
import type { Inbox } from './inbox.ts'

export function inboxRoutes(app: Hono, inbox: Inbox, owner: (c: Context) => string, admin: MiddlewareHandler): void {
  const body = (c: Context): Promise<unknown> => c.req.json().catch(() => null)
  app.use('/api/inboxes', admin)
  app.use('/api/inboxes/*', admin)
  app.get('/api/inboxes', (c) => c.json(inbox.list(owner(c))))
  app.put('/api/inboxes', async (c) => {
    const p = InboxInput.safeParse(await body(c))
    if (!p.success) return c.json({ error: p.error.issues[0]?.message ?? 'Geçersiz ayar' }, 400)
    const problem = await inbox.save(owner(c), p.data)
    return problem ? c.json({ error: problem }, 400) : c.json(inbox.list(owner(c)))
  })
  app.post('/api/inboxes/:id/power', async (c) => {
    const p = z.object({ on: z.boolean() }).safeParse(await body(c))
    if (!p.success) return c.json({ error: 'Geçersiz istek' }, 400)
    const problem = await inbox.power(owner(c), c.req.param('id'), p.data.on)
    return problem ? c.json({ error: problem }, 400) : c.json(inbox.list(owner(c)))
  })
  app.delete('/api/inboxes/:id', async (c) => ((await inbox.remove(owner(c), c.req.param('id'))) ? c.json(inbox.list(owner(c))) : c.json({ error: 'Bulunamadı' }, 404)))
  app.post('/api/inboxes/mails/:id/draft', async (c) => {
    try { await inbox.draft(owner(c), c.req.param('id')) } catch (e) { return c.json({ error: (e as Error).message }, 502) }
    return c.json({ ok: true as const })
  })
}
