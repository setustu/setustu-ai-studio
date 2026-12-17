// İş silme, arama ve dosya ekleme.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChatMessage, ModelClient, Sandbox } from '@setustu/agent'
import type { Registry } from '@setustu/skills'
import { asText, createApp, pdftotext, safeName, sniff } from './app.ts'
import { AuthStore, COOKIE } from './auth.ts'
import { filePersistence } from './file-persistence.ts'
import { ProjectStore } from './projects.ts'

const registry: Registry = { list: () => [], get: () => undefined, body: async () => '' }
const sandbox: Sandbox = { run: async () => ({ exitCode: 0, stdout: '', stderr: '' }) }

async function setup(extra: { backupStatusFile?: string } = {}) {
  const seen: ChatMessage[][] = []
  const asked: (string | undefined)[] = []
  const model: ModelClient = { async chat({ messages, model: name }) { seen.push(messages); asked.push(name); return { content: 'Tamam', toolCalls: [], promptTokens: 1, completionTokens: 1, costUsd: null } } }
  const store = AuthStore.memory()
  await store.setUser('yonetici@ornek.test', 'gizli-parola-1234')
  await store.setUser('uye@ornek.test', 'gizli-parola-5678')
  const jobsDir = await mkdtemp(join(tmpdir(), 'jobs-'))
  const persistence = await filePersistence(await mkdtemp(join(tmpdir(), 'state-')))
  const { app } = createApp({ registry, model, sandbox, persistence, projects: ProjectStore.memory(), jobsDir, allowedOrigins: [], auth: { store },
    pdfText: async (data: Buffer) => (data.includes('BOS') ? '  ' : 'Fatura toplamı 1.250 TL'), ...extra })
  const cookie = async (email: string, password: string) => {
    const r = await app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })
    return `${COOKIE}=${/studio_oturum=([^;]+)/.exec(r.headers.get('set-cookie') ?? '')![1]}`
  }
  const a = await cookie('yonetici@ornek.test', 'gizli-parola-1234')
  const b = await cookie('uye@ornek.test', 'gizli-parola-5678')
  const req = (who: string, path: string, init: RequestInit = {}) =>
    app.request(path, { ...init, headers: { ...(typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}), cookie: who } })
  const create = async (who: string, body: Record<string, unknown>) => (await (await req(who, '/api/jobs', { method: 'POST', body: JSON.stringify({ tier: 'e', ...body }) })).json()) as { id: string }
  const settle = () => new Promise((r) => setTimeout(r, 80))
  const upload = (who: string, name: string, content: string | Uint8Array<ArrayBuffer>) => {
    const fd = new FormData()
    fd.append('file', new File([content], name))
    return req(who, '/api/uploads', { method: 'POST', body: fd })
  }
  return { a, b, req, create, settle, upload, jobsDir, persistence, seen, asked }
}

test('iş silme: sahibi siler, konuşma ve dosyalar gider; başkası silemez', async () => {
  const { a, b, req, create, settle, jobsDir, persistence } = await setup()
  const job = await create(a, { task: 'silinecek iş', mode: 'chat' })
  await settle()
  assert.equal((await req(b, `/api/jobs/${job.id}`, { method: 'DELETE' })).status, 404)
  assert.ok(await persistence.loadJob(job.id))
  assert.equal((await req(a, `/api/jobs/${job.id}`, { method: 'DELETE' })).status, 200)
  assert.equal((await req(a, `/api/jobs/${job.id}`)).status, 404)
  assert.deepEqual(await (await req(a, '/api/jobs')).json(), [])
  assert.equal(await persistence.loadJob(job.id), undefined)
  assert.equal(existsSync(join(jobsDir, job.id)), false)
})

