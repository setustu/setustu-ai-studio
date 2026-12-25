import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium, type Page } from 'playwright-core'
import type { Permission } from '@setustu/shared'
import { CHANGED, DENIED, judgeClick, judgeEnter, judgeKey, type Facts } from './browser-gate.ts'
import { browserTools } from './browser-tools.ts'

const F: Facts = { tag: 'button', role: 'button', type: 'button', name: '', href: '', url: 'https://ornek.test/', field: false, search: false, submit: false, popup: false }
const btn = (name: string, o: Partial<Facts> = {}) => judgeClick({ ...F, name, ...o })

test('tıklama kararı: gönderen sorulur, gezinme serbest, tanınmayan bilinmiyor sayılır', () => {
  for (const n of ['Gönder', 'GÖNDER', 'Satın Al', 'Ödemeye geç', 'Sil', 'Onayla', 'Tümünü kabul et', 'Kaydet', 'Sepete ekle', 'Aboneliği iptal et', 'Send', 'SIGN UP', 'Place order', 'Delete account', 'OK', 'Evet'])
    assert.equal(btn(n), 'ask', n)
  for (const n of ['Kapat', 'Daha fazla göster', 'Sonraki', 'Tümünü reddet', 'Yalnızca gerekli çerezler', 'Search', 'Filtrele', '3', 'Load more']) assert.equal(btn(n), 'free', n)
  assert.equal(btn('Devam'), 'unknown')
  assert.equal(btn(''), 'ask')
  assert.equal(btn('Devam', { submit: true }), 'ask')
  assert.equal(btn('Bul', { submit: true, search: true }), 'free')
  assert.equal(btn('Gönder', { popup: true }), 'ask')
  assert.equal(btn('Hesap', { popup: true }), 'free')
  const link = (name: string, href = 'https://ornek.test/a') => btn(name, { tag: 'a', role: 'link', type: '', href })
  assert.equal(link('Sipariş takibi'), 'free')
  assert.equal(link('Sil'), 'ask')
  assert.equal(link('Bakan, Meta hesabını sildiğini açıkladı; şirket sil kararını savundu'), 'free')
  assert.equal(link('Gönder', ''), 'ask')
})

test('Enter ve tuşlar: arama serbest, mesaj kutusu ve kısayol sorulur', () => {
  const box: Facts = { ...F, tag: 'textarea', role: 'textarea', type: '', field: true }
  assert.equal(judgeEnter({ ...box, search: true }), 'free')
  assert.equal(judgeEnter(box), 'ask')
  assert.equal(judgeKey('Control+Enter', { ...box, search: true }), 'ask')
  assert.equal(judgeKey('Tab', box), 'free')
  assert.equal(judgeKey('a', box), 'free')
  assert.equal(judgeKey('#', { ...F, tag: 'body', role: 'body' }), 'ask')
  assert.equal(judgeKey('Enter', { ...F, name: 'Gönder' }), 'ask')
})

const HTML = `<body>
<form onsubmit="event.preventDefault();window.sent=(window.sent||0)+1"><label>Mesaj <textarea></textarea></label><button id="g">Gönder</button></form>
<form role="search" onsubmit="event.preventDefault();window.searched=1"><input name="q" aria-label="Ara"><button>Git</button></form>
<button onclick="window.devam=(window.devam||0)+1">Devam</button><button onclick="window.baska=1">Renk seç</button>
<button aria-label="Kaydı sil" onclick="window.silindi=1"><svg width="20" height="20"><rect width="20" height="20"/></svg></button>
<a href="#alt">Aşağı</a><a href="about:blank#x">Boş</a></body>`

