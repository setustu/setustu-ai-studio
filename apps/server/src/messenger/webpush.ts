// Web Push: gövde şifreleme (RFC 8291, aes128gcm) ve sunucu kimliği (VAPID, RFC 8292). Yalnız node:crypto.
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto'

const b64 = (b: Buffer) => b.toString('base64url')
const raw = (s: string) => Buffer.from(s, 'base64url')

export interface VapidKeys { publicKey: string; privateKey: string }
export interface PushTarget { endpoint: string; p256dh: string; auth: string }

export function vapidKeys(): VapidKeys {
  const e = createECDH('prime256v1')
  const publicKey = b64(e.generateKeys())
  // Baştaki sıfır baytı düşmesin: özel anahtar her zaman 32 bayttır.
  return { publicKey, privateKey: b64(Buffer.concat([Buffer.alloc(32), e.getPrivateKey()]).subarray(-32)) }
}

/** Yalnız bilinen bildirim servisleri: abonelik adresi istemciden gelir, sunucu başka bir yere istek yollamaz. */
const SERVICES = [/^fcm\.googleapis\.com$/, /\.push\.apple\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/]
export function isPushService(endpoint: string): boolean {
  let u: URL
  try { u = new URL(endpoint) } catch { return false }
  return u.protocol === 'https:' && !u.port && !u.username && !u.password && SERVICES.some((s) => s.test(u.hostname))
}

/** test: yalnız RFC örneğini doğrulamak için sabit anahtar ve tuz. */
export function encrypt(t: Pick<PushTarget, 'p256dh' | 'auth'>, text: string, test?: { privateKey: string; salt: string }): Buffer {
  const own = createECDH('prime256v1')
  if (test) own.setPrivateKey(raw(test.privateKey)); else own.generateKeys()
  const salt = test ? raw(test.salt) : randomBytes(16)
  const theirs = raw(t.p256dh)
  const ours = own.getPublicKey()
  const key = Buffer.from(hkdfSync('sha256', own.computeSecret(theirs), raw(t.auth), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, ours]), 32))
  const cek = Buffer.from(hkdfSync('sha256', key, salt, 'Content-Encoding: aes128gcm\0', 16))
  const nonce = Buffer.from(hkdfSync('sha256', key, salt, 'Content-Encoding: nonce\0', 12))
  const c = createCipheriv('aes-128-gcm', cek, nonce)
  const size = Buffer.alloc(4)
  size.writeUInt32BE(4096)
  // 0x02: son kayıt işareti.
  return Buffer.concat([salt, size, Buffer.from([ours.length]), ours, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()])
}

export function vapidHeader(endpoint: string, k: VapidKeys, subject: string, now = Date.now()): string {
  const part = (o: object) => b64(Buffer.from(JSON.stringify(o)))
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`
  const pub = raw(k.publicKey)
  const key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: k.privateKey, x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) } })
  return `vapid t=${body}.${b64(sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }))}, k=${k.publicKey}`
}

/** gone: abonelik artık yok, silinmeli. */
export async function sendPush(t: PushTarget, payload: object, o: { keys: VapidKeys; subject: string; urgent: boolean; fetch: typeof fetch }): Promise<'ok' | 'gone'> {
  if (!isPushService(t.endpoint)) return 'gone'
  const r = await o.fetch(t.endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: {
      authorization: vapidHeader(t.endpoint, o.keys, o.subject), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream',
      ttl: '86400', urgency: o.urgent ? 'high' : 'normal',
    },
    body: new Uint8Array(encrypt(t, JSON.stringify(payload))),
  })
  if (r.status === 404 || r.status === 410) return 'gone'
  if (!r.ok) throw new Error(`bildirim servisi ${r.status} döndü`)
  return 'ok'
}
