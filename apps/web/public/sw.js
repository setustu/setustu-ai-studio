// Mesajlaşmanın servis çalışanı: arayüz dosyalarını saklar ve bildirimleri gösterir.
// Sohbet ve API yanıtı saklanmaz: çıkıştan sonra telefonda yazışma kalmaz.
const CACHE = 'mesajlar-1'
const PAGE = '/mesajlar'
const MAX_FILES = 200

self.addEventListener('install', () => { self.skipWaiting() })
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('mesajlar-') && k !== CACHE) await caches.delete(k)
    await self.clients.claim()
  })())
})

async function keep(key, res) {
  if (!res.ok || res.redirected) return
  const cache = await caches.open(CACHE)
  await cache.put(key, res)
  const keys = await cache.keys()
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_FILES))) await cache.delete(k)
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return
  if (e.request.mode === 'navigate') {
    if (url.pathname !== PAGE) return
    // Sayfa hep ağdan gelir; bağlantı yoksa son görülen arayüz açılır ve "Bağlantı yok" yazar.
    e.respondWith((async () => {
      try {
        const res = await fetch(e.request)
        e.waitUntil(keep(PAGE, res.clone()))
        return res
      } catch (err) {
        const old = await caches.match(PAGE)
        if (old) return old
        throw err
      }
    })())
    return
  }
  // Adında sürüm özeti olan dosyalar değişmez; portreler ağdan tazelenir, bağlantı yoksa saklanan kullanılır.
  if (url.pathname.startsWith('/_next/static/')) {
    e.respondWith((async () => {
      const old = await caches.match(e.request)
      if (old) return old
      const res = await fetch(e.request)
      e.waitUntil(keep(e.request, res.clone()))
      return res
    })())
  } else if (url.pathname.startsWith('/brand/')) {
    e.respondWith((async () => {
      try {
        const res = await fetch(e.request)
        e.waitUntil(keep(e.request, res.clone()))
        return res
      } catch (err) {
        const old = await caches.match(e.request)
        if (old) return old
        throw err
      }
    })())
  }
})

self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data.json() } catch { /* içerik okunamadı: yine de bildirim gösterilmeli */ }
  const badge = Number(d.badge) || 0
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || 'Yeni mesajın var', {
      body: d.body || '', tag: d.tag || 'mesaj', renotify: !d.silent, silent: !!d.silent, lang: 'tr',
      icon: d.icon || '/brand/mesajlar/simge-192.png', badge: '/brand/mesajlar/rozet-96.png', data: { url: d.url || PAGE },
    }),
    badge && self.navigator.setAppBadge ? self.navigator.setAppBadge(badge).catch(() => {}) : undefined,
  ]))
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = new URL(e.notification.data?.url || PAGE, self.location.origin)
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window' })).find((c) => new URL(c.url).pathname === PAGE)
    if (!open) return self.clients.openWindow(url.href)
    open.postMessage({ type: 'open', chief: url.searchParams.get('sohbet') })
    return open.focus()
  })())
})
