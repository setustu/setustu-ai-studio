import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { evaluate, readBackupStatus, type BackupFile } from './backup-status.ts'

const NOW = Date.parse('2026-12-17T12:00:00Z')
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString()
const good = (o: Partial<BackupFile> = {}): BackupFile => ({
  lastRun: ago(8), ok: true, error: null, lastSuccess: ago(8), archive: 'studio-x.tar.gz', bytes: 4000, entries: 9, localCount: 3,
  drill: { ok: true, summary: 'İş: 1, olay: 5' },
  remote: { enabled: true, ok: true, target: 'gdrive:y', error: null, lastSuccess: ago(8), count: 3 },
  ...o,
})

test('yedek durumu: sağlıklı gece yedeği sorun üretmez', () => {
  const s = evaluate(good(), NOW)
  assert.equal(s.state, 'ok')
  assert.deepEqual(s.problems, [])
  assert.equal(s.drill, 'İş: 1, olay: 5')
})

test('yedek durumu: başarısız çalışma, eskiyen yedek, kapalı ya da eskiyen Drive kopyası sorundur', () => {
  assert.match(evaluate(good({ ok: false, error: 'Tatbikat geçmedi' }), NOW).problems[0]!, /Son yedek başarısız: Tatbikat geçmedi/)
  // Cron silinmiş ya da sunucu kapalı: kimse fark etmese de dosya eskir.
  assert.match(evaluate(good({ lastSuccess: ago(30), lastRun: ago(30) }), NOW).problems.join(), /30 saat önce/)
  assert.match(evaluate(good({ remote: { ...good().remote, enabled: false } }), NOW).problems.join(), /yalnız bu sunucuda/)
  assert.match(evaluate(good({ remote: { ...good().remote, ok: false, lastSuccess: ago(50) } }), NOW).problems.join(), /Drive'daki son doğrulanmış kopya 50 saat/)
  assert.match(evaluate(good({ lastSuccess: null }), NOW).problems.join(), /Hiç başarılı yedek yok/)
  for (const f of [good({ ok: false, error: 'x' }), good({ lastSuccess: ago(27) })]) assert.equal(evaluate(f, NOW).state, 'problem')
})

test('yedek durumu: dosya yolu yoksa kapalı, dosya yoksa ya da bozuksa sorun', async () => {
  assert.equal((await readBackupStatus(undefined, NOW)).state, 'off')
  const dir = mkdtempSync(join(tmpdir(), 'yedek-'))
  const missing = await readBackupStatus(join(dir, 'yok.json'), NOW)
  assert.equal(missing.state, 'problem')
  assert.match(missing.problems[0]!, /Henüz hiç yedek alınmadı/)
  writeFileSync(join(dir, 'bozuk.json'), '{yarım')
  assert.match((await readBackupStatus(join(dir, 'bozuk.json'), NOW)).problems[0]!, /bozuk/)
  writeFileSync(join(dir, 'iyi.json'), JSON.stringify(good()))
  assert.equal((await readBackupStatus(join(dir, 'iyi.json'), NOW)).state, 'ok')
})
