/*
 * Offline-Betrieb: Beim ersten Besuch wird alles gespeichert, was zum Spielen
 * gegen KI nötig ist (Liste: precache.json, erzeugt von tools/index.mjs).
 * Online hat das Netz Vorrang, damit Aktualisierungen sofort ankommen.
 */
const CACHE = 'kartenkammer-8afb84c3aa';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const list = await (await fetch('precache.json', { cache: 'no-store' })).json();
    await Promise.all(['./', ...list].map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});
// Weitere Sprachen kommen erst dazu, wenn jemand sie wählt (app/i18n.js). Schon Gespeichertes bleibt, wie es ist.
self.addEventListener('message', (event) => {
  const lang = event.data?.sprache; if (typeof lang !== 'string') return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE); const all = await (await fetch('sprachen/index.json', { cache: 'no-store' })).json(); if (!Object.hasOwn(all, lang)) return;
    await Promise.all([...all[lang].dateien.map((f) => `sprachen/${lang}/${f}`), ...(all[lang].schriften || [])].map(async (u) => { if (!await cache.match(u)) await cache.add(new Request(u, { cache: 'reload' })); }));
  })().catch(() => {}));
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || /\/(health|ws)$/.test(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE); const key = event.request.mode === 'navigate' ? './' : event.request;
    const net = fetch(event.request).then((r) => { if (r.ok && r.type === 'basic') cache.put(key, r.clone()); return r; });
    const slow = new Promise((resolve) => { setTimeout(resolve, 2500); });
    try { const first = await Promise.race([net, slow]); if (first) return first; } catch { /* offline */ }
    return (await cache.match(key, { ignoreSearch: true })) || net;
  })());
});
