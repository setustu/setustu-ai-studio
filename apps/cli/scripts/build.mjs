// CLI'ı tek dosyaya paketler: node setustu.mjs ile ya da çalıştırılabilir olarak kullanılır.
// Kullanım: node scripts/build.mjs [çıktı-yolu]   (varsayılan dist/setustu.mjs)
import { chmodSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const cli = dirname(dirname(fileURLToPath(import.meta.url)))
// esbuild masaüstü paketinin bağımlılığı; ayrı kurulum istemesin diye oradan alınır.
const { build } = createRequire(join(cli, '..', 'desktop', 'package.json'))('esbuild')
const out = resolve(process.argv[2] ?? join(cli, 'dist', 'setustu.mjs'))
const version = JSON.parse(readFileSync(join(cli, 'package.json'), 'utf8')).version
await build({
  entryPoints: [join(cli, 'src', 'main.ts')], outfile: out,
  bundle: true, platform: 'node', format: 'esm', target: 'node22', legalComments: 'none', logLevel: 'warning',
  banner: { js: '#!/usr/bin/env node' },
  define: { __CLI_VERSION__: JSON.stringify(version) },
})
chmodSync(out, 0o755)
console.log(out)
