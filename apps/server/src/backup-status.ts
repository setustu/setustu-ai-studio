// Gecelik yedeğin durumu: deploy/backup.sh her çalışmada veri birimine backup-status.json yazar.
// Uygulama bu dosyayı okuyup yöneticiye sorun varsa uyarı gösterir. Gece çalışması hiç olmazsa
// (cron silinmiş, sunucu kapalı) dosya eskir; bu da sorun sayılır, kimsenin log okuması gerekmez.
import { readFile } from 'node:fs/promises'

/** Son başarılı yedekten bu kadar süre geçerse uyarı (gecelik + 2 saat pay). */
export const STALE_MS = 26 * 60 * 60 * 1000

export interface BackupFile {
  lastRun: string
  ok: boolean
  error: string | null
  lastSuccess: string | null
  archive: string | null
  bytes: number
  entries: number
  localCount: number
  drill: { ok: boolean; summary: string | null }
  remote: { enabled: boolean; ok: boolean; target: string | null; error: string | null; lastSuccess: string | null; count: number }
}

export interface BackupStatus {
  /** off: bu sunucuda yedek düzeni yok (yerel geliştirme). */
  state: 'ok' | 'problem' | 'off'
  problems: string[]
  lastRun: string | null
  lastSuccess: string | null
  archive: string | null
  bytes: number
  localCount: number
  drill: string | null
  remote: { enabled: boolean; target: string | null; lastSuccess: string | null; count: number }
}

const hoursAgo = (iso: string, now: number) => Math.round((now - Date.parse(iso)) / 3_600_000)

/** Dosya içeriğinden durumu ve okunur sorun listesini çıkarır. */
export function evaluate(f: BackupFile | null, now = Date.now()): Omit<BackupStatus, 'state'> & { state: 'ok' | 'problem' } {
  if (!f) {
    return {
      state: 'problem', problems: ['Henüz hiç yedek alınmadı. Sunucuda gecelik yedek çalışmıyor olabilir.'],
      lastRun: null, lastSuccess: null, archive: null, bytes: 0, localCount: 0, drill: null,
      remote: { enabled: false, target: null, lastSuccess: null, count: 0 },
    }
  }
  const problems: string[] = []
  if (!f.ok && f.error) problems.push(`Son yedek başarısız: ${f.error}`)
  if (!f.lastSuccess) problems.push('Hiç başarılı yedek yok.')
  else if (now - Date.parse(f.lastSuccess) > STALE_MS) problems.push(`Son başarılı yedek ${hoursAgo(f.lastSuccess, now)} saat önce alındı.`)
  if (!f.remote.enabled) problems.push('Yedekler yalnız bu sunucuda; sunucu dışı (Drive) kopya kapalı.')
  else if (!f.remote.lastSuccess) problems.push('Drive\'a hiç doğrulanmış kopya gitmedi.')
  else if (now - Date.parse(f.remote.lastSuccess) > STALE_MS) problems.push(`Drive'daki son doğrulanmış kopya ${hoursAgo(f.remote.lastSuccess, now)} saat önce.`)
  return {
    state: problems.length ? 'problem' : 'ok', problems,
    lastRun: f.lastRun, lastSuccess: f.lastSuccess, archive: f.archive, bytes: f.bytes, localCount: f.localCount,
    drill: f.drill.ok ? f.drill.summary : null,
    remote: { enabled: f.remote.enabled, target: f.remote.target, lastSuccess: f.remote.lastSuccess, count: f.remote.count },
  }
}

/** Dosya yolu verilmediyse (yerel geliştirme) 'off'. Bozuk dosya, yokmuş gibi sorun sayılır. */
export async function readBackupStatus(file: string | undefined, now = Date.now()): Promise<BackupStatus> {
  if (!file) {
    return { state: 'off', problems: [], lastRun: null, lastSuccess: null, archive: null, bytes: 0, localCount: 0, drill: null, remote: { enabled: false, target: null, lastSuccess: null, count: 0 } }
  }
  const raw = await readFile(file, 'utf8').catch(() => null)
  let parsed: BackupFile | null = null
  try { parsed = raw ? (JSON.parse(raw) as BackupFile) : null } catch { parsed = null }
  if (raw && !parsed) return { ...evaluate(null, now), problems: ['Yedek durum dosyası okunamadı (bozuk).'] }
  return evaluate(parsed, now)
}
