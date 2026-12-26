// Studio'nun e-postaları: Handlebars şablonu (templates/) logolu ortak düzene yerleşir, kayıtlı SMTP hesabıyla gider.
import { readFileSync } from 'node:fs'
import Handlebars from 'handlebars'
import nodemailer from 'nodemailer'

export interface SmtpSettings { host: string; port: number; user: string; pass: string; fromName: string; fromAddress: string }
export interface BlogTopicsMail { week: string; manageUrl: string; topics: { day: string; title: string; area: string; query: string; why: string }[] }
/** Şablon adı → verisi. Yeni e-posta: templates/<ad>.hbs + <ad>.txt.hbs ve burada bir satır. */
interface Templates {
  'blog-konulari': BlogTopicsMail
  deneme: { manageUrl: string }
  uyari: { problems: { title: string; detail: string; url: string }[] }
}
const META: { [K in keyof Templates]: (d: Templates[K]) => { subject: string; preheader: string; reason: string } } = {
  'blog-konulari': (d) => ({ subject: `Blog konuları: ${d.week}`, preheader: d.topics.map((t) => t.title).join(', ').slice(0, 200), reason: 'Bu e-posta, Studio\'da blog akışının konu listesi adresinize yönlendirildiği için geldi. Adresi Blog akışı sayfasından değiştirebilirsiniz.' }),
  deneme: () => ({ subject: 'Setüstü AI Studio deneme e-postası', preheader: 'E-posta ayarları çalışıyor.', reason: 'Bu e-posta, Studio\'da bir yönetici deneme gönderimi yaptığı için geldi.' }),
  uyari: (d) => ({ subject: d.problems.length === 1 ? `Studio: ${d.problems[0]!.title}` : `Studio: ${d.problems.length} sorun var`, preheader: d.problems.map((p) => p.title).join(', ').slice(0, 200), reason: 'Bu e-posta, Studio\'da sorun bildirimleri adresinize yönlendirildiği için geldi. Adresi Ayarlar > E-posta bölümünden değiştirebilirsiniz.' }),
}

// Paketlenmiş sunucuda templates/ klasörü main.mjs'nin yanına kopyalanır (apps/desktop/scripts/bundle.mjs).
const file = (name: string) => readFileSync(new URL(`./templates/${name}`, import.meta.url))
const hbs = Handlebars.create()
const cache = new Map<string, Handlebars.TemplateDelegate>()
function template(name: string, noEscape = false): Handlebars.TemplateDelegate {
  if (!hbs.partials.dugme) hbs.registerPartial('dugme', file('dugme.hbs').toString('utf8'))
  let t = cache.get(name)
  if (!t) cache.set(name, t = hbs.compile(file(name).toString('utf8'), { strict: true, noEscape }))
  return t
}

export function renderMail<K extends keyof Templates>(name: K, data: Templates[K]): { subject: string; html: string; text: string } {
  const meta = META[name](data)
  return {
    subject: meta.subject.replace(/\s+/g, ' '),
    html: template('layout.hbs')({ ...meta, siteUrl: 'https://setustu.com', body: template(`${name}.hbs`)(data) }),
    text: `${template(`${name}.txt.hbs`, true)(data).trim()}\n\n${meta.reason}\n`,
  }
}

const loopback = (host: string) => ['127.0.0.1', 'localhost', '::1'].includes(host)
/** Sunucunun yanıtı kullanıcıya anlaşılır biçimde anlatılır; şifre ya da ham yanıt iletiye konmaz. */
function reason(e: unknown): string {
  const { code, responseCode } = e as { code?: string; responseCode?: number }
  if (code === 'EAUTH') return 'Kullanıcı adı ya da şifre kabul edilmedi.'
  if (code === 'EENVELOPE') return `Sunucu gönderen ya da alıcı adresini kabul etmedi${responseCode ? ` (${responseCode})` : ''}.`
  if (code === 'ETLS') return 'Sunucuyla şifreli bağlantı kurulamadı. Bağlantı noktasını denetleyin (465 ya da 587).'
  if (code === 'EDNS' || code === 'ENOTFOUND') return 'Sunucu adı bulunamadı.'
  if (['ESOCKET', 'ECONNECTION', 'ETIMEDOUT', 'ECONNREFUSED'].includes(code ?? '')) return 'E-posta sunucusuna ulaşılamadı. Sunucu adını ve bağlantı noktasını denetleyin.'
  return `E-posta gönderilemedi${responseCode ? ` (${responseCode})` : ''}.`
}

export async function sendMail<K extends keyof Templates>(s: SmtpSettings | undefined, to: string, name: K, data: Templates[K]): Promise<void> {
  if (!s) throw new Error('E-posta ayarları girilmedi: Ayarlar > E-posta.')
  const transport = nodemailer.createTransport({
    host: s.host, port: s.port, secure: s.port === 465,
    // 465 dışında STARTTLS zorunludur: şifre açık bağlantıdan gönderilmez.
    requireTLS: s.port !== 465 && !loopback(s.host),
    ...(s.user ? { auth: { user: s.user, pass: s.pass } } : {}),
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
  })
  try {
    await transport.sendMail({
      from: { name: s.fromName, address: s.fromAddress }, to, ...renderMail(name, data),
      attachments: [{ filename: 'setustu.png', content: file('amblem.png'), contentType: 'image/png', cid: 'amblem', contentDisposition: 'inline' }],
    })
  } catch (e) { throw new Error(reason(e)) } finally { transport.close() }
}