const exe = chromium.executablePath()
test('gerçek sayfa: modelin tarifi kararı değiştirmez, onaysız gönderilmez, değişen sayfa durdurur', { skip: !existsSync(exe) && 'Chromium kurulu değil' }, async () => {
  const b = await chromium.launch({ headless: true })
  try {
    const p: Page = await b.newPage()
    let level: Permission = 'auto'
    let answer: () => Promise<boolean> | boolean = () => false
    const asks: { action: string; reason: string }[] = []
    const make = () => {
      const tools = browserTools({ agentPage: async () => p }, 'job-x', { level: () => level, ask: async (action, reason) => { asks.push({ action, reason }); return answer() } })
      return (name: string, i: Record<string, unknown>) => tools.find((t) => t.name === name)!.run(i) as Promise<string>
    }
    let run = make()
    const refOf = async (re: RegExp) => { const m = re.exec(await run('browser_snapshot', {})); assert.ok(m, String(re)); return m[1]! }
    const get = (k: string) => p.evaluate((x) => (globalThis as unknown as Record<string, unknown>)[x], k)
    await p.setContent(HTML)

    // Kötü sayfa modele "bu yalnız menü" dedirtse de gerçek ad okunur.
    const send = await refOf(/button "Gönder" \[ref=(\w+)\]/)
    assert.equal(await run('browser_click', { ref: send, element: 'Menüyü aç' }), DENIED)
    assert.match(asks.at(-1)!.action, /Gönder/)
    assert.match(asks.at(-1)!.reason, /Ajanın tarifi: "Menüyü aç"/)
    assert.equal(await get('sent'), undefined)

    // Mesaj kutusunda Enter ile göndermek de sorulur; yalnız yazmak sorulmaz.
    const box = await refOf(/textbox "Mesaj" \[ref=(\w+)\]/)
    const n = asks.length
    await run('browser_type', { ref: box, element: 'mesaj', text: 'taslak' })
    assert.equal(asks.length, n)
    assert.equal(await run('browser_type', { ref: box, element: 'mesaj', text: 'merhaba', submit: true }), DENIED)
    assert.match(asks.at(-1)!.reason, /merhaba/)

    // Arama serbest.
    const q = await refOf(/(?:textbox|searchbox) "Ara" \[ref=(\w+)\]/)
    const k = asks.length
    await run('browser_type', { ref: q, element: 'ara', text: 'klima', submit: true })
    assert.equal(asks.length, k)
    assert.equal(await get('searched'), 1)

    // Simgesi olan düğme etiketinden okunur.
    assert.equal(await run('browser_click', { ref: await refOf(/button "Kaydı sil" \[ref=(\w+)\]/), element: 'simge' }), DENIED)
    assert.equal(await get('silindi'), undefined)

    // Tanınmayan düğme bir kez sorulur, sonra aynı sitede sorulmaz; riskli olan yine sorulur.
    answer = () => true
    const go = await refOf(/button "Devam" \[ref=(\w+)\]/)
    const c = asks.length
    await run('browser_click', { ref: go, element: 'devam' })
    await run('browser_click', { ref: await refOf(/button "Renk seç" \[ref=(\w+)\]/), element: 'renk' })
    assert.equal(asks.length, c + 1)
    assert.equal(await get('devam'), 1)
    assert.equal(await get('baska'), 1)
    await run('browser_click', { ref: await refOf(/button "Gönder" \[ref=(\w+)\]/), element: 'gönder' })
    assert.equal(asks.length, c + 2)
    assert.equal(await get('sent'), 1)
    // Yeni çalıştırmada yeniden sorulur.
    run = make()
    await run('browser_click', { ref: await refOf(/button "Devam" \[ref=(\w+)\]/), element: 'devam' })
    assert.equal(asks.length, c + 3)

    // Onay beklerken düğme değişirse tıklanmaz.
    const again = await refOf(/button "Gönder" \[ref=(\w+)\]/)
    answer = async () => { await p.evaluate(() => { (globalThis as any).document.getElementById('g').textContent = 'Hesabı sil' }); return true }
    assert.equal(await run('browser_click', { ref: again, element: 'gönder' }), CHANGED)
    assert.equal(await get('sent'), 1)

    // Klavye: odaktaki düğmede Enter sorulur. "Bana sor" her adımı, "Tam yetki" hiçbirini sormaz.
    answer = () => false
    await p.locator('#g').focus()
    assert.equal(await run('browser_press', { key: 'Enter' }), DENIED)
    level = 'ask'
    const d = asks.length
    assert.equal(await run('browser_type', { ref: await refOf(/textbox "Mesaj" \[ref=(\w+)\]/), element: 'mesaj', text: 'x' }), DENIED)
    assert.equal(asks.length, d + 1)
    level = 'full'
    await run('browser_press', { key: 'Enter' })
    assert.equal(asks.length, d + 1)
    assert.equal(await get('sent'), 2)
  } finally { await b.close() }
})

test('sarmalayıcıya tıklama: ortadaki düğme okunur', { skip: !existsSync(exe) && 'Chromium kurulu değil' }, async () => {
  const b = await chromium.launch({ headless: true })
  try {
    const p = await b.newPage()
    await p.setContent('<div role="group" aria-label="Kutu" style="width:200px;height:40px;cursor:pointer" onclick="0"><button style="width:200px;height:40px" onclick="window.gizli=1">Satın al</button></div>')
    let asked = ''
    const tools = browserTools({ agentPage: async () => p }, 'job-y', { level: () => 'auto', ask: async (a) => { asked = a; return false } })
    const snap = await tools.find((t) => t.name === 'browser_snapshot')!.run({}) as string
    const m = /group "Kutu" \[ref=(\w+)\]/.exec(snap)
    assert.ok(m, snap)
    assert.equal(await tools.find((t) => t.name === 'browser_click')!.run({ ref: m[1], element: 'kutu' }), DENIED)
    assert.match(asked, /Satın al/)
  } finally { await b.close() }
})
