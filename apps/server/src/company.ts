// Kullanıcının kendi yazdığı şirket bilgileri. Hafızadaki olgulardan ayrıdır: modele her sohbette ve işte tamamı verilir, model değiştiremez.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { z } from '@setustu/shared'

const Data = z.record(z.string(), z.string())

export class CompanyStore {
  private readonly data: Map<string, string>
  private readonly file: string | undefined
  private writes: Promise<void> = Promise.resolve()
  private constructor(data: Record<string, string>, file: string | undefined) { this.data = new Map(Object.entries(data)); this.file = file }

  static memory(): CompanyStore { return new CompanyStore({}, undefined) }

  /** Dosya bozuksa hata verir: boş başlayıp kullanıcının yazdığının üstüne yazmasın. */
  static async load(file: string): Promise<CompanyStore> {
    const raw = await readFile(file, 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return '{}'; throw e })
    return new CompanyStore(Data.parse(JSON.parse(raw)), file)
  }

  get(owner: string): string { return this.data.get(owner) ?? '' }

  /** Yazım başarısızsa hata verir; kullanıcı kaydedildi sanmasın. */
  set(owner: string, text: string): Promise<void> {
    if (text) this.data.set(owner, text)
    else this.data.delete(owner)
    const file = this.file
    if (!file) return Promise.resolve()
    const body = JSON.stringify(Object.fromEntries(this.data))
    const done = this.writes.then(async () => {
      await mkdir(dirname(file), { recursive: true })
      await writeFile(`${file}.tmp`, body, { encoding: 'utf8', mode: 0o600 })
      await rename(`${file}.tmp`, file)
    })
    this.writes = done.catch(() => {})
    return done
  }
}
