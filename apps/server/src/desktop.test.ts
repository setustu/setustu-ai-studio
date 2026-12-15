import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Browser } from 'playwright-core'
import { DesktopBrowsers } from './desktop.ts'

// Sahte bağlantı: her sayfanın CDP hedef kimliği vardır; bağlantı sayısı sayılır.
function fake(targets: string[]) {
  let connects = 0
  const pages = targets.map((id) => ({ id, isClosed: () => false, once() {} }))
  const ctx = {
    pages: () => pages,
    newCDPSession: async (p: { id: string }) => ({
      send: async () => ({ targetInfo: { targetId: p.id } }),
      detach: async () => {},
    }),
  }
  const browser = { contexts: () => [ctx], on() {}, close: async () => {} }
  return { connect: async () => { connects++; return browser as unknown as Browser }, pages, connects: () => connects }
}

test('masaüstü: kayıt ve dinleyici olmadan hazır değil', () => {
  const d = new DesktopBrowsers({ connect: fake([]).connect })
  assert.equal(d.ready, false)
  d.register(30000)
  assert.equal(d.ready, false)
  const off = d.subscribe(() => {})
  assert.equal(d.ready, true)
  off()
  assert.equal(d.ready, false)
})

test('masaüstü: görünüm yoksa uygulamadan açması istenir, kimlik gelince sayfa döner', async () => {
  const f = fake(['AAAA1111', 'BBBB2222'])
  const d = new DesktopBrowsers({ connect: f.connect, waitMs: 1000 })
  d.register(30000)
  const asked: string[] = []
  d.subscribe((e) => { asked.push(e.sid); setTimeout(() => d.view(e.sid, 'BBBB2222'), 10) })
  const p = await d.agentPage('job-aaaa1111')
  assert.deepEqual(asked, ['job-aaaa1111'])
  assert.equal(p, f.pages[1])
  // Aynı nesne tekrar döner (öğe numaraları nesneye bağlı), yeniden bağlanılmaz.
  assert.equal(await d.agentPage('job-aaaa1111'), p)
  assert.equal(f.connects(), 1)
})

test('masaüstü: uygulama görünümü açmazsa süre dolunca hata verir', async () => {
  const d = new DesktopBrowsers({ connect: fake([]).connect, waitMs: 30 })
  d.register(30000)
  d.subscribe(() => {})
  await assert.rejects(d.agentPage('job-aaaa1111'), /açmadı/)
})

test('masaüstü: bağlı değilken ajan sayfası istenemez', async () => {
  const d = new DesktopBrowsers({ connect: fake([]).connect })
  await assert.rejects(d.agentPage('job-aaaa1111'), /bağlı değil/)
})
