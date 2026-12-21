const V = "20261221104432", APP = 'app-' + V, TILES = 'tiles', MAX_TILES = 4000;
const SHELL = ["/", "/static/style.css?v=20261221104432", "/static/snapshot.js?v=20261221104432", "/static/app.js?v=20261221104432", "/static/icon.svg", "/manifest.webmanifest", "/static/icons/icon-192.png", "/static/icons/icon-512.png", "/static/icons/icon-maskable-512.png", "/data/meta.json", "/data/events.json", "/data/places.json", "/data/ics.json"];
self.addEventListener('install', e => e.waitUntil(caches.open(APP).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('app-') && k !== APP).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));
async function networkFirst(req, key) {
  const c = await caches.open(APP);
  try { const r = await fetch(req); if (r.ok) c.put(key || req, r.clone()); return r; }
  catch (err) { const hit = await c.match(key || req, {ignoreSearch: !!key}); if (hit) return hit; throw err; }
}
async function cacheFirst(req, name) {
  const c = await caches.open(name), hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok || r.type === 'opaque') {
    c.put(req, r.clone());
    if (name === TILES && Math.random() < 0.02) c.keys().then(ks => ks.slice(0, Math.max(0, ks.length - MAX_TILES)).forEach(k => c.delete(k)));
  }
  return r;
}
async function ics(id) {
  const r = await networkFirst(new Request('/data/ics.json')), body = (await r.json())[id];
  if (!body) return new Response('', {status: 404});
  return new Response(body, {headers: {'Content-Type': 'text/calendar; charset=utf-8',
                                       'Content-Disposition': `attachment; filename="event-${id}.ics"`}});
}
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  if (url.origin === location.origin) {
    const m = /^\/e\/(\d+)\.ics$/.exec(url.pathname);
    if (m) e.respondWith(ics(m[1]));
    else if (req.mode === 'navigate') e.respondWith(networkFirst(req, '/'));  // /e/12 and /p/7 are the same page
    else if (url.pathname.startsWith('/data/')) e.respondWith(networkFirst(req));
    else e.respondWith(cacheFirst(req, APP));                                 // versioned (?v=), icons, manifest
  } else if (url.hostname === 'tiles.openfreemap.org') {
    e.respondWith(url.pathname.endsWith('.json') ? networkFirst(req) : cacheFirst(req, TILES));
  } else if (/^(unpkg\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(url.hostname)) {
    e.respondWith(cacheFirst(req, APP));                                      // pinned versions
  }
});