test('iş arama: başlıkta Türkçe harf ve büyük/küçük farkı gözetmeden; yalnız kendi işleri', async () => {
  const { a, b, req, create, settle } = await setup()
  await create(a, { task: 'İstanbul şubesi satış raporu', mode: 'chat' })
  await create(a, { task: 'Logo tasarımı', mode: 'chat' })
  await create(b, { task: 'İstanbul toplantısı', mode: 'chat' })
  await settle()
  const find = async (who: string, q: string) => ((await (await req(who, `/api/jobs?q=${encodeURIComponent(q)}`)).json()) as { task: string }[]).map((j) => j.task)
  assert.deepEqual(await find(a, 'istanbul'), ['İstanbul şubesi satış raporu'])
  assert.deepEqual(await find(a, 'SATIS'), ['İstanbul şubesi satış raporu'])
  assert.deepEqual(await find(b, 'istanbul'), ['İstanbul toplantısı'])
  assert.deepEqual(await find(a, 'yok-boyle-bir-sey'), [])
})

test('dosya ekleme: metin eki iş klasörüne yazılır, sohbette mesaja gömülür; tanınmayan ikili dosya reddedilir', async () => {
  const { a, b, req, create, settle, upload, jobsDir, seen } = await setup()
  assert.equal((await upload(a, 'arsiv.zip', new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0xff]))).status, 415)
  const up = (await (await upload(a, '../../veri.csv', 'ad,adet\nçay,3\n')).json()) as { id: string; name: string }
  assert.equal(up.name, 'veri.csv')
  // Başkasının eki kullanılamaz.
  assert.equal((await req(b, '/api/jobs', { method: 'POST', body: JSON.stringify({ task: 'x', tier: 'e', mode: 'chat', attachments: [up.id] }) })).status, 400)
  const job = await create(a, { task: 'Tabloyu özetle', mode: 'chat', attachments: [up.id] })
  await settle()
  assert.ok(existsSync(join(jobsDir, job.id, 'ekler', 'veri.csv')))
  const asked = seen.at(-1)!.filter((m) => m.role === 'user').at(-1)!
  assert.ok(asked.content?.includes('Tabloyu özetle') && asked.content.includes('çay,3'))
  // Ek bir kez kullanılır.
  assert.equal((await req(a, '/api/jobs', { method: 'POST', body: JSON.stringify({ task: 'x', tier: 'e', mode: 'chat', attachments: [up.id] }) })).status, 400)
  const events = await (await req(a, `/api/jobs/${job.id}/events`)).text()
  assert.match(events, /"attachments":\["ekler\/veri.csv"\]/)
})

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64')

test('görsel eki: modele görsel olarak gider, iş klasörüne yazılır; sınır aşan görsel 413', async () => {
  const { a, req, create, settle, upload, jobsDir, seen } = await setup()
  const big = new Uint8Array(3_750_001); big.set(PNG)
  assert.equal((await upload(a, 'buyuk.png', big)).status, 413)
  const up = (await (await upload(a, 'ekran.png', new Uint8Array(PNG))).json()) as { id: string }
  const job = await create(a, { task: 'Bu ekranda ne var?', mode: 'chat', attachments: [up.id] })
  await settle()
  assert.ok(existsSync(join(jobsDir, job.id, 'ekler', 'ekran.png')))
  const asked = seen.at(-1)!.filter((m) => m.role === 'user').at(-1)! as { content: string; images?: { name: string; mime: string; data: string }[] }
  assert.deepEqual(asked.images, [{ name: 'ekler/ekran.png', mime: 'image/png', data: PNG.toString('base64') }])
  assert.match(asked.content, /Ekli görseller bu mesajda: ekler\/ekran\.png/)
  // Sonraki mesajda yeni görsel de aynı yoldan gider.
  const up2 = (await (await upload(a, 'ikinci.png', new Uint8Array(PNG))).json()) as { id: string }
  await req(a, `/api/jobs/${job.id}/messages`, { method: 'POST', body: JSON.stringify({ content: 'Peki bu?', attachments: [up2.id] }) })
  await settle()
  const next = seen.at(-1)!.filter((m) => m.role === 'user').at(-1)! as { images?: { name: string }[] }
  assert.deepEqual(next.images?.map((i) => i.name), ['ekler/ikinci.png'])
})

