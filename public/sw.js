// Shows notifications. It caches nothing, so nobody gets stuck on an old version of the app.
self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('push', (event) => {
  const { title, body, url } = event.data.json()
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const looking = windows.some((w) => w.visibilityState === 'visible')
    // Updates stay until tapped. For messages: browsers can cancel notifications for a site that receives one and shows nothing. So show it, then clear it.
    await self.registration.showNotification(title, { body, icon: '/icon-192.png', tag: url, renotify: !looking, silent: looking, data: url })
    if (looking && url !== '/whats-new') for (const n of await self.registration.getNotifications({ tag: url })) n.close()
  })())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = event.notification.data
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (!open) return self.clients.openWindow(url)
    open.postMessage({ open: url }) // the app changes page itself, so unsent drafts are kept
    return open.focus()
  })())
})
