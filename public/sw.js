// MIRAI Service Worker (G6): app-shell cache + GET-API network-first fallback
const SHELL = 'mirai-shell-v1';
const SHELL_ASSETS = [
  '/', '/index.html', '/styles.css', '/app.js', '/icons.svg', '/manifest.webmanifest',
  '/fonts/onest-400.woff2', '/fonts/onest-600.woff2', '/fonts/unbounded-500.woff2', '/fonts/unbounded-700.woff2',
  '/fonts/marck-script-cyr.woff2', '/fonts/cormorant-cyr.woff2',
  '/icons/icon-192.png', '/icons/icon-512.png', '/favicon.svg'
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_ASSETS).catch(() => {})).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim())
  );
});
const CACHEABLE_API = ['/api/charts', '/api/lyrics', '/api/trackday', '/api/trending'];
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin !== location.origin) return;
  // стримы никогда не кэшируем
  if (url.pathname.startsWith('/api/stream')) return;
  if (url.pathname.startsWith('/api/')) {
    const ok = CACHEABLE_API.some(p => url.pathname.startsWith(p));
    if (!ok) return;
    e.respondWith((async () => {
      try {
        const fresh = await fetch(e.request);
        if (fresh.ok) {
          const c = await caches.open('mirai-api-v1');
          c.put(e.request, fresh.clone());
        }
        return fresh;
      } catch {
        const hit = await caches.match(e.request);
        if (hit) return hit;
        return new Response(JSON.stringify({ error: { code: 503, msg: 'Нет сети' } }), { status: 503, headers: { 'Content-Type': 'application/json' } });
      }
    })());
    return;
  }
  // shell: cache-first
  e.respondWith((async () => {
    const hit = await caches.match(e.request, { ignoreSearch: false });
    if (hit) return hit;
    try {
      const fresh = await fetch(e.request);
      if (fresh.ok && fresh.type === 'basic') {
        const c = await caches.open(SHELL);
        c.put(e.request, fresh.clone());
      }
      return fresh;
    } catch {
      const fallback = await caches.match('/index.html');
      return fallback || new Response('offline', { status: 503 });
    }
  })());
});
