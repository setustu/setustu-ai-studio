// setustu: Setüstü AI Studio'yu terminalden kullanır. Ajan, skill'ler ve modeller sunucuda çalışır;
// bu komut iş açar, yanıtı akıtır, onayları sorar ve isteğe bağlı olarak bu bilgisayarın klasörlerini
// ve Ollama modellerini sunucuya bağlar.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline/promises'
import { parseArgs } from 'node:util'
import { configDir, ConfigFile } from './config.ts'
import * as cmd from './commands.ts'

declare const __CLI_VERSION__: string | undefined
const VERSION = typeof __CLI_VERSION__ === 'string' ? __CLI_VERSION__ : 'geliştirme'

export const HELP = `setustu ${VERSION} · Setüstü AI Studio komut satırı

Kullanım:
  setustu giris [--sunucu <adres>]     Tarayıcıda onaylanan kodla giriş
  setustu cikis                        Bu bilgisayardaki anahtarı sil
  setustu kim                          Giriş yapılan hesap

  setustu "<görev>"                    İş aç, yanıtı akıt (stdin için: -)
    --sohbet                           Sohbet modu (araç kullanmadan yanıt)
    --katman e|d|g                     Ekonomik, dengeli (varsayılan) ya da güçlü
    --model <ad>                       Belirli model (setustu modeller)
    --skill <ad>                       Kullanılacak skill
    --proje <kimlik>                   Projeye bağla
    --burada                           Geçerli klasörde çalış (köprü komut süresince açık)
    --alan <ad|kimlik>                 Bağlı bir çalışma alanında çalış
    --izin ask|auto|full               Onay düzeyi (varsayılan auto)
    --arka                             Beklemeden çık, iş kimliğini yaz
    --json                             Olayları satır satır JSON yaz

  setustu isler [--ara <metin>] [--limit <n>]
  setustu izle <iş>                    Çalışan ya da biten işi izle
  setustu yaz <iş> "<mesaj>"           Çalışan işe yön ver ya da bitmiş işi sürdür
  setustu durdur <iş>
  setustu onayla <onay> · setustu reddet <onay>
  setustu modeller

  setustu bagla [klasör...]            Klasörleri ve Ollama'yı sunucuya bağla (Ctrl+C ile kapanır)
    --ollama-yok                       Yerel modelleri paylaşma
  setustu alanlar [--kaldir <ad|kimlik>]

Ortam: SETUSTU_API (sunucu), SETUSTU_TOKEN (anahtar), NO_COLOR.
Çıkış kodları: 0 bitti, 1 başarısız ya da hata, 2 giriş gerekli, 130 durduruldu ya da ayrıldı.
`

const OPTIONS = {
  sunucu: { type: 'string' }, sohbet: { type: 'boolean' }, katman: { type: 'string' }, model: { type: 'string' },
  skill: { type: 'string' }, proje: { type: 'string' }, alan: { type: 'string' }, burada: { type: 'boolean' },
  izin: { type: 'string' }, arka: { type: 'boolean' }, json: { type: 'boolean' }, ara: { type: 'string' },
  limit: { type: 'string' }, kaldir: { type: 'string' }, 'ollama-yok': { type: 'boolean' },
  yardim: { type: 'boolean', short: 'h' }, help: { type: 'boolean' }, surum: { type: 'boolean', short: 'v' }, version: { type: 'boolean' },
} as const

const COMMANDS = new Set(['giris', 'cikis', 'kim', 'calistir', 'isler', 'izle', 'yaz', 'durdur', 'onayla', 'reddet', 'modeller', 'bagla', 'alanlar', 'yardim'])

function need(v: string | undefined, what: string): string {
  if (!v) throw new cmd.CliError(`${what} gerekli. Yardım: setustu yardim`)
  return v
}

function pick<T extends string>(v: string | undefined, allowed: readonly T[], what: string): T | undefined {
  if (v === undefined) return undefined
  if (!(allowed as readonly string[]).includes(v)) throw new cmd.CliError(`${what} şunlardan biri olmalı: ${allowed.join(', ')}`)
  return v as T
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const c of process.stdin) chunks.push(c as Buffer)
  return Buffer.concat(chunks).toString('utf8').trim()
}

