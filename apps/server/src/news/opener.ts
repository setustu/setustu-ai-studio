// Akış ajanlarının sayfa açma aracı: robots.txt'ye uyar, açılan metni kapılar ve denetçi için saklar.
import type { PageVisit, Tool } from '@setustu/agent'
import type { JobEvent } from '@setustu/shared'
import type { Robots } from './feeds.ts'

export interface OpenerDeps { /** Adres → metin; iş boyunca ortaktır. */ pages: Map<string, string>; robots: Robots; open(url: string): Promise<PageVisit>; emit(e: JobEvent): void }

/** opened: bu adımda açılanlar; limit: adımın sayfa sınırı. */
export function pageOpener(o: OpenerDeps): (opened: Set<string>, limit: number) => Tool {
  return (opened: Set<string>, limit: number): Tool => ({
    name: 'open_url', description: 'Herkese açık bir sayfayı açar; başlığını, metnini ve bağlantılarını döndürür. Yalnız okur.',
    parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] },
    run: async (i) => {
      const url = String(i.url)
      if (o.pages.has(url)) { opened.add(url); return o.pages.get(url)!.slice(0, 30_000) }
      if (opened.size >= limit) throw new Error(`En çok ${limit} sayfa açılabilir.`)
      if (!await o.robots.allowed(url)) throw new Error('Bu site yapay zekâ botlarına kapalı; başka bir kaynak bul.')
      const v = await o.open(url)
      o.emit({ type: 'browse', url: v.url, finalUrl: v.finalUrl, status: v.status, title: v.title, text: v.text.slice(0, 2000), links: [], frameable: v.frameable })
      if (v.status >= 400) throw new Error(`Sayfa açılmadı (HTTP ${v.status}).`)
      if (v.finalUrl !== url && !await o.robots.allowed(v.finalUrl)) throw new Error('Yönlendirilen site yapay zekâ botlarına kapalı; başka bir kaynak bul.')
      const text = `Adres: ${v.finalUrl}\nBaşlık: ${v.title}\n--- metin ---\n${v.text}`
      // Adres yönlense de ajan hangi adresi yazarsa yazsın aynı metin bulunur.
      for (const u of new Set([url, v.finalUrl])) { o.pages.set(u, text); opened.add(u) }
      return `${text.slice(0, 30_000)}\n--- bağlantılar ---\n${v.links.map((l) => `- ${l.text}: ${l.href}`).join('\n')}`
    },
  })
}
