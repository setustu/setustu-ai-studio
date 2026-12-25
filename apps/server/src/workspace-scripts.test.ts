import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Registry } from '@setustu/skills'
import { localScriptTool, scriptCommand, storeSubmission, submissionNote, withStoreGate, type ScriptHost } from './workspace-scripts.ts'
import { LocalWorkspaces, workspaceTools } from './workspaces.ts'

test('mağazaya yükleyen komutlar tanınır, geliştirme komutları tanınmaz', () => {
  const of = (c: string) => { const s = storeSubmission(c); return s && `${s.store} ${s.channel}` }
  assert.equal(of('fastlane ios release'), 'appstore production')
  assert.equal(of('bundle exec fastlane deliver --submit_for_review'), 'appstore production')
  assert.equal(of('fastlane pilot upload'), 'appstore test')
  assert.equal(of('fastlane supply --track internal --aab app.aab'), 'play test')
  assert.equal(of('fastlane supply --aab app.aab'), 'play production')
  assert.equal(of('xcrun altool --upload-app -f App.ipa'), 'appstore test')
  assert.equal(of('npx eas-cli@latest submit -p ios'), 'appstore test')
  assert.equal(of('eas submit --platform android'), 'play production')
  assert.equal(of('eas build -p android --auto-submit'), 'play production')
  assert.equal(of('./gradlew :app:publishReleaseBundle'), 'play production')
  assert.equal(of('cd apps/mobile && ./gradlew promoteReleaseArtifact'), 'play production')
  assert.equal(storeSubmission('cd "apps/my app" && fastlane release')?.dir, 'apps/my app')
  for (const c of ['npm test', 'flutter build ipa', './gradlew bundleRelease', './gradlew publishToMavenLocal', 'eas build -p ios', 'fastlane test', 'git status', 'xcrun altool --validate-app -f a.ipa']) assert.equal(of(c), null, c)
  assert.match(submissionNote('fastlane release'), /store-readiness/)
  assert.equal(submissionNote('npm test'), '')
})

test('komut tırnaklanır: argümandaki tırnak kabuğa kaçmaz', () => {
  const r = spawnSync('sh', ['-c', scriptCommand('darwin', '-c', [`import sys;print(sys.argv[1:])`, `a'; echo KACTI; '`])], { encoding: 'utf8' })
  assert.equal(r.stdout.trim(), `["a'; echo KACTI; '"]`)
  assert.match(scriptCommand('win32', 'a.py', [`x'y`]), /'x''y'/)
})

/** Masaüstü uygulamasının yerine geçen köprü: gerçek klasörde yazar ve çalıştırır. */
async function setup(scan: string) {
  const root = await mkdtemp(join(tmpdir(), 'alan-'))
  const skill = join(await mkdtemp(join(tmpdir(), 'skill-')), 'store-compliance')
  await mkdir(join(skill, 'scripts'), { recursive: true })
  await writeFile(join(skill, 'scripts', 'store_scan.py'), scan)
  const ws = new LocalWorkspaces()
  ws.register({ device: 'm', deviceName: 'm', platform: 'darwin', workspaces: [{ id: 'w', name: 'app', path: root }] }, 'ali')
  const ran: string[] = []
  let writes = 0
  ws.subscribe('m', 'ali', (e) => {
    if (e.type !== 'call') return
    const reply = (body: { ok: boolean; result?: unknown; error?: string }) => ws.answer(e.id, 'm', 'ali', body)
    const path = join(root, String(e.input.path ?? ''))
    if (e.op === 'read') void readFile(path, 'utf8').then((result) => reply({ ok: true, result }), (x: Error) => reply({ ok: false, error: x.message }))
    if (e.op === 'write') { writes++; void mkdir(dirname(path), { recursive: true }).then(() => writeFile(path, String(e.input.content))).then(() => reply({ ok: true, result: 'ok' })) }
    if (e.op === 'exec') {
      const command = String(e.input.command)
      ran.push(command)
      // Yükleme komutu taklit edilir; yalnız betik gerçekten çalışır.
      const r = command.startsWith('python3') ? spawnSync('sh', ['-c', command], { cwd: root, encoding: 'utf8' }) : { status: 0, stdout: 'YUKLENDI', stderr: '' }
      setImmediate(() => reply({ ok: true, result: { exitCode: r.status ?? 1, stdout: r.stdout, stderr: r.stderr, ms: 1 } }))
    }
  })
  const registry = { list: () => [], get: (n: string) => (n === 'store-compliance' ? { name: n, group: 'g', description: '', dir: skill } : undefined), body: async () => '' } as unknown as Registry
  const h: ScriptHost = { ws, workspace: 'w', platform: 'darwin', registry }
  return { root, h, ran, writes: () => writes, cmd: withStoreGate(workspaceTools(ws, 'w', {}).find((t) => t.name === 'run_command')!, h) }
}
const exits = (code: number) => `import sys\nprint("TARAMA", sys.argv[1:])\nsys.exit(${code})\n`

test('run_script yerelde onay ister, betiği klasöre kopyalar, aynı betiği ikinci kez yazmaz', async () => {
  const s = await setup(exits(0))
  const t = localScriptTool(s.h)
  assert.equal(t.needsApproval, true)
  assert.match(String(await t.run({ skill: 'store-compliance', script: 'store_scan.py', args: ['/work'] })), /çıkış kodu: 0[\s\S]*TARAMA \['\.'\]/)
  await t.run({ skill: 'store-compliance', script: 'store_scan.py', args: ['.'] })
  assert.equal(s.writes(), 2)
  assert.equal(await readFile(join(s.root, '.setustu/betikler/.gitignore'), 'utf8'), '*\n')
  await assert.rejects(t.run({ skill: 'store-compliance', script: '../x.py' }), /Geçersiz betik/)
  await assert.rejects(t.run({ skill: 'yok', script: 'x.py' }), /Bilinmeyen skill/)
})

test('mağaza kapısı: engel yüklemeyi durdurur, eksik elle kontrol yalnız üretimi durdurur, temizse geçer', async () => {
  const run = async (code: number, command: string) => {
    const s = await setup(exits(code))
    const out = await Promise.resolve(s.cmd.run({ command })).then(String, (e: Error) => `HATA ${e.message}`)
    return { out, uploaded: s.ran.includes(command), scans: s.ran.filter((c) => c.startsWith('python3')).length }
  }
  const [blocked, blockedTest, manual, manualTest, clean, broken, other] = await Promise.all([
    run(1, 'fastlane ios release'), run(1, 'fastlane pilot upload'), run(3, 'fastlane ios release'), run(3, 'fastlane pilot upload'),
    run(0, 'fastlane ios release'), run(127, 'fastlane ios release'), run(1, 'npm test'),
  ])
  assert.ok(!blocked.uploaded && /engel var[\s\S]*'--store', 'appstore'/.test(blocked.out), blocked.out)
  assert.equal(blockedTest.uploaded, false)
  assert.ok(!manual.uploaded && /elle kontroller/.test(manual.out))
  assert.equal(manualTest.uploaded, true)
  assert.ok(clean.uploaded && /YUKLENDI/.test(clean.out) && clean.scans === 1)
  assert.equal(broken.uploaded, false)
  assert.ok(other.uploaded && other.scans === 0)
})
