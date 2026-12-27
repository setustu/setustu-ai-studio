// Telefona kurulan uygulamanın tanımı. Dosya olarak dışa aktarılır; ad tek yerden gelir.
import { MESSENGER_NAME } from '@setustu/shared'

export const dynamic = 'force-static'

const icon = (file: string, size: number, purpose: string) => ({ src: `/brand/mesajlar/${file}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose })

export function GET() {
  return Response.json({
    id: '/mesajlar',
    name: MESSENGER_NAME,
    short_name: MESSENGER_NAME,
    description: 'Setüstü AI Studio ekip liderleriyle yazışma',
    lang: 'tr',
    start_url: '/mesajlar',
    scope: '/',
    display: 'standalone',
    background_color: '#eafaf4',
    theme_color: '#ffffff',
    icons: [icon('simge-192', 192, 'any'), icon('simge-512', 512, 'any'), icon('maske-512', 512, 'maskable')],
  }, { headers: { 'content-type': 'application/manifest+json' } })
}