test('PDF eki: metni çıkarılır, .txt kopyası yazılır, sohbette mesaja gömülür; metinsiz PDF 422', async () => {
  const { a, create, settle, upload, jobsDir, seen } = await setup()
  assert.equal((await upload(a, 'tarama.pdf', '%PDF-1.7 BOS')).status, 422)
  const up = (await (await upload(a, 'fatura.pdf', '%PDF-1.7 icerik')).json()) as { id: string }
  const job = await create(a, { task: 'Toplam ne?', mode: 'chat', attachments: [up.id] })
  await settle()
  assert.ok(existsSync(join(jobsDir, job.id, 'ekler', 'fatura.pdf')))
  assert.ok(existsSync(join(jobsDir, job.id, 'ekler', 'fatura.pdf.txt')))
  const asked = seen.at(-1)!.filter((m) => m.role === 'user').at(-1)!
  assert.ok(asked.content?.includes('Fatura toplamı 1.250 TL') && asked.content.includes('(PDF metni)'))
})

test('ek yardımcıları: güvenli ad ve metin denetimi', () => {
  assert.equal(safeName('..\\gizli/../a:b?.md'), 'ab.md')
  assert.equal(safeName('...'), 'ek.txt')
  assert.equal(asText(Buffer.from('﻿merhaba')), 'merhaba')
  assert.equal(asText(Buffer.from([0xff, 0xfe, 0x00])), null)
  assert.deepEqual(sniff(PNG), { kind: 'image', mime: 'image/png' })
  assert.deepEqual(sniff(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), { kind: 'image', mime: 'image/jpeg' })
  assert.deepEqual(sniff(Buffer.from('GIF89a....')), { kind: 'image', mime: 'image/gif' })
  assert.deepEqual(sniff(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')), { kind: 'image', mime: 'image/webp' })
  assert.deepEqual(sniff(Buffer.from('%PDF-1.4')), { kind: 'pdf' })
  assert.deepEqual(sniff(Buffer.from('düz metin')), { kind: 'text' })
})

test('yeniden adlandırma: başlık değişir, ilk mesaj (task) aynı kalır, aramada bulunur; başkası değiştiremez', async () => {
  const { a, b, req, create, settle, persistence } = await setup()
  const job = await create(a, { task: 'stok tablosunu özetle', mode: 'chat' })
  await settle()
  const patch = (who: string, body: unknown) => req(who, `/api/jobs/${job.id}`, { method: 'PATCH', body: JSON.stringify(body) })
  assert.equal((await patch(b, { title: 'Başkası' })).status, 404)
  assert.equal((await patch(a, { title: '   ' })).status, 400)
  assert.equal((await patch(a, {})).status, 400)
  const r = await patch(a, { title: '  Aralık stok özeti ' })
  assert.equal(r.status, 200)
  const j = await r.json() as { title: string; task: string }
  assert.equal(j.title, 'Aralık stok özeti')
  assert.equal(j.task, 'stok tablosunu özetle')
  await settle()
  assert.equal((await persistence.loadJob(job.id))?.title, 'Aralık stok özeti')
  const found = await (await req(a, '/api/jobs?q=aralik')).json() as { id: string }[]
  assert.deepEqual(found.map((x) => x.id), [job.id])
  assert.equal((await (await patch(a, { title: null })).json() as { title: null }).title, null)
})

test('iş başına model: açarken ve sonradan seçilir, model çağrısına gider; null katmana döner', async () => {
  const { a, req, create, settle, asked, persistence } = await setup()
  const job = await create(a, { task: 'merhaba', mode: 'chat', model: 'chatgpt' })
  await settle()
  assert.equal(asked.at(-1), 'chatgpt')
  assert.equal((await req(a, `/api/jobs/${job.id}`, { method: 'PATCH', body: JSON.stringify({ model: 'kötü model!' }) })).status, 400)
  assert.equal((await req(a, `/api/jobs/${job.id}`, { method: 'PATCH', body: JSON.stringify({ model: 'claude-opus' }) })).status, 200)
  await req(a, `/api/jobs/${job.id}/messages`, { method: 'POST', body: JSON.stringify({ content: 'devam' }) })
  await settle()
  assert.equal(asked.at(-1), 'claude-opus')
  assert.equal((await persistence.loadJob(job.id))?.model, 'claude-opus')
  await req(a, `/api/jobs/${job.id}`, { method: 'PATCH', body: JSON.stringify({ model: null, tier: 'g' }) })
  await req(a, `/api/jobs/${job.id}/messages`, { method: 'POST', body: JSON.stringify({ content: 'bir daha' }) })
  await settle()
  assert.equal(asked.at(-1), undefined)
  assert.equal((await persistence.loadJob(job.id))?.tier, 'g')
  assert.equal((await req(a, '/api/jobs', { method: 'POST', body: JSON.stringify({ task: 'x', model: '../x y' }) })).status, 400)
})

test('pdftotext: gerçek araçla metin çıkarır (araç kuruluysa)', { skip: !process.env.PATH?.split(':').some((p) => existsSync(join(p, 'pdftotext'))) }, async () => {
  // En küçük geçerli PDF: tek sayfa, "Merhaba PDF" yazısı.
  const body = 'BT /F1 24 Tf 72 700 Td (Merhaba PDF) Tj ET'
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objs.forEach((o, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n` })
  const xref = pdf.length
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  assert.match(await pdftotext(Buffer.from(pdf)), /Merhaba PDF/)
  await assert.rejects(pdftotext(Buffer.from('%PDF-bozuk')), /PDF okunamadı/)
})

test('yedek durumu ucu yalnız yöneticiye açık; yedek düzeni olmayan sunucuda kapalı', async () => {
  const { a, b, req } = await setup()
  const r = await req(a, '/api/backup-status')
  assert.equal(r.status, 200)
  assert.equal(((await r.json()) as { state: string }).state, 'off')
  assert.equal((await req(b, '/api/backup-status')).status, 403)
})

test('şifreli yedek indirme: yönetici alır (sha256 başlığıyla), üye alamaz, yol içeren ad reddedilir', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'yedek-'))
  const statusFile = join(dir, 'backup-status.json')
  await mkdir(join(dir, 'yedek'))
  const name = 'studio-20261217-034000.tar.gz.age'
  const body = Buffer.from('age-encryption.org/v1 sahte şifreli içerik')
  await writeFile(join(dir, 'yedek', name), body)
  await writeFile(join(dir, 'yedek', 'son.json'), JSON.stringify({ name, createdAt: '2026-12-17T03:40:00Z', bytes: body.length, sha256: 'abc' }))
  const { a, b, req } = await setup({ backupStatusFile: statusFile })
  const r = await req(a, '/api/backups/latest')
  assert.equal(r.status, 200)
  assert.match(r.headers.get('content-disposition') ?? '', new RegExp(name.replace(/\./g, '\\.')))
  assert.equal(r.headers.get('x-backup-sha256'), 'abc')
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), body)
  assert.equal((await req(b, '/api/backups/latest')).status, 403)
  const st = (await (await req(a, '/api/backup-status')).json()) as { download: { name: string; bytes: number } | null }
  assert.deepEqual([st.download?.name, st.download?.bytes], [name, body.length])
  // son.json başka bir dosyayı göstermeye çalışırsa hiçbir şey verilmez.
  await writeFile(join(dir, 'yedek', 'son.json'), JSON.stringify({ name: '../backup-status.json', createdAt: '', bytes: 1, sha256: '' }))
  assert.equal((await req(a, '/api/backups/latest')).status, 404)
})
