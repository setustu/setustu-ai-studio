// Ajanın araçları. Dosya araçları yalnız işin klasöründe çalışır; betikler yalnız sandbox'ta.
import type { PlanItem } from '@setustu/shared'
import type { Registry } from '@setustu/skills'
import type { Tool } from './loop.ts'
import { readVersion, writeVersioned } from './files.ts'

const str = (v: unknown, field: string): string => {
  if (typeof v !== 'string' || !v) throw new Error(`${field} gerekli`)
  return v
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

export function fileTools(jobDir: string, onWrite?: (f: { path: string; version: number; bytes: number }) => void): Tool[] {
  return [
    {
      name: 'read_file',
      description: 'İş klasöründeki bir dosyayı okur.',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
      run: async (i) => (await readVersion(jobDir, str(i.path, 'path'))).toString('utf8').slice(0, 100_000),
    },
    {
      name: 'write_file',
      description: 'İş klasörüne dosya yazar. Var olan dosyanın yeni sürümünü oluşturur; eski sürümler saklanır.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, content: { type: 'string' } },
        required: ['path', 'content'],
      },
      run: async (i) => {
        const w = await writeVersioned(jobDir, str(i.path, 'path'), typeof i.content === 'string' ? i.content : '')
        onWrite?.(w)
        return `Yazıldı: ${w.path} (sürüm ${w.version}, ${w.bytes} bayt)`
      },
    },
  ]
}

const PLAN_STATUS = new Set(['pending', 'in_progress', 'completed'])

/** Ajanın adım listesi; istemcide plan şeridi olarak görünür. */
export function planTool(onPlan: (items: PlanItem[]) => void): Tool {
  return {
    name: 'update_plan',
    description:
      'Çok adımlı işte, başlarken adımları yaz; her adım bitince listeyi güncelle. Tam listeyi gönder; aynı anda en çok bir adım in_progress olur.',
    parameters: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: { content: { type: 'string' }, status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] } },
            required: ['content', 'status'],
          },
        },
      },
      required: ['items'],
    },
    run: async (i) => {
      if (!Array.isArray(i.items) || !i.items.length || i.items.length > 30) throw new Error('items 1-30 adım olmalı')
      const items: PlanItem[] = i.items.map((x: unknown) => {
        const o = (x ?? {}) as Record<string, unknown>
        const status = String(o.status)
        if (typeof o.content !== 'string' || !o.content.trim() || !PLAN_STATUS.has(status)) throw new Error('geçersiz adım')
        return { content: o.content.trim().slice(0, 300), status: status as PlanItem['status'] }
      })
      if (items.filter((x) => x.status === 'in_progress').length > 1) throw new Error('en çok bir adım in_progress olabilir')
      onPlan(items)
      return `Plan güncellendi (${items.filter((x) => x.status === 'completed').length}/${items.length} tamam)`
    },
  }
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
