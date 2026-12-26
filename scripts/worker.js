const scope = self.registration.scope
const prefix = 'strada-gt:' + new URL(scope).pathname + ':'
const cacheKey = prefix + '__VERSION__'
const files = /*__FILES__*/ []
const assets = new Set(files.map((file) => new URL(file, scope).href))
const home = new URL('index.html', scope).href
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheKey)
      await cache.addAll(Array.from(assets, (url) => new Request(url, { cache: 'reload' })))
    })(),
  )
})
self.addEventListener('message', (event) => {
  if (event.data?.type === 'activate') event.waitUntil(self.skipWaiting())
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== cacheKey) await caches.delete(key)
      }
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return
  const url = new URL(request.url)
  url.search = ''
  url.hash = ''
  const key = url.href === scope ? home : url.href
  if (!assets.has(key)) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheKey)
      return (await cache.match(key)) || fetch(request)
    })(),
  )
})
