// Docker sandbox: ağ kapalı, CPU/bellek/süre sınırlı, skill salt okunur, iş klasörü /work.
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { META_DIR } from './files.ts'
import type { CommandRun, SandboxResult, Sandbox, ScriptRun } from './tools.ts'

export interface DockerSandboxOptions {
  /** Betikleri çalıştıracak imaj; özetle sabitlenmesi önerilir. */
  image: string
  timeoutMs?: number
  memory?: string
  cpus?: string
  docker?: string
}

/** Çalışma ortamı yoksa ajana dönen açıklama. */
export const UNAVAILABLE = 'Bu ortamda betik ve komut çalıştırma kapalı (yalıtılmış çalışma ortamı kurulu değil). '
  + 'run_script ve run_command araçlarını bu işte yeniden deneme; işi betiksiz, kendi bilginle tamamla ve yanıtında bunu belirt.'

/** Ortak yalıtım: ağ yok, salt okunur kök, yetkisiz kullanıcı; sürüm kayıtları salt okunur. */
function baseArgs(o: DockerSandboxOptions, jobDir: string): string[] {
  return [
    // İmaj kendiliğinden indirilmez: yoksa hata verir (imajı bir kez bilerek çekin).
    'run', '--rm', '--pull', 'never', '--network', 'none',
    '--memory', o.memory ?? '512m', '--cpus', o.cpus ?? '1', '--pids-limit', '128',
    '--read-only', '--tmpfs', '/tmp:rw,size=64m',
    '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '--user', '65534:65534',
    '-v', `${jobDir}:/work:rw`,
    '-v', `${join(jobDir, META_DIR)}:/work/${META_DIR}:ro`,
    '-w', '/work',
  ]
}

export function dockerArgs(o: DockerSandboxOptions, r: ScriptRun): string[] {
  return [...baseArgs(o, r.jobDir), '-v', `${r.skillDir}:/skill:ro`, o.image, 'python3', `/skill/scripts/${r.script}`, ...r.args]
}

export function dockerExecArgs(o: DockerSandboxOptions, r: CommandRun): string[] {
  return [...baseArgs(o, r.jobDir), '-e', 'HOME=/tmp', o.image, 'sh', '-c', r.command]
}

function spawnRun(o: DockerSandboxOptions, args: string[], jobDir: string): Promise<SandboxResult> {
  mkdirSync(join(jobDir, META_DIR), { recursive: true })
  return new Promise((resolve, reject) => {
    const child = spawn(o.docker ?? 'docker', args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (b: Buffer) => { if (stdout.length < 200_000) stdout += b.toString() })
    child.stderr.on('data', (b: Buffer) => { if (stderr.length < 50_000) stderr += b.toString() })
    const timer = setTimeout(() => child.kill('SIGKILL'), o.timeoutMs ?? 60_000)
    child.on('error', (e) => {
      clearTimeout(timer)
      // Docker yoksa model sebebi anlasın ve aynı aracı tekrar tekrar denemesin.
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
        return resolve({ exitCode: 127, stdout: '', stderr: UNAVAILABLE })
      }
      reject(e)
    })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      const missing = /No such image/i.test(stderr)
        ? `\nKum havuzu imajı (${o.image}) bu makinede yok; betik çalıştırılamadı. Kullanıcı bir kez \`docker pull ${o.image}\` çalıştırmalı. `
          + 'Bu arada hesabı betiksiz, kendi bilginle yap ve bunu yanıtında belirt.'
        : ''
      resolve({ exitCode: code ?? (signal ? 137 : 1), stdout, stderr: signal ? `${stderr}\n(süre doldu, durduruldu)` : stderr + missing })
    })
  })
}

export function dockerSandbox(o: DockerSandboxOptions): Sandbox {
  return {
    run: (r) => spawnRun(o, dockerArgs(o, r), r.jobDir),
    exec: (r) => spawnRun(o, dockerExecArgs(o, r), r.jobDir),
  }
}
