// Tarayıcı konteynerinin internete tek çıkışı. Her bağlantı ajanın ağ kuralıyla denetlenir (yerel ve özel ağ kapalı)
// ve denetlenen IP'ye kurulur: ad ikinci kez çözülmez, böylece DNS yanıtını değiştirerek iç ağa ulaşılamaz.
// WebSocket ve hizmet işçisi istekleri de buradan geçer; Playwright'ın istek denetimi onları görmez.
import { lookup } from 'node:dns/promises'
import { createServer, request, type Server } from 'node:http'
import { connect, isIP, type Socket } from 'node:net'
import { checkUrl } from '@setustu/agent'

type Resolve = (host: string) => Promise<string[]>
const dns: Resolve = async (host) => (await lookup(host, { all: true })).map((a) => a.address)

export interface EgressOptions {
  resolve?: Resolve
  /** Denetlenen adrese bağlantı; testlerde değiştirilir. */
  dial?: (port: number, ip: string) => Socket
}

/** Adresi denetler ve bağlanılacak IP'yi döner. IPv4 önce: konteyner ağında IPv6 çıkışı olmayabilir. */
export async function vet(url: string, resolve: Resolve = dns): Promise<string> {
  let ips: string[] = []
  const u = await checkUrl(url, async (h) => (ips = await resolve(h)))
  const host = u.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host)) return host
  return ips.find((ip) => isIP(ip) === 4) ?? ips[0]!
}

export function egressProxy(o: EgressOptions = {}): Server {
  const resolve = o.resolve ?? dns
  const dial = o.dial ?? ((port, ip) => connect(port, ip))

  // Düz http: tarayıcı tam adresle ister.
  const server = createServer((req, res) => {
    void (async () => {
      const u = new URL(req.url ?? '')
      if (u.protocol !== 'http:') throw new Error('Yalnız http')
      const ip = await vet(u.href, resolve)
      const headers: Record<string, string | string[] | undefined> = { ...req.headers, host: u.host }
      delete headers['proxy-connection']
      delete headers['proxy-authorization']
      // createConnection verilince Node bağlantı havuzu kullanmaz: her istek denetlenen IP'ye yeni bağlantı açar.
      // (agent verilirse createConnection yok sayılır; eklenmemeli.)
      const up = request({ method: req.method, path: u.pathname + u.search, headers, createConnection: () => dial(Number(u.port) || 80, ip) }, (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers)
        r.pipe(res)
        r.on('error', () => res.destroy())
      })
      up.setTimeout(60_000, () => up.destroy())
      up.on('error', () => { if (res.headersSent) res.destroy(); else res.writeHead(502).end() })
      res.on('close', () => up.destroy())
      req.pipe(up)
    })().catch(() => { if (!res.headersSent) res.writeHead(403).end() })
  })

  // https ve WebSocket: tünel.
  server.on('connect', (req, client: Socket, head: Buffer) => {
    client.on('error', () => client.destroy())
    const refuse = (code: string) => { if (!client.destroyed) client.end(`HTTP/1.1 ${code}\r\n\r\n`) }
    void (async () => {
      const u = new URL(`https://${req.url}`)
      const ip = await vet(u.href, resolve)
      if (client.destroyed) return
      const up = dial(Number(u.port) || 443, ip)
      let open = false
      const timer = setTimeout(() => up.destroy(new Error('zaman aşımı')), 20_000)
      up.once('connect', () => {
        open = true
        clearTimeout(timer)
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head.length) up.write(head)
        up.pipe(client)
        client.pipe(up)
      })
      up.on('error', () => { if (open) client.destroy(); else refuse('502 Bad Gateway') })
      up.on('close', () => { clearTimeout(timer); if (open) client.destroy() })
      client.on('close', () => up.destroy())
    })().catch(() => refuse('403 Forbidden'))
  })
  return server
}
