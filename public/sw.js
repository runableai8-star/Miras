// Miras SW v79: shell SWR + covers cache-first + лёгкие API-чтения SWR(60с)
const VER = 'v79';
const SHELL = ['liquid-glass.js?v=1'];
self.addEventListener('install', (e) => { self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => !k.startsWith('miras-')).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});
const API_CACHE_OK = /^\/api\/(charts|ui|favorites|pl|history|lyrics|cards)/;
const API_NEVER = /^\/api\/(search|track|stream|progress|me|settings|log|guest)/;
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (API_NEVER.test(url.pathname)) return;
  // обложки: cache-first (per-user локальные всё равно не заходят сюда)
  if (url.pathname.startsWith('/api/cover/')) {
    e.respondWith(caches.open('miras-cov-' + VER).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      try {
        const r = await fetch(req);
        if (r.ok) c.put(req, r.clone());
        return r;
      } catch { return hit || Response.error(); }
    }));
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    if (!API_CACHE_OK.test(url.pathname)) return;
    e.respondWith((async () => {
      const c = await caches.open('miras-api-' + VER);
      const hit = await c.match(req);
      const fresh = hit && (Date.now() - Number(hit.headers.get('sw-date') || 0) < 60000);
      const net = fetch(req).then(async (r) => {
        if (r.ok) {
          const copy = r.clone();
          const h = new Headers(copy.headers);
          h.set('sw-date', String(Date.now()));
          await c.put(req, new Response(await copy.blob(), { status: copy.status, headers: h }));
        }
        return r;
      }).catch(() => null);
      if (fresh) { net.catch(() => {}); return hit; }
      const res = await net;
      return res || hit || Response.error();
    })());
    return;
  }
  // статика: SWR (включая версионированные ?v=)
  if (/\.(js|css|woff2|png|jpg|svg|webp)$/.test(url.pathname) || SHELL.includes(url.pathname + (url.search || ''))) {
    e.respondWith((async () => {
      const c = await caches.open('miras-st-' + VER);
      const hit = await c.match(req);
      const net = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => null);
      if (hit) { net.then(() => {}).catch(() => {}); return hit; }
      const res = await net;
      return res || Response.error();
    })());
  }
});
