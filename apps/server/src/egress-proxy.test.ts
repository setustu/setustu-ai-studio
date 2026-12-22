import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import { test } from 'node:test'
import type { Browser } from 'playwright-core'
import { RemoteBrowsers } from './browser.ts'
import { egressProxy, vet } from './egress-proxy.ts'

const listen = (s: ReturnType<typeof createServer>) =>
  new Promise<number>((r) => s.listen(0, '127.0.0.1', () => r((s.address() as AddressInfo).port)))

const hosts: Record<string, string[]> = { 'baska.example': ['93.184.216.35'], 'acik.example': ['2606:4700::1111', '93.184.216.34'], 'ic.example': ['10.0.0.5'], 'karisik.example': ['93.184.216.34', '127.0.0.1'] }
const resolve = async (h: string) => hosts[h] ?? []

/** CONNECT yanıtının durum kodu. */
const tunnel = (port: number, target: string) => new Promise<number>((r, j) => {
  request({ host: '127.0.0.1', port, method: 'CONNECT', path: target })
    .on('connect', (res, s) => { s.destroy(); r(res.statusCode!) }).on('error', j).end()
})

test('çıkış: denetlenen IP kullanılır, özel ağa çözülen ad reddedilir', async () => {
  assert.equal(await vet('https://acik.example/', resolve), '93.184.216.34')
  for (const u of ['https://ic.example/', 'https://karisik.example/', 'http://127.0.0.1/', 'http://localhost/', 'http://[::ffff:127.0.0.1]/', 'http://setustu-studio:8787/'])
    await assert.rejects(vet(u, resolve), Error, u)
})

test('çıkış: tünel ve düz http açık adrese gider, iç adrese bağlantı açılmaz', async () => {
  const site = createServer((q, s) => s.end(`${q.headers.host} ${q.url}`))
  const sitePort = await listen(site)
  const dialed: string[] = []
  const proxy = egressProxy({ resolve, dial: (p, ip) => { dialed.push(`${ip}:${p}`); return connect(sitePort, '127.0.0.1') } })
  const port = await listen(proxy)
  try {
    assert.equal(await tunnel(port, 'acik.example:443'), 200)
    assert.equal(await tunnel(port, 'ic.example:443'), 403)
    assert.equal(await tunnel(port, '127.0.0.1:8787'), 403)
    const get = (path: string) => new Promise<[number, string]>((r, j) => {
      request({ host: '127.0.0.1', port, path }, (res) => { let b = ''; res.on('data', (c) => (b += c)).on('end', () => r([res.statusCode!, b])) }).on('error', j).end()
    })
    assert.deepEqual(await get('http://acik.example/a?b=1'), [200, 'acik.example /a?b=1'])
    assert.equal((await get('http://baska.example/'))[1], 'baska.example /')
    assert.equal((await get('http://ic.example/'))[0], 403)
    assert.deepEqual(dialed, ['93.184.216.34:443', '93.184.216.34:80', '93.184.216.35:80'])
  } finally {
    proxy.closeAllConnections(); proxy.close(); site.closeAllConnections(); site.close()
  }
})

test('tarayıcı başlatılamazsa sonraki istek yeniden dener', async () => {
  let n = 0
  const b = new RemoteBrowsers({ launch: async (): Promise<Browser> => { n++; throw new Error('kapalı') } })
  await assert.rejects(b.agentPage('a'), /kapalı/)
  await assert.rejects(b.agentPage('a'), /kapalı/)
  assert.equal(n, 2)
})

test('tarayıcı konteynerinin Playwright sürümü sunucudakiyle aynı', () => {
  const here = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
  const v = (JSON.parse(here('../node_modules/playwright-core/package.json')) as { version: string }).version
  assert.ok(here('../../../deploy/tarayici/Dockerfile').includes(`playwright-core@${v} `), `Dockerfile playwright-core@${v} olmalı`)
})
