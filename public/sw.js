// SW SELF-DESTRUCT: старый app-shell SW держал устаревшие файлы (cache-first).
// Этот скрипт стирает все кэши, разрегистрирует себя и перезагружает вкладку.
self.addEventListener('install', (e) => { e.waitUntil(self.skipWaiting()); });
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    } catch {}
    try {
      const cl = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
      await self.registration.unregister();
      cl.forEach(c => { try { c.navigate(c.url); } catch {} });
    } catch {}
  })());
});