export async function main(argv: string[], ctx: cmd.Ctx, stdin: () => Promise<string> = readStdin, stdinIsTty = true): Promise<number> {
  const { values: v, positionals } = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true })
  if (v.surum || v.version) { ctx.out.write(`${VERSION}\n`); return 0 }
  const first = positionals[0]
  if (v.yardim || v.help || first === 'yardim' || (!first && stdinIsTty)) { ctx.out.write(HELP); return 0 }
  const command = first && COMMANDS.has(first) ? first : 'calistir'
  const args = command === 'calistir' && first !== 'calistir' ? positionals : positionals.slice(1)
  const json = v.json === true
  switch (command) {
    case 'giris': return cmd.login(ctx, { api: v.sunucu })
    case 'cikis': return cmd.logout(ctx)
    case 'kim': return cmd.whoami(ctx)
    case 'isler': {
      const n = v.limit ? Number(v.limit) : 20
      if (!Number.isInteger(n) || n < 1 || n > 100) throw new cmd.CliError('--limit 1 ile 100 arasında olmalı')
      return cmd.list(ctx, { limit: n, search: v.ara, json })
    }
    case 'izle': return cmd.watch(ctx, need(args[0], 'İş kimliği'), { json })
    case 'yaz': return cmd.send(ctx, need(args[0], 'İş kimliği'), need(args.slice(1).join(' ').trim() || undefined, 'Mesaj'), { json, detach: v.arka })
    case 'durdur': return cmd.stop(ctx, need(args[0], 'İş kimliği'))
    case 'onayla': return cmd.decide(ctx, need(args[0], 'Onay kimliği'), true)
    case 'reddet': return cmd.decide(ctx, need(args[0], 'Onay kimliği'), false)
    case 'modeller': return cmd.models(ctx, { json })
    case 'bagla': return cmd.connect(ctx, { add: args, ollama: !v['ollama-yok'] })
    case 'alanlar': return cmd.workspaces(ctx, { remove: v.kaldir, json })
    default: {
      let task = args.join(' ').trim()
      if (task === '-' || (!task && !stdinIsTty)) task = await stdin()
      if (!task && !args.length) { ctx.out.write(HELP); return 0 }
      if (!task) throw new cmd.CliError('Görev boş. Örnek: setustu "README dosyasını gözden geçir"')
      if (v.burada && v.alan) throw new cmd.CliError('--burada ve --alan birlikte kullanılamaz')
      return cmd.run(ctx, {
        task, mode: v.sohbet ? 'chat' : 'work',
        tier: pick(v.katman, ['e', 'd', 'g'] as const, '--katman'),
        model: v.model, skill: v.skill, project: v.proje, workspace: v.alan, here: v.burada,
        permission: pick(v.izin, ['ask', 'auto', 'full'] as const, '--izin'),
        detach: v.arka, json, cwd: process.cwd(),
      })
    }
  }
}

function openUrl(url: string): void {
  const [bin, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]]
  try { spawn(bin as string, args as string[], { stdio: 'ignore', detached: true }).on('error', () => {}).unref() } catch { /* tarayıcı açılamadı: adres zaten yazıldı */ }
}

/** Gerçek süreç bağlamı. */
export function processCtx(): cmd.Ctx {
  const color = !!process.stderr.isTTY && !process.env.NO_COLOR
  const interrupts = new Set<() => void>()
  process.on('SIGINT', () => {
    if (!interrupts.size) process.exit(130)
    for (const fn of [...interrupts]) fn()
  })
  return {
    config: new ConfigFile(), fetch, out: process.stdout, err: process.stderr, color,
    interactive: !!process.stdin.isTTY && !!process.stderr.isTTY,
    ask: async (q) => {
      const rl = createInterface({ input: process.stdin, output: process.stderr })
      try { return await rl.question(q) } finally { rl.close() }
    },
    openUrl, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), dir: configDir(),
    onInterrupt: (fn) => { const once = () => { interrupts.delete(once); fn() }; interrupts.add(once); return () => { interrupts.delete(once) } },
  }
}

// Doğrudan çalıştırıldıysa (paket: setustu.mjs, geliştirme: main.ts); testler içe aktarınca çalışmaz.
const isEntry = /setustu(\.m?js)?$|[\\/]main\.ts$/.test(process.argv[1] ?? '')

if (isEntry) {
  const major = Number(process.versions.node.split('.')[0])
  if (major < 22) { process.stderr.write(`setustu Node.js 22 ya da üstünü ister (şu an ${process.versions.node}).\n`); process.exit(1) }
  main(process.argv.slice(2), processCtx(), readStdin, !!process.stdin.isTTY).then(
    (code) => process.exit(code),
    (e: unknown) => {
      const msg = e instanceof Error ? e.message : String(e)
      process.stderr.write(`setustu: ${msg}\n`)
      process.exit(e instanceof cmd.CliError ? e.code : 1)
    },
  )
}
