// Tarayıcı adımlarının onay kapısı. Karar modele bırakılmaz: tıklanacak öğeyi sunucu sayfadan kendisi okur,
// gönderen, silen, satın alan ya da ne yaptığı anlaşılmayan düğmede kullanıcıya sorar.
// Onay beklerken sayfa değiştiyse adım yapılmaz.
import type { Permission } from '@setustu/shared'
import type { Page } from 'playwright-core'

export interface BrowserGuard {
  level(): Permission
  ask(action: string, reason: string): Promise<boolean>
}

/** Sayfadan okunan gerçek öğe. */
export interface Facts {
  tag: string
  role: string
  type: string
  name: string
  href: string
  url: string
  /** Metin alanı (düzenlenebilir öğe dahil). */
  field: boolean
  /** Arama kutusu ya da arama formunun parçası. */
  search: boolean
  submit: boolean
  /** Menü ya da bölüm açan düğme. */
  popup: boolean
}

export type Verdict = 'free' | 'unknown' | 'ask'

const fold = (s: string) => s.replace(/[İIı]/g, 'i').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()

const RISK = new RegExp('\\b(' + [
  'gonder\\w*', 'paylas\\w*', 'yayinla\\w*', 'yayimla\\w*', 'satin al\\w*', 'hemen al', 'siparis\\w* (ver|tamamla|onayla|olustur)\\w*', 'ode', 'odeme\\w*', 'sepet\\w*',
  'sil', 'silin\\w*', 'kaldir\\w*', 'onayl\\w*', 'onay ver\\w*', 'kabul\\w*', 'kaydet\\w*', 'kaydol\\w*', 'kayit ol\\w*', 'uye ol\\w*', 'abone\\w*', 'takip et', 'begen',
  'yorum (yap|ekle)', 'yanitla\\w*', 'davet\\w*', 'katil', 'rezervasyon\\w*', 'randevu al', 'basvur\\w*', 'imzala\\w*', 'cikis yap', 'oturumu kapat', 'hesabi\\w* (kapat|sil)',
  'iptal et', 'olustur\\w*', 'ekle', 'guncelle', 'izin ver', 'yetki ver', 'bagla', 'evet', 'tamam', 'tamamla', 'bitir', 'havale\\w*', 'transfer\\w*', 'para cek',
  'send', 'submit', 'post', 'publish', 'share', 'tweet', 'reply', 'comment', 'buy', 'purchase', 'place order', 'order now', 'check ?out', 'pay', 'donate',
  'subscribe', 'unsubscribe', 'sign up', 'register', 'create', 'save', 'update', 'delete', 'remove', 'confirm', 'accept', 'agree', 'allow', 'authorize', 'approve', 'apply now',
  'book', 'reserve', 'join', 'follow', 'like', 'invite', 'withdraw', 'log ?out', 'sign out', 'yes', 'ok', 'okay', 'done', 'finish', 'add', 'connect', 'install',
].join('|') + ')\\b')

/** Bağlantı çoğunlukla sayfa açar; yalnız adıyla işlem yaptığını söyleyen kısa bağlantı sorulur. */
const LINK_RISK = /\b(sil|kaldir|onayla|iptal et|cikis yap|oturumu kapat|abonelikten (cik|ayril)\w*|delete|remove|confirm|approve|log ?out|sign out|unsubscribe)\b/

const HARMLESS = new RegExp('^(' + [
  '(pencereyi )?kapat', 'close( dialog)?', 'iptal', 'vazgec', 'cancel', 'hayir', 'no', 'not now', 'simdi degil', '(tumunu|hepsini) reddet', 'reject all', 'decline all',
  '(yalnizca|sadece) (gerekli|zorunlu)\\b.*', '(only|just) necessary.*', 'necessary only',
  'geri', 'back', 'ileri', 'sonraki.*', 'next.*', 'onceki.*', 'previous.*', 'daha (fazla|cok).*', 'devamini (oku|gor|goster)', '(show|read|load|view|see) (more|less|all).*', 'more',
  '.*\\b(goster|gizle|genislet|daralt)', 'show.*', 'hide.*', 'expand.*', 'collapse.*', 'ara', 'arama( yap)?', 'search', '(filtre|filter|sirala|sort).*', 'apply filters?', 'clear( filters?)?', 'temizle',
  'menu.*', 'menuyu ac', 'open menu', 'oynat', 'duraklat', 'play', 'pause', 'atla', 'skip.*', 'detay.*', 'incele', 'view details?', 'dil', 'language', '\\d+',
].join('|') + ')$')

