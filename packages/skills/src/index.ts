// Skill kayıt defteri: skill grubu repolarından SKILL.md ön bilgisini okur.
// Bir grup, kökünde catalog/SKILLS.md bulunan klasördür; skill'leri skills/<ad>/SKILL.md altındadır.
import { readdir, readFile, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { DEPARTMENTS, type SkillSummary, type Specialist } from '@setustu/shared'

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

export interface SpecialistEntry extends Specialist {
  skills: string[]
  /** Tanımdaki izinler; sunucu araçları buna göre verir. */
  write: boolean
  shell: boolean
  web: boolean
  /** Ajanın talimatı (ön bilgi hariç). */
  body: string
}

/** Tanımdaki alan Studio'daki departmandan farklı adlandırılmışsa karşılığı. */
const DOMAINS: Record<string, string> = { security: 'engineering', product: 'business', 'project-management': 'business', testing: 'agents' }

/** Uzman ajan tanımı (<grup>/src/agents/*.md). Eksik ya da departmanı bilinmeyen tanım undefined. */
export function parseSpecialist(text: string): SpecialistEntry | undefined {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text)
  if (!m) return undefined
  const f = new Map(m[1]!.split(/\r?\n/).flatMap((l) => { const kv = /^([a-z_]+):\s*(.*)$/.exec(l); return kv ? [[kv[1]!, kv[2]!.trim()] as const] : [] }))
  const id = f.get('id') ?? '', domain = f.get('domain') ?? '', role = f.get('role') ?? ''
  const department = DOMAINS[domain] ?? domain
  if (!/^[a-z0-9-]+$/.test(id) || !role || !(department in DEPARTMENTS)) return undefined
  return {
    id, role, department,
    // Türkçe ad açıklamanın başındadır: "Metin yazarı — açılış, ürün…".
    name: /^([^—]{2,60}) — /.exec(f.get('description') ?? '')?.[1]?.trim() ?? f.get('name') ?? id,
    skills: (f.get('skills') ?? '').split(',').map((s) => s.trim().replace(/\?$/, '')).filter(Boolean),
    write: f.get('access') === 'edit', shell: f.get('shell') === 'yes', web: f.get('web') === 'yes',
    body: m[2]!.trim(),
  }
}

export async function loadSpecialists(root: string): Promise<SpecialistEntry[]> {
  const base = resolve(root)
  const out: SpecialistEntry[] = []
  for (const group of (await readdir(base, { withFileTypes: true })).filter((d) => d.isDirectory())) {
    const dir = join(base, group.name, 'src', 'agents')
    if (!(await exists(join(base, group.name, 'catalog', 'AGENTS.md'))) || !(await exists(dir))) continue
    for (const f of (await readdir(dir)).filter((n) => n.endsWith('.md'))) {
      const s = parseSpecialist(await readFile(join(dir, f), 'utf8'))
      if (s) out.push(s)
      else console.warn(`Uzman tanımı okunamadı: ${group.name}/${f}`)
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'tr'))
}
