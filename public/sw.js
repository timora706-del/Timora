// Timora push service worker — shows Web Push notifications when the
// app is closed, and opens/focuses the app when one is tapped.
// Plain JS (not type-checked); Vite copies it from public/ to dist/ as-is.
// NOTE: public/_redirects lists /sw.js before the SPA catch-all so
// Cloudflare Pages serves this file itself instead of index.html.

self.addEventListener('push', (event) => {
  let data = { title: 'Timora', body: '', url: '/', kind: 'timora' }
  try {
    if (event.data) data = { ...data, ...event.data.json() }
  } catch {
    /* non-JSON push: fall back to the defaults above */
  }
  const options = {
    body: data.body || '',
    icon: '/favicon.svg',
    badge: '/favicon.svg',
    tag: data.kind || 'timora',
    data: { url: data.url || '/' },
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Timora', options),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url =
    (event.notification.data && event.notification.data.url) || '/'
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) return client.focus()
        }
        if (self.clients.openWindow) return self.clients.openWindow(url)
        return undefined
      }),
  )
})
