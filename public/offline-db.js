// MIRAI offline DB (G6): Cache API для shell + IndexedDB для треков
const DB_NAME = 'mirai_offline';
const STORE = 'tracks';
let _db = null;
function db() {
  if (_db) return Promise.resolve(_db);
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains(STORE)) {
        const s = d.createObjectStore(STORE, { keyPath: 'id' });
        s.createIndex('savedAt', 'savedAt');
      }
    };
    r.onsuccess = () => { _db = r.result; res(_db); };
    r.onerror = () => rej(r.error);
  });
}
function tx(mode) { return db().then(d => d.transaction(STORE, mode).objectStore(STORE)); }
export const offline = {
  async putTrack(meta, blob) {
    const st = await tx('readwrite');
    return new Promise((res, rej) => {
      const req = st.put({ ...meta, blob, savedAt: Date.now() });
      req.onsuccess = () => res(true); req.onerror = () => rej(req.error);
    });
  },
  async getTrack(id) {
    const st = await tx('readonly');
    return new Promise((res, rej) => { const q = st.get(id); q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error); });
  },
  async list() {
    const st = await tx('readonly');
    return new Promise((res, rej) => {
      const q = st.getAll();
      q.onsuccess = () => { const items = (q.result || []).map(({ blob, ...m }) => m); res(items); };
      q.onerror = () => rej(q.error);
    });
  },
  async blobUrl(id) {
    const t = await this.getTrack(id);
    if (!t || !t.blob) return null;
    return URL.createObjectURL(t.blob);
  },
  async has(id) {
    const st = await tx('readonly');
    return new Promise((res) => { const q = st.getKey(id); q.onsuccess = () => res(q.result != null); q.onerror = () => res(false); });
  },
  async del(id) {
    const st = await tx('readwrite');
    return new Promise((res, rej) => { const q = st.delete(id); q.onsuccess = () => res(true); q.onerror = () => rej(q.error); });
  },
  async count() { return (await this.list()).length; },
  async usage() {
    if (navigator.storage?.estimate) {
      const e = await navigator.storage.estimate();
      return { used: e.usage || 0, quota: e.quota || 0 };
    }
    return { used: 0, quota: 0 };
  }
};
