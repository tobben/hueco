/* Webbpush (ADR 0013). Importeras av den genererade service workern (workbox.importScripts).
 * Utskicket är ännu avstängt på servern; hanterarna finns här så att en prenumeration som skapas med feature-flaggan på
 * fungerar utan ny SW-version. iOS kräver att varje push visar en notis (userVisibleOnly): visa alltid något. */
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* ingen JSON */ }
  const title = data.title || 'Hueco';
  const options = {
    body: data.body || 'Dags för dagens repetition.',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: 'hueco-daily', // ett meddelande per dag: en ny push ersätter den förra
    data: { url: data.url || '/' }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if ('focus' in c) {
        await c.focus();
        if ('navigate' in c) { try { await c.navigate(url); } catch { /* ignorera */ } }
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(url);
  })());
});
