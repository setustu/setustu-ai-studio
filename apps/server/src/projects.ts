// Projeler: küçük bir JSON dosyasında tutulur (ayarlar gibi). Dosya yoksa bellek içi.
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { Project, type CreateProject, type UpdateProject } from '@setustu/shared'
import { canSee, type Viewer } from './owner.ts'

export class ProjectStore {
  private items: Project[] = []
  private writes: Promise<void> = Promise.resolve()

  private readonly file: string | undefined

  private constructor(file: string | undefined) {
    this.file = file
  }

  /** Dosyasız depo (testler, dosya verilmeyen kurulum). */
  static memory(): ProjectStore { return new ProjectStore(undefined) }

  static async load(file?: string): Promise<ProjectStore> {
    const s = new ProjectStore(file)
    if (!file) return s
    let raw: string
    try { raw = await readFile(file, 'utf8') } catch { return s }
    s.items = Project.array().parse(JSON.parse(raw))
    return s
  }

  /** viewer verilirse yalnız onun projeleri. */
  list(viewer?: Viewer): Project[] {
    return this.items.filter((p) => !viewer || canSee(p.ownerId, viewer)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  get(id: string, viewer?: Viewer): Project | undefined {
    const p = this.items.find((x) => x.id === id)
    return p && (!viewer || canSee(p.ownerId, viewer)) ? p : undefined
  }

  async create(p: CreateProject, ownerId: string | null = null): Promise<Project> {
    const project: Project = { id: randomUUID(), ...p, createdAt: new Date().toISOString(), ownerId }
    this.items.push(project)
    await this.save()
    return project
  }

  async update(id: string, patch: UpdateProject, viewer?: Viewer): Promise<Project | undefined> {
    const i = this.items.findIndex((p) => p.id === id && (!viewer || canSee(p.ownerId, viewer)))
    if (i === -1) return undefined
    const next: Project = { ...this.items[i]! }
    if (patch.name !== undefined) next.name = patch.name
    if (patch.description !== undefined) next.description = patch.description
    if (patch.instructions !== undefined) next.instructions = patch.instructions
    this.items[i] = next
    await this.save()
    return next
  }

  /** Projeyi siler; işleri silinmez, projesiz görünür. */
  async remove(id: string, viewer?: Viewer): Promise<boolean> {
    const before = this.items.length
    this.items = this.items.filter((p) => p.id !== id || (viewer && !canSee(p.ownerId, viewer)))
    if (this.items.length === before) return false
    await this.save()
    return true
  }

  private save(): Promise<void> {
    const file = this.file
    if (!file) return Promise.resolve()
    const data = JSON.stringify(this.items, null, 2)
    // Yazımlar sıraya girer; geçici dosya + rename ile yarım dosya kalmaz.
    this.writes = this.writes.then(async () => {
      await mkdir(dirname(file), { recursive: true })
      const tmp = `${file}.${process.pid}.tmp`
      await writeFile(tmp, data, 'utf8')
      await rename(tmp, file)
    })
    return this.writes
  }
}
