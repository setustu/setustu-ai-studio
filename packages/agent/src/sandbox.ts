// Docker sandbox: ağ kapalı, CPU/bellek/süre sınırlı, skill salt okunur, iş klasörü /work.
import { spawn } from 'node:child_process'
import type { Sandbox, ScriptRun } from './tools.ts'

export interface DockerSandboxOptions {
  /** Betikleri çalıştıracak imaj; özetle sabitlenmesi önerilir. */
  image: string
  timeoutMs?: number
  memory?: string
  cpus?: string
  docker?: string
}

export function dockerArgs(o: DockerSandboxOptions, r: ScriptRun): string[] {
  return [
    'run', '--rm', '--network', 'none',
    '--memory', o.memory ?? '512m', '--cpus', o.cpus ?? '1', '--pids-limit', '128',
    '--read-only', '--tmpfs', '/tmp:rw,size=64m',
    '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '--user', '65534:65534',
    '-v', `${r.skillDir}:/skill:ro`,
    '-v', `${r.jobDir}:/work:rw`,
    '-w', '/work',
    o.image, 'python3', `/skill/scripts/${r.script}`, ...r.args,
  ]
}

export function dockerSandbox(o: DockerSandboxOptions): Sandbox {
  return {
    run: (r) =>
      new Promise((resolve, reject) => {
        const child = spawn(o.docker ?? 'docker', dockerArgs(o, r), { stdio: ['ignore', 'pipe', 'pipe'] })
        let stdout = ''
        let stderr = ''
        child.stdout.on('data', (b: Buffer) => { if (stdout.length < 200_000) stdout += b.toString() })
        child.stderr.on('data', (b: Buffer) => { if (stderr.length < 50_000) stderr += b.toString() })
        const timer = setTimeout(() => child.kill('SIGKILL'), o.timeoutMs ?? 60_000)
        child.on('error', (e) => { clearTimeout(timer); reject(e) })
        child.on('close', (code, signal) => {
          clearTimeout(timer)
          resolve({ exitCode: code ?? (signal ? 137 : 1), stdout, stderr: signal ? `${stderr}\n(süre doldu, durduruldu)` : stderr })
        })
      }),
  }
}
