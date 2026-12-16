// electron-builder'ın latest*.yml güncelleme bilgisinden sürümü ve dosya adlarını çıkarır.
export interface Feed { version: string; files: string[] }

export function parseFeed(yml: string): Feed | null {
  const version = /^version:\s*(\S+)/m.exec(yml)?.[1]
  if (!version) return null
  const files = [...yml.matchAll(/^\s*-\s*url:\s*(\S+)/gm)].map((m) => m[1]!)
  return { version, files }
}
