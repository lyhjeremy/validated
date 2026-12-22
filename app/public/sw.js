// Keeps the app and its data usable without a signal. Pages and data come from the network when it answers.
const CACHE = 'validated-3';
const BASE = '/validated/';
self.addEventListener('install', (e) => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  const html = await (await fetch(BASE, { cache: 'reload' })).text();
  const assets = [...html.matchAll(/(?:src|href)="(\/validated\/assets\/[^"]+)"/g)].map((m) => m[1]);
  const css = await Promise.all(assets.filter((a) => a.endsWith('.css')).map(async (a) => (await fetch(a)).text()));
  const fonts = css.flatMap((t) => [...t.matchAll(/url\((\/validated\/assets\/[^)]+\.woff2)\)/g)].map((m) => m[1]));
  await cache.addAll([BASE, `${BASE}data.json`, ...assets, ...fonts]);
  await self.skipWaiting();
})()));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('validated-') && key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('.pmtiles') || !url.pathname.startsWith(BASE)) return;
  const hashed = url.pathname.startsWith(`${BASE}assets/`);
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Pages ask for scripts with an Origin header and the install step did not; a server's Vary header must not hide the copy.
    const kept = await cache.match(e.request, { ignoreSearch: true, ignoreVary: true });
    if (hashed && kept) return kept;
    try {
      const res = await fetch(e.request, { signal: AbortSignal.timeout(4000) });
      if (res.ok) await cache.put(e.request, res.clone());
      return res;
    } catch (err) {
      const fallback = kept ?? (e.request.mode === 'navigate' ? await cache.match(BASE, { ignoreVary: true }) : undefined);
      if (fallback) return fallback;
      throw err;
    }
  })());
});

// A reminder arrives with no text; the words come from what this phone saved when it was set.
self.addEventListener('push', (e) => e.waitUntil((async () => {
  const saved = await (await caches.open('reminder-validated')).match(`${BASE}reminder.json`);
  const note = saved ? await saved.json() : null;
  const minutes = note ? Math.round((note.walkBy - Date.now()) / 60000) : 0;
  await self.registration.showNotification(minutes > 2 ? `Walk back to your car in ${minutes} min` : 'Time to walk back to your car', { body: note?.name ?? '', tag: 'validated', renotify: true, icon: `${BASE}icon-192.png` });
})()));
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' });
    await (open ? open.focus() : self.clients.openWindow(BASE));
  })());
});
