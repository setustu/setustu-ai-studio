// Yerel çalışma alanında skill betiği çalıştırma ve mağaza gönderim kapısı. Betik kullanıcının klasöründeki
// .setustu/betikler/ altına yazılır ve oradan çalışır; masaüstü uygulamasının yazma ve komut işlemleri yeter.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Tool } from '@setustu/agent'
import type { Registry } from '@setustu/skills'
import type { CommandResult, LocalWorkspaces } from './workspaces.ts'

export const SCRIPT_DIR = '.setustu/betikler'
const SCAN = { skill: 'store-compliance', script: 'store_scan.py' }

export interface ScriptHost {
  ws: LocalWorkspaces
  workspace: string
  /** Bilgisayarın sistemi (darwin, win32, linux). */
  platform: string
  registry: Registry
  signal?: AbortSignal
}

const quote = (platform: string, s: string): string =>
  platform === 'win32' ? `'${s.replaceAll("'", "''")}'` : `'${s.replaceAll("'", `'\\''`)}'`

/** -I: projedeki aynı adlı Python dosyaları betiğe karışmasın. */
export function scriptCommand(platform: string, path: string, args: string[]): string {
  const tail = ['-I', '-X', 'utf8', path, ...args].map((a) => quote(platform, a)).join(' ')
  if (platform !== 'win32') return `python3 ${tail}`
  return `if (Get-Command py -ErrorAction SilentlyContinue) { py -3 ${tail} } else { python ${tail} }; exit $LASTEXITCODE`
}

export async function runLocalScript(h: ScriptHost, skillName: string, script: string, args: string[]): Promise<CommandResult> {
  const skill = h.registry.get(skillName)
  if (!skill) throw new Error(`Bilinmeyen skill: ${skillName}`)
  if (!/^[\w-][\w.-]*\.py$/.test(script)) throw new Error(`Geçersiz betik adı: ${script}`)
  const content = await readFile(join(skill.dir, 'scripts', script), 'utf8').catch(() => { throw new Error(`Betik bulunamadı: ${skillName}/${script}`) })
  const put = async (path: string, text: string) => {
    // Aynı içerik yeniden yazılmaz: her yazma masaüstünde bir yedek bırakır.
    const now = await h.ws.call(h.workspace, 'read', { path }, undefined, h.signal).catch(() => null)
    if (now !== text) await h.ws.call(h.workspace, 'write', { path, content: text }, undefined, h.signal)
  }
  await put(`${SCRIPT_DIR}/.gitignore`, '*\n')
  const path = `${SCRIPT_DIR}/${skill.name}/${script}`
  await put(path, content)
  const command = scriptCommand(h.platform, path, args.map((a) => a.replace(/^\/work(?=\/|$)/, '.')))
  return await h.ws.call(h.workspace, 'exec', { command, timeoutMs: 120_000 }, 130_000, h.signal) as CommandResult
}

/** Yerel çalışma alanının run_script aracı. */
export function localScriptTool(h: ScriptHost, onCommand?: (r: CommandResult & { command: string }) => void): Tool {
  return {
    name: 'run_script',
    description: 'Bir skill\'in scripts/ klasöründeki Python betiğini kullanıcının bilgisayarında, çalışma alanı klasöründe çalıştırır (Python 3 gerekir). '
      + 'Yolları köke göre göreli ver; projenin kendisi için "." yaz.',
    parameters: {
      type: 'object',
      properties: {
        skill: { type: 'string' },
        script: { type: 'string', description: 'scripts/ altındaki dosya adı, ör. store_scan.py' },
        args: { type: 'array', items: { type: 'string' } },
      },
      required: ['skill', 'script'],
    },
    needsApproval: true,
    run: async (i) => {
      const [skill, script] = [String(i.skill ?? ''), String(i.script ?? '')]
      const args = Array.isArray(i.args) ? i.args.map(String) : []
      const r = await runLocalScript(h, skill, script, args)
      onCommand?.({ ...r, command: `${skill}/${script} ${args.join(' ')}`.trim() })
      return `çıkış kodu: ${r.exitCode}\n--- stdout ---\n${r.stdout.slice(0, 20_000)}\n--- stderr ---\n${r.stderr.slice(0, 5_000)}`
    },
  }
}

export interface Submission { store: 'appstore' | 'play' | 'both'; channel: 'test' | 'production'; dir: string }

/**
 * Komut mağazaya uygulama yüklüyor mu? Kanalı belli olmayan yükleme üretim sayılır.
 * Kendi betiğinin (ör. ./yayinla.sh) içinden yapılan yükleme görülemez.
 */
export function storeSubmission(command: string): Submission | null {
  const c = command.toLowerCase()
  const lane = /\bfastlane\b([^;&|\n]*)/.exec(c)?.[1]
  const apple = /\b(?:altool|itmstransporter)\b/.test(c) && /upload/.test(c)
  const eas = /\beas(?:-cli)?(?:@\S+)?\s+(?:submit|build\b[^;&|\n]*--auto-submit)([^;&|\n]*)/.exec(c)
  const gradle = /\bgradlew?(?:\.bat)?\b[^;&|\n]*\s:?(?:[\w-]+:)*(?:publish|promote|upload)\w*(?:bundle|apk|artifact|apps|release)\b/.exec(c)
  const fast = lane !== undefined && /\b(?:deliver|release|appstore|app_store|supply|production|store|submit|publish|deploy|pilot|beta|testflight|internal|alpha|upload_to_\w+)\b/.test(lane)
  if (!apple && !eas && !gradle && !fast) return null
  const text = lane ?? c
  const ios = apple || (eas ? /(?:-p|--platform)[ =]ios\b/.test(c) : /\b(?:ios|deliver|pilot|testflight|upload_to_app_store|upload_to_testflight)\b/.test(text))
  const android = !!gradle || (eas ? /(?:-p|--platform)[ =]android\b/.test(c) : /\b(?:android|supply|upload_to_play_store)\b/.test(text))
  // App Store'da yükleme TestFlight'a düşer; incelemeye gönderme ayrı bir adımdır.
  const test = (apple || (!!eas && ios) || /\b(?:pilot|beta|testflight|internal|alpha|upload_to_testflight)\b/.test(c)) && !/submit_for_review|\bproduction\b|\bdeliver\b/.test(c)
  const cd = /^\s*cd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&]+))\s*(?:&&|;)/.exec(command)
  return { store: ios === android ? 'both' : ios ? 'appstore' : 'play', channel: test ? 'test' : 'production', dir: cd?.[1] ?? cd?.[2] ?? cd?.[3] ?? '.' }
}

/** Onay kutusunda gösterilecek ek açıklama. */
export function submissionNote(command: string): string {
  const s = storeSubmission(command)
  if (!s) return ''
  return s.channel === 'test'
    ? ' Mağaza test kanalına yükleme: onaylarsan önce mağaza taraması çalışır, engel varsa komut çalışmaz.'
    : ' Mağazaya gönderim: onaylarsan önce mağaza taraması çalışır; engel ya da eksik elle kontrol varsa komut çalışmaz. Elle kontrol kayıtlarını (.setustu/store-readiness.json) senin doğruladığın kabul edilir.'
}

/**
 * Mağazaya yükleyen komuttan hemen önce taramayı sunucu çalıştırır; modelin "taradım" demesine güvenilmez.
 * Test kanalı için engel olmaması, üretim için elle kontrollerin de tamam olması gerekir.
 */
export function withStoreGate(tool: Tool, h: ScriptHost): Tool {
  return {
    ...tool,
    run: async (i) => {
      const s = storeSubmission(String(i.command ?? ''))
      if (!s) return tool.run(i)
      let r: CommandResult
      try { r = await runLocalScript(h, SCAN.skill, SCAN.script, [s.dir, '--store', s.store]) }
      catch (e) { throw new Error(`Mağaza taraması çalıştırılamadı, komut çalıştırılmadı: ${(e as Error).message}`) }
      if (r.exitCode === 0 || (r.exitCode === 3 && s.channel === 'test')) return tool.run(i)
      const why = r.exitCode === 1 ? 'engel var' : r.exitCode === 3 ? 'elle kontroller tamam değil' : 'tarama sonuç vermedi'
      throw new Error(`Komut çalıştırılmadı, mağaza taramasında ${why}. Aynı işi başka komutla deneme; store-compliance skill'iyle düzelt.\n${(r.stdout || r.stderr).slice(0, 8_000)}`)
    },
  }
}