export function judgeClick(f: Facts): Verdict {
  const name = fold(f.name)
  const risky = RISK.test(name)
  if (f.field) return 'free'
  if (f.type === 'checkbox' || f.type === 'radio') return risky ? 'ask' : 'free'
  if (f.role === 'link') {
    if (/^https?:/.test(f.href)) return name.length <= 40 && LINK_RISK.test(name) ? 'ask' : 'free'
    return risky ? 'ask' : 'unknown'
  }
  if (f.role === 'tab' || f.role === 'option') return 'free'
  if (risky) return 'ask'
  if (name.length <= 40 && HARMLESS.test(name)) return 'free'
  if (f.popup) return 'free'
  if (f.submit) return f.search ? 'free' : 'ask'
  return name ? 'unknown' : 'ask'
}

/** Enter: düğmede tıklama sayılır, arama kutusunda serbesttir; kalan her yerde gönderme olabilir. */
export function judgeEnter(f: Facts): Verdict {
  if (!f.field && (f.role === 'button' || f.role === 'link')) return judgeClick(f)
  return f.field && f.search ? 'free' : 'ask'
}

const MOVE = /^(Shift\+)?(Tab|Escape|Arrow(Up|Down|Left|Right)|PageUp|PageDown|Home|End)$/

export function judgeKey(key: string, f: Facts): Verdict {
  if (MOVE.test(key) || /^(Control|Meta|ControlOrMeta)\+[ac]$/i.test(key)) return 'free'
  if (key === 'Enter' || key === 'NumpadEnter') return judgeEnter(f)
  if (key === 'Space' || key === ' ') return f.tag === 'body' ? 'free' : judgeClick(f)
  // Metin alanında tek karakter yazıdır; dışında kısayol olabilir (ör. posta kutusunda silme).
  if (f.field && (/^(Shift\+)?.$/u.test(key) || key === 'Backspace' || key === 'Delete')) return 'free'
  return 'ask'
}

/** Sayfada çalışır: dışarıdan hiçbir şeye başvurmaz. Öğenin ortasında başka bir düğme varsa tıklama ona gider, o okunur. */
/* eslint-disable @typescript-eslint/no-explicit-any */
function readElement(start: any, useCenter: boolean): Omit<Facts, never> {
  const INTERACTIVE = 'a,button,input,select,textarea,summary,label,option,[role],[contenteditable=""],[contenteditable="true"]'
  let el: any = start
  const win = el.ownerDocument.defaultView
  if (useCenter) {
    el.scrollIntoView({ block: 'center', inline: 'center' })
    const r = el.getBoundingClientRect()
    let hit = el.ownerDocument.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    for (let i = 0; hit?.shadowRoot && i < 20; i++) {
      const inner = hit.shadowRoot.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      if (!inner || inner === hit) break
      hit = inner
    }
    const inside = (n: any): boolean => { for (let x = n; x; x = x.parentNode ?? x.host) if (x === el) return true; return false }
    if (hit && inside(hit)) el = hit
  }
  // Simge ya da yazı düğmenin içindedir; yalnız sunum rolü taşıyan sarmalayıcılar atlanır.
  let act: any = el
  while (act && !(act.matches?.(INTERACTIVE) && !['presentation', 'none', 'img', 'group', 'generic'].includes(act.getAttribute('role') ?? ''))) act = act.parentElement ?? act.getRootNode?.()?.host ?? null
  if (act) el = act
  if (el.tagName === 'LABEL' && el.control) el = el.control
  const attr = (n: any, k: string): string => n?.getAttribute?.(k) ?? ''
  const tag = el.tagName.toLowerCase()
  const type = tag === 'input' || tag === 'button' ? String(el.type) : ''
  const explicit = attr(el, 'role').toLowerCase()
  const pressable = tag === 'button' || (tag === 'input' && ['submit', 'image', 'button', 'reset', 'file'].includes(type))
  const field = !pressable && (tag === 'textarea' || tag === 'select' || el.isContentEditable === true
    || (tag === 'input' && !['checkbox', 'radio', 'hidden'].includes(type)))
  const role = explicit || (tag === 'a' && el.hasAttribute('href') ? 'link' : pressable ? 'button' : tag)
  const root = el.getRootNode()
  const by = attr(el, 'aria-labelledby').split(/\s+/).filter(Boolean).map((id) => root.getElementById?.(id)?.textContent ?? '').join(' ')
  const labels = el.labels ? [...el.labels].map((l: any) => l.textContent).join(' ') : ''
  const alts = [...(el.querySelectorAll?.('img[alt],svg title') ?? [])].map((n: any) => attr(n, 'alt') || n.textContent).join(' ')
  // Görünen yazı ile etiket farklıysa ikisi de okunur.
  const seen = field ? '' : pressable && tag === 'input' ? el.value : el.innerText ?? el.textContent ?? ''
  const parts = [seen, attr(el, 'aria-label'), by, labels, attr(el, 'title'), alts, field ? attr(el, 'placeholder') : ''].map((s) => String(s).replace(/\s+/g, ' ').trim()).filter(Boolean)
  const name = parts.filter((s, i) => parts.findIndex((x) => x.toLowerCase() === s.toLowerCase()) === i).join(' / ').slice(0, 160)
  const form = el.form ?? el.closest?.('form') ?? null
  const isSearch = (n: any): boolean => n.type === 'search' || attr(n, 'role') === 'searchbox' || /^(q|s|ara|arama|query|search|keyword|k)$/i.test(attr(n, 'name'))
    || /\b(ara|arama|arayın|search)\b/i.test(`${attr(n, 'aria-label')} ${attr(n, 'placeholder')}`)
  const region = !!el.closest?.('[role="search"],search')
  const fields = form ? [...form.querySelectorAll('input,textarea')].filter((n: any) => !['hidden', 'submit', 'button', 'image', 'reset', 'checkbox', 'radio'].includes(n.type)) : []
  // Arama formu: tek tük alan, en az biri arama kutusu, parola ya da e-posta alanı yok.
  const searchForm = fields.length > 0 && fields.length <= 2 && fields.some((n: any) => region || isSearch(n)) && !fields.some((n: any) => ['password', 'email', 'tel'].includes(n.type))
  const search = form ? searchForm : field && (region || isSearch(el))
  return {
    tag, role, type, name, field, search,
    href: tag === 'a' && el.hasAttribute('href') && !attr(el, 'href').startsWith('#') ? String(el.href) : '',
    url: String(win.location.href),
    submit: !!form && (type === 'submit' || type === 'image'),
    popup: el.hasAttribute('aria-haspopup') || el.hasAttribute('aria-expanded') || tag === 'summary',
  }
}

