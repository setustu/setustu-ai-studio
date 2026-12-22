// Chromium'u başlatır; Studio ws://setustu-tarayici:3000/tarayici adresinden bağlanır.
// Bütün trafik Studio'daki denetimli çıkıştan geçer (apps/server/src/egress-proxy.ts).
import { chromium } from 'playwright-core'

const server = await chromium.launchServer({
  headless: true,
  host: '0.0.0.0',
  port: 3000,
  wsPath: '/tarayici',
  proxy: { server: process.env.CIKIS ?? 'http://studio-cikis:3128' },
  args: ['--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-quic'],
})
console.log('Tarayıcı hazır.')
// Chromium kapanırsa süreç de biter; Docker yeniden başlatır.
server.on('close', () => process.exit(1))
for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => { void server.close().finally(() => process.exit(0)) })
