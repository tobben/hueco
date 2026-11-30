/* Webbpush (ADR 0013). Importeras av den genererade service workern (workbox.importScripts).
 * Servern skickar en krypterad JSON { title, body, url } en gång om dagen (lokalt klockslag valt av användaren).
 * iOS kräver att varje push visar en notis (userVisibleOnly): visa alltid något, även om innehållet inte går att läsa. */
const FALLBACK_BODY = 'Dags för dagens repetition.';

/** Bara en sökväg i appen. Allt annat (annan adress, javascript:) blir Hem. */
function safeUrl(u) {
  try {
    const url = new URL(u || '/', self.location.origin);
    return url.origin === self.location.origin ? url.pathname + url.search : '/';
  } catch {
    return '/';
  }
}

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* ingen JSON: standardtext */ }
  const title = typeof data.title === 'string' && data.title ? data.title : 'Hueco';
  const options = {
    body: typeof data.body === 'string' && data.body ? data.body : FALLBACK_BODY,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    lang: 'sv',
    tag: 'hueco-daily', // ett meddelande per dag: en ny push ersätter den förra
    data: { url: safeUrl(data.url) }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

/** Tryck på notisen: öppna appen på Hem (där rundan startas med ett tryck). En redan öppen flik/app tas fram och flyttas dit. */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = safeUrl(event.notification.data && event.notification.data.url);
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
