const CACHE_NAME = 'zzu-thrift-v3'
const APP_SHELL = ['/', '/manifest.webmanifest', '/brand/zzu-thrift-192.png', '/brand/zzu-thrift-512.png', '/brand/zzu-thrift-mark.png']

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)))
  self.skipWaiting()
})

self.addEventListener('activate', event => {
  event.waitUntil(Promise.all([
    caches.delete('zzu-thrift-v1'),
    caches.delete('zzu-thrift-v2'),
  ]).then(() => self.clients.claim()))
})

self.addEventListener('fetch', event => {
  const { request } = event
  const url = new URL(request.url)
  // Never cache messages, accounts, API responses or user uploads.
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      url.pathname === '/api' || url.pathname.startsWith('/api/') ||
      request.headers.has('Authorization')) return
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('/')))
    return
  }
  if (!url.pathname.startsWith('/assets/') && !APP_SHELL.includes(url.pathname)) return
  event.respondWith(caches.open(CACHE_NAME).then(async cache => {
    const cached = await cache.match(request)
    if (cached) return cached
    const response = await fetch(request)
    if (response.ok) await cache.put(request, response.clone())
    return response
  }))
})
