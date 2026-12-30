// Lets the site be installed as an app. Always prefers the network, so weather is never silently old.
const CACHE = 'site-5';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || /^\/(api|photo|admin)/.test(url.pathname)) return;
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return res;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) ?? Response.error()));
});

// A push arrives without words, so the phone asks the site what to show. Something must always be shown.
self.addEventListener('push', (e) => e.waitUntil((async () => {
  let item = null;
  try {
    const sub = await self.registration.pushManager.getSubscription();
    const res = await fetch('/api/push-show', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) });
    if (res.ok) item = await res.json();
  } catch { /* the general words below are shown */ }
  await self.registration.showNotification(item?.title ?? 'יש עדכון חדש באתר', { body: item?.body || 'ביתר WEATHER', icon: '/img/icon-192.png', tag: item?.topic ?? 'site', dir: 'rtl', lang: 'he', data: item?.url ?? '/' });
})()));
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.openWindow(e.notification.data));
});
