// Service Worker: empfängt Push-Nachrichten und öffnet beim Antippen die passende Seite
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Steel Circuit', body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Steel Circuit', {
    body: d.body || '', tag: d.tag || undefined, renotify: !!d.tag,
    icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: d.url || './' },
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if ('focus' in c) { await c.navigate(url).catch(() => {}); return c.focus(); } }
    return self.clients.openWindow(url);
  })());
});

// Immer die neueste Version der Seite laden: Dateien der Seite werden bei jedem Aufruf beim Server
// nachgefragt (kostet bei unveränderten Dateien fast nichts). Ohne Netz kommt die zuletzt geladene Fassung.
const CACHE = 'steel-circuit-files';
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok && res.type === 'basic') { const c = await caches.open(CACHE); c.put(req, res.clone()).catch(() => {}); }
      return res;
    } catch {
      const hit = await caches.match(req);
      if (hit) return hit;
      throw new Error('offline');
    }
  })());
});
