import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MailUpdate } from '@setustu/shared'
import { SettingsStore } from '../settings.ts'
import { renderMail, sendMail, type BlogTopicsMail, type SmtpSettings } from './mailer.ts'

const data: BlogTopicsMail = { week: '28 Aralık haftası', manageUrl: 'https://studio.test/blog-akisi', topics: [
  { day: '29 Aralık Salı', title: 'Uydurma konu <b>bir</b>', area: 'Yazılım ve ürün', query: 'uydurma arama', why: "Studio'yu deneyen okur için" },
  { day: 'Yedek konu', title: 'Uydurma konu iki', area: 'Tasarım ve marka', query: 'ikinci arama', why: 'Yedek' },
] }

/** Gelen iletiyi saklayan en küçük SMTP sunucusu. */
async function fakeSmtp(o: { badPass?: boolean } = {}) {
  const got = { mail: '', from: '', to: '', auth: '' }
  const server = createServer((c) => {
    let body = false
    let buf = ''
    c.on('error', () => {})
    c.write('220 deneme\r\n')
    c.on('data', (d) => {
      buf += d.toString('utf8')
      for (;;) {
        if (body) {
          const end = buf.indexOf('\r\n.\r\n')
          if (end < 0) return
          got.mail = buf.slice(0, end); buf = buf.slice(end + 5); body = false; c.write('250 tamam\r\n'); continue
        }
        const n = buf.indexOf('\r\n')
        if (n < 0) return
        const line = buf.slice(0, n); buf = buf.slice(n + 2)
        if (line.startsWith('EHLO')) c.write('250-deneme\r\n250 AUTH PLAIN\r\n')
        else if (line.startsWith('AUTH')) { got.auth = Buffer.from(line.split(' ')[2] ?? '', 'base64').toString(); c.write(o.badPass ? '535 hatali sifre\r\n' : '235 tamam\r\n') }
        else if (line.startsWith('DATA')) { body = true; c.write('354 yaz\r\n') }
        else if (line.startsWith('QUIT')) c.end('221 hosca kal\r\n')
        else { if (line.startsWith('MAIL')) got.from = line; if (line.startsWith('RCPT')) got.to = line; c.write('250 tamam\r\n') }
      }
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return { got, port: (server.address() as AddressInfo).port, close: () => server.close() }
}
const smtp = (port: number): SmtpSettings => ({ host: '127.0.0.1', port, user: 'deneme', pass: 'uydurma', fromName: 'Setüstü AI Studio', fromAddress: 'studio@ornek.test' })

test('şablon: logo ve konular yer alır, metin HTML olarak yorumlanmaz, düz metin sürümü vardır', () => {
  const m = renderMail('blog-konulari', data)
  assert.equal(m.subject, 'Blog konuları: 28 Aralık haftası')
  assert.match(m.html, /src="cid:amblem" alt="Setüstü"/)
  assert.match(m.html, /Uydurma konu &lt;b&gt;bir&lt;\/b&gt;/)
  assert.match(m.html, /href="https:\/\/studio\.test\/blog-akisi"/)
  assert.equal(m.html.match(/Hedef arama/g)!.length, 2)
  assert.match(m.text, /Studio'yu deneyen okur için/)
  assert.doesNotMatch(m.html + m.text, /\{\{|undefined/)
  assert.match(renderMail('deneme', { manageUrl: 'https://studio.test/ayarlar' }).html, /E-posta ayarları çalışıyor/)
})

test('gönderim: ileti doğru adrese, logo eki ve iki biçimle gider', async () => {
  const s = await fakeSmtp()
  await sendMail(smtp(s.port), 'kisi@ornek.test', 'blog-konulari', data)
  s.close()
  assert.match(s.got.from, /studio@ornek\.test/)
  assert.match(s.got.to, /kisi@ornek\.test/)
  assert.match(s.got.auth, /deneme.*uydurma/s)
  for (const x of [/Content-ID: <amblem>/i, /text\/plain/, /text\/html/, /image\/png/]) assert.match(s.got.mail, x)
})

test('gönderim hatası anlaşılır anlatılır, şifre iletide geçmez', async () => {
  const bad = await fakeSmtp({ badPass: true })
  await assert.rejects(sendMail(smtp(bad.port), 'a@ornek.test', 'deneme', { manageUrl: 'x' }), (e: Error) => /şifre kabul edilmedi/.test(e.message) && !e.message.includes('uydurma'))
  bad.close()
  await assert.rejects(sendMail(smtp(1), 'a@ornek.test', 'deneme', { manageUrl: 'x' }), /ulaşılamadı/)
  await assert.rejects(sendMail(undefined, 'a@ornek.test', 'deneme', { manageUrl: 'x' }), /Ayarlar > E-posta/)
})

test('ayar: şifre geri okunmaz, sunucu değişince yeniden istenir, dosya yalnız sahibine açıktır', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'posta-')), 'settings.json')
  const first = { gatewayUrl: 'http://x', gatewayKey: '', models: { e: '', d: '', g: '' }, budgetUsd: 1, maxSteps: 5 }
  const s = await SettingsStore.load(first, file)
  const u = MailUpdate.parse({ host: 'SMTP.ornek.test', port: 465, user: 'deneme', fromName: 'Studio', fromAddress: 'studio@ornek.test' })
  assert.match((await s.updateMail(u))!, /Şifreyi yazın/)
  assert.equal(await s.updateMail({ ...u, pass: 'uydurma' }), null)
  assert.deepEqual([s.mail().hasPass, s.mail().host], [true, 'smtp.ornek.test'])
  assert.doesNotMatch(JSON.stringify([s.mail(), s.public()]), /uydurma/)
  assert.ok(!('smtp' in s.public()))
  assert.equal(await s.updateMail({ ...u, fromName: 'Yeni ad' }), null)
  assert.equal(s.get().smtp!.pass, 'uydurma')
  assert.match((await s.updateMail({ ...u, host: 'baska.ornek.test' }))!, /yeniden yazın/)
  await s.update({ maxSteps: 9 })
  assert.equal((await SettingsStore.load(first, file)).get().smtp!.pass, 'uydurma')
  assert.match(await readFile(file, 'utf8'), /Yeni ad/)
  assert.equal((await stat(file)).mode & 0o777, 0o600)
})
