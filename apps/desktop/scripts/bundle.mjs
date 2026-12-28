// Sunucu (VPS) dağıtım paketini bundle/ altına hazırlar; deploy/deploy.sh bunu sunucuya yollar:
//   web/     arayüzün statik dışa aktarımı (next export)
//   server/  Studio sunucusu, tek dosya (esbuild)
//   gateway/ Setüstü AI Gateway, tek dosya + giriş betikleri
//   skills/  skill grupları (catalog/, skills/ ve varsa uzman ajan tanımları: src/agents/)
// Kullanım: node scripts/bundle.mjs   (apps/desktop içinden)
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const desktop = dirname(dirname(fileURLToPath(import.meta.url)))
const repo = join(desktop, '..', '..')
const workspace = join(repo, '..')
const out = join(desktop, 'bundle')
const step = (s) => console.log(`\n» ${s}`)

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

step('Arayüz: statik dışa aktarım')
const web = join(repo, 'apps', 'web')
execFileSync(join(web, 'node_modules', '.bin', 'next'), ['build'], {
  cwd: web, stdio: 'inherit',
  env: { ...process.env, STUDIO_EXPORT: '1', NEXT_PUBLIC_STUDIO_API: '', NEXT_TELEMETRY_DISABLED: '1' },
})
cpSync(join(web, '.next-export'), join(out, 'web'), {
  recursive: true,
  // Derleme önbelleği ve sunucu parçaları pakete girmez; yalnız tarayıcıya giden dosyalar.
  filter: (src) => !/[\\/](cache|server|types|diagnostics|trace|build)([\\/]|$)/.test(src.slice(join(web, '.next-export').length)),
})

step('CLI: tek dosya (indirme: /cli/setustu.mjs)')
execFileSync(process.execPath, [join(repo, 'apps', 'cli', 'scripts', 'build.mjs'), join(out, 'web', 'cli', 'setustu.mjs')], { stdio: 'inherit' })

// CommonJS bağımlılıkları ESM paket içinde require ister.
const banner = { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" }
const common = { bundle: true, platform: 'node', format: 'esm', target: 'node24', banner, legalComments: 'none', logLevel: 'warning' }

step('Sunucu: tek dosya')
await build({ ...common, entryPoints: [join(repo, 'apps', 'server', 'src', 'main.ts')], outfile: join(out, 'server', 'main.mjs'), external: ['playwright-core'] })
// playwright-core kendi klasöründeki dosyaları okur; tek dosyaya gömülünce çalışmaz, paket olarak kopyalanır.
cpSync(realpathSync(join(repo, 'apps', 'server', 'node_modules', 'playwright-core')), join(out, 'server', 'node_modules', 'playwright-core'), { recursive: true })

// E-posta şablonları ve logo, main.mjs'nin yanından okunur (server/src/mail/mailer.ts).
cpSync(join(repo, 'apps', 'server', 'src', 'mail', 'templates'), join(out, 'server', 'templates'), { recursive: true })
await build({ ...common, entryPoints: [join(repo, 'apps', 'server', 'src', 'create-user.ts')], outfile: join(out, 'server', 'create-user.mjs') })

step('Gateway: tek dosya')
await build({ ...common, entryPoints: [join(repo, 'packages', 'gateway', 'src', 'main.ts')], outfile: join(out, 'gateway', 'gateway.mjs') })
cpSync(join(repo, 'packages', 'gateway', 'scripts'), join(out, 'gateway', 'scripts'), { recursive: true })

step('Skill grupları')
let groups = 0
for (const name of readdirSync(workspace)) {
  const dir = join(workspace, name)
  if (!statSync(dir).isDirectory() || !existsSync(join(dir, 'catalog', 'SKILLS.md')) || !existsSync(join(dir, 'skills'))) continue
  for (const part of ['catalog', 'skills', join('src', 'agents')]) {
    if (!existsSync(join(dir, part))) continue
    cpSync(join(dir, part), join(out, 'skills', name, part), {
      recursive: true,
      filter: (src) => !/[\\/](node_modules|\.git|__pycache__|\.venv)([\\/]|$)|\.DS_Store$/.test(src),
    })
  }
  groups++
}
// Sunucu skill'siz açılmaz; eksik paket canlıya gitmesin.
if (!groups) throw new Error(`Skill grubu bulunamadı. Skill depoları şu klasörde olmalı: ${workspace}`)
console.log(`${groups} skill grubu kopyalandı`)
console.log(`\nHazır: ${out}`)