function readFocused(run: string): Facts {
  const g: any = globalThis
  let el: any = g.document.activeElement ?? g.document.body
  for (let i = 0; i < 20; i++) {
    let inner: any = el.shadowRoot?.activeElement
    if (!inner && el.tagName === 'IFRAME') { try { inner = el.contentDocument?.activeElement } catch { inner = null } }
    if (!inner) break
    el = inner
  }
  return g.eval(`(${run})`)(el, false)
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export type Read = () => Promise<Facts>
export const readRef = (p: Page, ref: string): Read => () => p.getByRef(ref).evaluate(readElement, true, { timeout: 8000 })
/** Odaktaki öğe. Sayfa eval'i kapattıysa (CSP) okunamaz; bilinmeyen öğe sayılır ve sorulur. */
export const readFocus = (p: Page): Read => () => p.evaluate(readFocused, readElement.toString())
  .catch((): Facts => ({ tag: '', role: '', type: '', name: '', href: '', url: p.url(), field: false, search: false, submit: false, popup: false }))

const host = (u: string) => { try { return new URL(u).host || u } catch { return u } }
const same = (a: Facts, b: Facts) => JSON.stringify(a) === JSON.stringify(b)

export const DENIED = 'REDDEDİLDİ: kullanıcı bu adımı onaylamadı. Adımı atla ve raporda belirt.'
export const CHANGED = 'YAPILMADI: onay beklerken sayfa ya da öğe değişti. browser_snapshot ile güncel görüntüyü al ve yeniden dene.'

/** Bir çalıştırmanın kapısı. Tanınmayan düğme için verilen onay yalnız o çalıştırmada ve o sitede geçerlidir. */
export function browserGate(guard: BrowserGuard) {
  const trusted = new Set<string>()
  /** İzin varsa null, yoksa modele dönecek metin. */
  return async (p: Page, read: Read, judge: (f: Facts) => Verdict, action: (name: string) => string, note = ''): Promise<string | null> => {
    if (guard.level() === 'full') return null
    const f = await read()
    const site = host(f.url)
    const top = host(p.url())
    const key = `${top} ${site}`
    const v = judge(f)
    if (guard.level() === 'auto' && (v === 'free' || (v === 'unknown' && trusted.has(key)))) return null
    const why = v === 'ask' ? 'Bu adım bir şey gönderebilir, değiştirebilir, silebilir ya da satın alabilir.'
      : v === 'unknown' ? 'Bu öğenin ne yaptığı sayfadan anlaşılmıyor. Onaylanırsa bu çalışmada aynı sitedeki benzer öğeler yeniden sorulmaz; gönderme, silme ve satın alma yine sorulur.'
        : ''
    const reason = [`Site: ${top}${site !== top ? ` (içindeki çerçeve: ${site})` : ''}.`, why, note].filter(Boolean).join(' ')
    if (!(await guard.ask(action(f.name || 'adı olmayan öğe'), reason))) return DENIED
    if (!same(f, await read())) return CHANGED
    if (v === 'unknown') trusted.add(key)
    return null
  }
}
