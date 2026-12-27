// IMAP erişimi. Gelen kutusu her zaman salt okunur açılır: mail okundu işaretlenmez, silinmez, taşınmaz.
// Tek yazma, Set'in kendi kutusunda onaylanıp gönderilen yanıtın Gönderilmiş klasörüne konmasıdır.
import { ImapFlow } from 'imapflow'
import { simpleParser, type AddressObject } from 'mailparser'
import { htmlText, type Incoming } from './filter.ts'

export interface ImapLogin { host: string; port: number; user: string; pass: string }
/** validity değişirse eski uid'ler geçersizdir. */
export interface Cursor { validity: string; uid: number }

export class LoginRejected extends Error {}

const MAX_BYTES = 1_000_000
const loopback = (host: string) => ['127.0.0.1', 'localhost', '::1'].includes(host)

async function session<T>(l: ImapLogin, f: (c: ImapFlow) => Promise<T>): Promise<T> {
  const c = new ImapFlow({
    host: l.host, port: l.port, secure: l.port === 993, auth: { user: l.user, pass: l.pass }, logger: false,
    // 993 dışında STARTTLS zorunludur: şifre açık bağlantıdan gitmez.
    ...(l.port === 993 ? {} : { doSTARTTLS: !loopback(l.host) }),
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 60_000,
  })
  // Dinlenmeyen 'error' olayı sunucuyu düşürür; hata zaten beklenen çağrıdan döner.
  c.on('error', () => {})
  try {
    await c.connect()
    return await f(c)
  } catch (e) {
    const x = e as { authenticationFailed?: boolean; code?: string; message?: string }
    if (x.authenticationFailed) throw new LoginRejected('Kullanıcı adı ya da şifre kabul edilmedi.')
    if (x.code === 'ENOTFOUND' || x.code === 'EDNS') throw new Error('Gelen posta sunucusunun adı bulunamadı.')
    if (['ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET', 'EHOSTUNREACH', 'CONNECT_TIMEOUT', 'GREETING_TIMEOUT', 'NoConnection'].includes(x.code ?? '')) throw new Error('Gelen posta sunucusuna ulaşılamadı.')
    throw e
  } finally { c.close() }
}

async function inbox<T>(l: ImapLogin, f: (c: ImapFlow, at: Cursor) => Promise<T>): Promise<T> {
  return session(l, async (c) => {
    const box = await c.mailboxOpen('INBOX', { readOnly: true })
    return f(c, { validity: String(box.uidValidity), uid: Number(box.uidNext) - 1 })
  })
}

/** Kutunun şu anki sonu; bağlantı denemesi olarak da kullanılır. */
export const position = (l: ImapLogin): Promise<Cursor> => inbox(l, (_c, at) => Promise.resolve(at))

/** İmleçten sonra gelenler, eskiden yeniye. Kutu yeniden kurulduysa (validity değişti) null: baştan okunmaz. */
export function since(l: ImapLogin, from: Cursor, limit: number): Promise<Incoming[] | null> {
  return inbox(l, async (c, at) => {
    if (at.validity !== from.validity) return null
    if (at.uid <= from.uid) return []
    const uids = (await c.search({ uid: `${from.uid + 1}:*` }, { uid: true })) || []
    // "n:*" yeni mail yokken son maili döndürür.
    const next = uids.filter((u) => u > from.uid).sort((a, b) => a - b).slice(0, limit)
    const out: Incoming[] = []
    for (const uid of next) {
      const m = await one(c, uid)
      if (m) out.push(m)
    }
    return out
  })
}

export const byUid = (l: ImapLogin, validity: string, uid: number): Promise<Incoming | null> =>
  inbox(l, (c, at) => (at.validity === validity ? one(c, uid) : Promise.resolve(null)))

/** Başka bir mail programından yanıtlanmış ya da silinmiş olanlar. */
export function settled(l: ImapLogin, validity: string, uids: number[]): Promise<Set<number>> {
  return inbox(l, async (c, at) => {
    if (at.validity !== validity) return new Set(uids)
    const open = new Set<number>()
    for await (const m of c.fetch(uids.join(','), { uid: true, flags: true }, { uid: true })) if (!m.flags?.has('\\Answered') && !m.flags?.has('\\Deleted')) open.add(m.uid)
    return new Set(uids.filter((u) => !open.has(u)))
  })
}

export function saveSent(l: ImapLogin, raw: Buffer): Promise<void> {
  return session(l, async (c) => {
    const sent = (await c.list()).find((b) => b.specialUse === '\\Sent')
    if (sent) await c.append(sent.path, raw, ['\\Seen'])
  })
}

async function one(c: ImapFlow, uid: number): Promise<Incoming | null> {
  const m = await c.fetchOne(String(uid), { uid: true, source: { maxLength: MAX_BYTES }, internalDate: true }, { uid: true })
  return m && m.source ? parse(uid, m.source, m.internalDate ? new Date(m.internalDate) : new Date()) : null
}

export async function parse(uid: number, source: Buffer, arrived: Date): Promise<Incoming> {
  // HTML'den metne çeviri mailparser'a bırakılmaz: kullandığı domutils'in bilinen hizmet engelleme açıkları var.
  const p = await simpleParser(source, { skipHtmlToText: true, skipTextToHtml: true, skipTextLinks: true, skipImageLinks: true })
  const first = (a: AddressObject | AddressObject[] | undefined) => (Array.isArray(a) ? a[0] : a)?.value[0]
  const from = first(p.from)
  const address = (from?.address ?? '').toLowerCase()
  const replyTo = (first(p.replyTo)?.address ?? address).toLowerCase()
  const head = (k: string) => { const v = p.headers.get(k); return typeof v === 'string' ? v.toLowerCase() : v === undefined ? '' : 'var' }
  const auto = head('auto-submitted')
  const precedence = head('precedence')
  const noreply = (a: string) => /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounces?|notifications?)([+._-]|@)/i.test(a)
  // Liste başlıkları mailparser'da tek "list" kaydında toplanır.
  const list = (p.headers.get('list') ?? {}) as { id?: unknown; unsubscribe?: unknown }
  return {
    uid, messageId: p.messageId ?? '', references: [p.references ?? []].flat().slice(-20),
    from: { name: from?.name ?? '', address }, replyTo, subject: (p.subject ?? '').replace(/\s+/g, ' ').slice(0, 300), at: arrived.toISOString(),
    text: (p.text?.trim() ? p.text : p.html ? htmlText(p.html) : '').slice(0, 50_000), files: p.attachments.filter((a) => !a.related).map((a) => a.filename ?? 'adsız ek').slice(0, 20),
    automatic: (!!auto && auto !== 'no') || noreply(replyTo) || !!head('x-auto-response-suppress') || ['bulk', 'list', 'junk', 'auto_reply'].includes(precedence),
    bulk: ['bulk', 'list', 'junk'].includes(precedence) || (!!list.id && !!list.unsubscribe),
  }
}
