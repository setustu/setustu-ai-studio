// Skill kayıt defteri: skill grubu repolarından SKILL.md ön bilgisini okur.
// Bir grup, kökünde catalog/SKILLS.md bulunan klasördür; skill'leri skills/<ad>/SKILL.md altındadır.
import { readdir, readFile, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { SkillSummary } from '@setustu/shared'

export interface SkillEntry extends SkillSummary {
  /** Skill klasörünün mutlak yolu (betikler buna göre çalışır). */
  dir: string
}

export interface Registry {
  list(): SkillEntry[]
  get(name: string): SkillEntry | undefined
  /** Tam SKILL.md metni; ajan load_skill ile ister. */
  body(name: string): Promise<string>
}

const exists = (p: string) => stat(p).then(() => true, () => false)

/** YAML ön bilgisinden tek satırlık `name` ve `description` alanlarını çıkarır. */
export function parseFrontmatter(text: string): { name?: string; description?: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  if (!m?.[1]) return {}
  const out: { name?: string; description?: string } = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^(name|description):\s*(.*)$/.exec(line)
    if (!kv?.[1] || kv[2] === undefined) continue
    const value = kv[2].trim().replace(/^(['"])(.*)\1$/, '$2')
    if (kv[1] === 'name') out.name = value
    else out.description = value
  }
  return out
}

export async function loadRegistry(root: string): Promise<Registry> {
  const base = resolve(root)
  const entries: SkillEntry[] = []
  for (const group of (await readdir(base, { withFileTypes: true })).filter((d) => d.isDirectory())) {
    const groupDir = join(base, group.name)
    if (!(await exists(join(groupDir, 'catalog', 'SKILLS.md')))) continue
    const skillsDir = join(groupDir, 'skills')
    if (!(await exists(skillsDir))) continue
    for (const s of await readdir(skillsDir, { withFileTypes: true })) {
      if (!s.isDirectory()) continue
      const dir = join(skillsDir, s.name)
      const file = join(dir, 'SKILL.md')
      if (!(await exists(file))) continue
      const fm = parseFrontmatter(await readFile(file, 'utf8'))
      if (!fm.name || !fm.description) continue
      entries.push({ name: fm.name, group: group.name, description: fm.description, dir })
    }
  }
  entries.sort((a, b) => a.name.localeCompare(b.name))
  const byName = new Map(entries.map((e) => [e.name, e]))
  return {
    list: () => entries,
    get: (name) => byName.get(name),
    async body(name) {
      const e = byName.get(name)
      if (!e) throw new Error(`Bilinmeyen skill: ${name}`)
      return readFile(join(e.dir, 'SKILL.md'), 'utf8')
    },
  }
}
