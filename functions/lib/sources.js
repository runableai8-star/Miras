// Miras source registry — one adapter per source, parallel search with short timeouts.
// Only public/official APIs and freely provided streams. No DRM circumvention, no paid access.
import { normalize, scoreCandidate, mergeDedupe } from './rank.js';
import { scSearch } from './sc.js';

const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36', 'Accept': 'application/json' };

async function jfetch(url, ms = 3000, headers = {}) {
  const r = await fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`status ${r.status}`);
  return r.json();
}

// ── Audius (public app, full-length) ──
let HOSTS = null, HOSTS_AT = 0;
async function audiusHosts() {
  if (HOSTS && Date.now() - HOSTS_AT < 3600000) return HOSTS;
  const hosts = [];
  try { const j = await jfetch('https://api.audius.co', 3000); if (Array.isArray(j.data)) hosts.push(...j.data); } catch {}
  if (!hosts.includes('https://discoveryprovider.audius.co')) hosts.push('https://discoveryprovider.audius.co');
  if (!hosts.includes('https://discoveryprovider2.audius.co')) hosts.push('https://discoveryprovider2.audius.co');
  HOSTS = hosts.slice(0, 8); HOSTS_AT = Date.now();
  return HOSTS;
}
async function audiusCall(path, qs = {}, tries = 3) {
  const hosts = await audiusHosts();
  const urlQs = new URLSearchParams({ app_name: 'mirai', ...qs }).toString();
  let lastErr = null;
  for (let i = 0; i < tries && i < hosts.length + 1; i++) {
    const h = hosts[i % hosts.length];
    try { return await jfetch(`${h}${path}?${urlQs}`, 4000); }
    catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('audius unreachable');
}
function audiusMap(t) {
  if (!t || !t.id) return null;
  const u = t.user || {}, art = t.artwork || {};
  return {
    id: `au_${t.id}`, sid: t.id, title: (t.title || '').trim(), artist: (u.name || u.handle || '—').trim(),
    dur: t.duration || 0, cover: art['480x480'] || art['150x150'] || '', genre: t.genre || '',
    plays: t.play_count || 0, full: true, preview30: false,
  };
}
async function audiusSearch(env, q, limit = 20) {
  const d = await audiusCall('/v1/tracks/search', { query: q });
  return (Array.isArray(d?.data) ? d.data : []).map(audiusMap).filter(Boolean).slice(0, limit);
}
async function audiusTrending(env, genre, limit = 30) {
  const qs = { limit: String(limit) };
  if (genre) qs.genre = genre;
  const d = await audiusCall('/v1/tracks/trending', qs);
  return (Array.isArray(d?.data) ? d.data : []).map(audiusMap).filter(Boolean);
}
export async function audiusTrack(sid) {
  const d = await audiusCall(`/v1/tracks/${encodeURIComponent(sid)}`, {});
  return audiusMap(d?.data);
}
export function audiusStreamUrl(sid) {
  return { host: 'https://discoveryprovider.audius.co', path: `/v1/tracks/${encodeURIComponent(sid)}/stream?app_name=mirai` };
}

// ── iTunes Search API (official, 30s previews, RU storefront first) ──
async function itunesSearch(env, q, country = 'RU', limit = 15) {
  const d = await jfetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=${limit}&country=${country}`, 3000);
  return (d.results || []).map(t => ({
    id: `it_${t.trackId}`, sid: String(t.trackId), title: (t.trackName || '').trim(), artist: (t.artistName || '').trim(),
    dur: Math.round((t.trackTimeMillis || 0) / 1000), cover: (t.artworkUrl100 || '').replace('100x100', '600x600'),
    genre: t.primaryGenreName || '', plays: 0, full: false, preview30: true, streamHint: t.previewUrl || '',
  })).filter(x => x.title);
}

// ── Deezer public search (30s previews) ──
async function deezerSearch(env, q, limit = 15) {
  const d = await jfetch(`https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=${limit}`, 3000);
  return (d.data || []).map(t => ({
    id: `dz_${t.id}`, sid: String(t.id), title: (t.title_short || t.title || '').trim(), artist: (t.artist?.name || '').trim(),
    dur: t.duration || 0, cover: (t.album?.cover_medium || '').replace('250x250', '500x500'),
    genre: '', plays: t.rank || 0, full: false, preview30: true, streamHint: t.preview || '',
  })).filter(x => x.title);
}

// ── Internet Archive (full-length, freely hosted audio) ──
async function archiveSearch(env, q, limit = 10) {
  const qs = `q=${encodeURIComponent(`(${q}) AND mediatype:(audio) AND format:(MP3)`)}&fl[]=identifier&fl[]=title&fl[]=creator&rows=${limit}&output=json`;
  const d = await jfetch(`https://archive.org/advancedsearch.php?${qs}`, 3500);
  const docs = (d.response?.docs || []).slice(0, 6);
  const out = [];
  for (const doc of docs) {
    try {
      const meta = await jfetch(`https://archive.org/metadata/${encodeURIComponent(doc.identifier)}`, 3000);
      const files = (meta.files || []).filter(f => /\.(mp3|ogg)$/i.test(f.name || '') && f.format && /MP3|Ogg/i.test(f.format));
      const f = files[0]; if (!f) continue;
      out.push({
        id: `ia_${doc.identifier}_${encodeURIComponent(f.name)}`, sid: `${doc.identifier}|${f.name}`,
        title: (doc.title || doc.identifier).trim(), artist: (Array.isArray(doc.creator) ? doc.creator[0] : doc.creator || 'Internet Archive').trim(),
        dur: Math.round(parseFloat(f.length || '0')) || 0, cover: `https://archive.org/services/img/${doc.identifier}`,
        genre: '', plays: 0, full: true, preview30: false,
      });
    } catch {}
  }
  return out;
}

// Openverse (CC-аудио всех нишевых источников) — расширяет охват поиска
export async function openverseSearch(env, q, limit = 8) {
  const r = await fetch(`https://api.openverse.org/v1/audio/?q=${encodeURIComponent(q)}&page_size=${Math.min(20, limit)}`, {
    headers: { 'User-Agent': 'mirai-app' }, signal: AbortSignal.timeout(2600),
  }).then(x => x.json()).catch(() => null);
  const out = [];
  for (const it of ((r && r.results) || [])) {
    const url = String(it.url || '');
    if (!/^https:\/\//.test(url) || !/\.(mp3|ogg|oga|wav|m4a|aac|opus)(\?|$)/i.test(url)) continue;
    const dur = Math.round((Number(it.duration) || 0) / 1000);
    out.push({
      id: 'ov_' + Math.abs([...url].reduce((h, c) => ((h << 5) - h + c.charCodeAt(0)) | 0, 7)).toString(36) + '~' + Math.min(60, url.length).toString(36),
      sid: url,
      title: String(it.title || q).slice(0, 110), artist: String(it.creator || 'Openverse').slice(0, 70),
      dur, cover: String((it.thumbnails && (it.thumbnails.full || it.thumbnails.medium)) || it.thumbnail || '').slice(0, 300),
      genre: '', plays: 0, full: true, preview30: false, streamHint: url,
    });
  }
  return out;
}

// ── registry ──
const REGISTRY = [
  { id: 'audius', search: audiusSearch, weight: 1.0 },
  { id: 'sc', search: scSearch, weight: 1.0 },
  { id: 'itunes', search: itunesSearch, weight: .8 },
  { id: 'deezer', search: deezerSearch, weight: .8 },
  { id: 'archive', search: archiveSearch, weight: .7 },
  { id: 'openverse', search: openverseSearch, weight: .75 },
];

const health = { audius: 1, sc: 1, itunes: 1, deezer: 1, archive: 1, openverse: 1 };
const breaker = {}; // id -> { openUntil, fails }

function sourceAvailable(id) {
  const b = breaker[id];
  if (b && b.openUntil > Date.now()) return false;
  return true;
}
function noteResult(id, ok) {
  health[id] = ok ? Math.min(1, health[id] + .1) : Math.max(.2, health[id] - .25);
  if (!ok) {
    const b = breaker[id] = breaker[id] || { fails: 0 };
    b.fails++;
    if (b.fails >= 3) b.openUntil = Date.now() + 180000; // 3 min cooldown
  } else if (breaker[id]) { breaker[id].fails = 0; }
}

// таймаут одного источника: без него медленный сайт валил весь поиск
function withTimeout(promise, ms, id) {
  return new Promise((resolve) => {
    const t = setTimeout(() => { noteResult(id, false); resolve([]); }, ms);
    Promise.resolve(promise).then(
      (v) => { clearTimeout(t); noteResult(id, true); resolve(v); },
      () => { clearTimeout(t); noteResult(id, false); resolve([]); }
    );
  });
}

// слияние+ранжирование без изменений
function finishSearch(all, query, limit) {
  const qn = normalize(query);
  for (const it of all) it._score = scoreCandidate(qn, it) * (it._w ?? 1);
  const merged = mergeDedupe(all);
  merged.sort((x, y) => y._score - x._score || (y.plays || 0) - (x.plays || 0));
  return merged.slice(0, limit);
}

export async function searchAll(env, query, { limit = 24, perSource = 12, timeout = 2200, specific, early = false } = {}) {
  const sources = REGISTRY.filter(s => sourceAvailable(s.id));
  const t0 = Date.now();
  const tasks = sources.map(s => withTimeout(
    (async () => {
      const items = specific?.[s.id] ? await specific[s.id](s) : await s.search(env, query, perSource);
      return items.map(x => ({ ...x, _w: s.weight, _src: s.id }));
    })(), timeout, s.id
  ));
  if (!early) {
    const settled = await Promise.allSettled(tasks);
    const all = [];
    for (const r of settled) if (r.status === 'fulfilled') all.push(...r.value);
    return finishSearch(all, query, limit);
  }
  // ранний выход: не ждём медленные источники, если быстрые уже дали достаточно
  const EARLY_MIN = Math.min(6, limit);      // сколько айтемов считать достаточным
  const EARLY_AFTER = 900;                   // мс, после которых разрешён ранний выход
  const HARD_STOP = 2600;                    // жёсткий предел ожидания
  let acc = [], done = 0, finished = false;
  return new Promise((resolve) => {
    const finish = () => { if (!finished) { finished = true; clearInterval(poll); resolve(finishSearch(acc, query, limit)); } };
    tasks.forEach((p, i) => p.then(v => {
      if (finished) return;
      acc = acc.concat(v); done++;
      const el = Date.now() - t0;
      if (done === tasks.length || (el >= EARLY_AFTER && acc.length >= EARLY_MIN)) finish();
    }).catch(() => { done++; if (done === tasks.length) finish(); }));
    // поллер: порог раннего выхода должен проверяться по времени, а не только в колбэках источников
    const poll = setInterval(() => { const el = Date.now() - t0; if (el >= EARLY_AFTER && acc.length >= EARLY_MIN) finish(); }, 80);
    setTimeout(finish, HARD_STOP);
  });
}

// resolve a playable stream for a unified track id (fallback chain handled by caller)
export async function resolveStream(env, item) {
  if (item.id.startsWith('au_')) {
    const o = audiusStreamUrl(item.sid);
    return { host: o.host, path: o.path, kind: 'full' };
  }
  if (item.id.startsWith('it_') || item.id.startsWith('dz_')) {
    return { kind: 'preview', hint: item.streamHint || '' };
  }
  if (item.id.startsWith('ia_')) {
    const [ident, file] = item.sid.split('|');
    return { host: 'https://archive.org', path: `/download/${encodeURIComponent(ident)}/${encodeURIComponent(file)}`, kind: 'full' };
  }
  return null;
}

export async function charts(env, tab) {
  if (tab === 'ru') {
    const items = await audiusTrending(env, null, 60);
    const ru = items.filter(t => /[а-яё]/i.test(t.title) || /[а-яё]/i.test(t.artist));
    return (ru.length ? ru : items).slice(0, 60);
  }
  if (tab === 'new') {
    const items = await audiusTrending(env, null, 60);
    return [...items].sort((a, b) => (b.id > a.id ? 1 : -1)).slice(0, 60);
  }
  if (tab === 'world') return audiusTrending(env, 'Electronic', 40).catch(() => audiusTrending(env, null, 40));
  return audiusTrending(env, null, 40);
}

export { audiusSearch, audiusTrending };
