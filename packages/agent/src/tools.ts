// Ajanın araçları. Dosya araçları yalnız işin klasöründe çalışır; betikler yalnız sandbox'ta.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import type { Registry } from '@setustu/skills'
import type { Tool } from './loop.ts'

const str = (v: unknown, field: string): string => {
  if (typeof v !== 'string' || !v) throw new Error(`${field} gerekli`)
  return v
}

/** Yolu iş klasörünün içinde tutar; dışarı çıkan yol hata verir. */
export function inside(root: string, p: string): string {
  const full = resolve(root, p)
  const rel = relative(root, full)
  if (rel.startsWith('..') || isAbsolute(rel)) throw new Error(`İş klasörü dışında yol: ${p}`)
  return full
}

export function skillTools(registry: Registry): Tool[] {
  return [
    {
      name: 'load_skill',
      description: 'Bir skill\'in tam talimatını (SKILL.md) yükler. Görevle eşleşen skill\'i çalışmaya başlamadan önce yükle.',
      parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
      run: async (i) => registry.body(str(i.name, 'name')),
    },
  ]
}

export function fileTools(jobDir: string): Tool[] {
  return [
    {
      name: 'read_file',
      description: 'İş klasöründeki bir dosyayı okur.',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
      run: async (i) => (await readFile(inside(jobDir, str(i.path, 'path')), 'utf8')).slice(0, 100_000),
    },
    {
      name: 'write_file',
      description: 'İş klasörüne dosya yazar (varsa üzerine yazar).',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, content: { type: 'string' } },
        required: ['path', 'content'],
      },
      run: async (i) => {
        const full = inside(jobDir, str(i.path, 'path'))
        const content = typeof i.content === 'string' ? i.content : ''
        await mkdir(dirname(full), { recursive: true })
        await writeFile(full, content, 'utf8')
        return `Yazıldı: ${i.path} (${Buffer.byteLength(content)} bayt)`
      },
    },
  ]
}

export interface ScriptRun {
  skillDir: string
  script: string
  args: string[]
  jobDir: string
}

export interface Sandbox {
  run(r: ScriptRun): Promise<{ exitCode: number; stdout: string; stderr: string }>
}

export function scriptTool(registry: Registry, sandbox: Sandbox, jobDir: string): Tool {
  return {
    name: 'run_script',
    description:
      'Bir skill\'in scripts/ klasöründeki Python betiğini yalıtılmış ortamda çalıştırır. İş klasörü /work olarak bağlıdır; dosya yollarını /work/... diye ver.',
    parameters: {
      type: 'object',
      properties: {
        skill: { type: 'string' },
        script: { type: 'string', description: 'scripts/ altındaki dosya adı, ör. listing_check.py' },
        args: { type: 'array', items: { type: 'string' } },
      },
      required: ['skill', 'script'],
    },
    run: async (i) => {
      const skill = registry.get(str(i.skill, 'skill'))
      if (!skill) throw new Error(`Bilinmeyen skill: ${String(i.skill)}`)
      const script = str(i.script, 'script')
      if (!/^[\w.-]+\.py$/.test(script)) throw new Error(`Geçersiz betik adı: ${script}`)
      const args = Array.isArray(i.args) ? i.args.map(String) : []
      const r = await sandbox.run({ skillDir: skill.dir, script, args, jobDir })
      return `çıkış kodu: ${r.exitCode}\n--- stdout ---\n${r.stdout.slice(0, 20_000)}\n--- stderr ---\n${r.stderr.slice(0, 5_000)}`
    },
  }
}

export const approvalTool: Tool = {
  name: 'request_approval',
  description:
    'Para harcayan, mesaj gönderen, yayınlayan veya geri alınamayan her adımdan önce çağır. Kullanıcı onaylamadan o adımı yapma.',
  parameters: {
    type: 'object',
    properties: { action: { type: 'string' }, reason: { type: 'string' } },
    required: ['action', 'reason'],
  },
  needsApproval: true,
  run: async (i) => `ONAYLANDI: ${String(i.action)}`,
}
