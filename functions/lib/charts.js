// MIRAI charts v2 — ТОЛЬКО реальные источники (спека Master Build)
// Россия = Apple Music RU RSS (fallback: Deezer RU editorial → Audius ru-фильтр)
// Мир    = Deezer chart/0 (global) → Apple Music global RSS
// Новое  = Apple Music «New releases» RSS (альбомы/синглы ≤30 дней по построению подборки)
// Страна = Apple Music RSS по коду страны (реальный чарт страны)
// TikTok = надёжного публичного API НЕТ → блок «Вирусное» строится из реальных данных Мирай (trending:main) и подписывается «данные Мирай»
// Снапшоты: слоты 06:00/15:00 UTC (= 09:00/18:00 МСК), lazy-lock в kvstore, движение по prev-снапшоту
import { audiusTrending } from './sources.js';

const jf = async (url, ms = 6000) => {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { signal: c.signal, cf: { cacheTtl: 900, cacheEverything: true } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
};
const clip = (s, n = 90) => String(s || '').slice(0, n);

function appleFromFeed(entry, i) {
  const name = clip(entry.name), artist = clip(entry.artistName);
  return {
    id: `ap_${i}_${(entry.id || '').toString().slice(-10)}`,
    title: name, artist,
    dur: 0,
    cover: entry.artwork?.url ? String(entry.artwork.url).replace('{w}x{h}', '320x320').replace('{f}', 'jpg') : '',
    source: 'Apple Music',
    chartMeta: { pos: i + 1, src: 'Apple Music', album: clip(entry.albumName || '', 60) }
  };
}
function deezerFromApi(t, i) {
  return {
    id: `dz_${t.id}`, title: clip(t.title), artist: clip(t.artist?.name), dur: Math.round((t.duration || 0)),
    cover: t.album?.cover_medium || '', source: 'Deezer',
    chartMeta: { pos: i + 1, src: 'Deezer' }
  };
}

const appleChart = async (cc) => {
  const d = await jf(`https://rss.applemarketingtools.com/api/v2/${cc}/music/most-played/50/songs.json`);
  const feed = d?.feed?.results || [];
  if (!feed.length) throw new Error('apple feed empty');
  return feed.map((e, i) => appleFromFeed(e, i));
};
// «Новое» — только треки/альбомы с releaseDate в пределах 30 дней (честная сборка из реальных данных)
const CUTOFF_DAYS = 30;
const within = (iso) => {
  if (!iso) return false;
  const d = Date.parse(iso);
  if (Number.isNaN(d)) return false;
  return Date.now() - d <= CUTOFF_DAYS * 86400000;
};
const itunesTopSongs = async (cc = 'us', limit = 200) => {
  const r = await fetch(`https://itunes.apple.com/${cc}/rss/topsongs/limit=${limit}/json`, { signal: AbortSignal.timeout(8000), cf: { cacheTtl: 3600, cacheEverything: true } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const d = await r.json();
  const ens = d?.feed?.entry || [];
  return ens.map((e, i) => ({
    id: `it_${i}_${e?.id?.attributes?.['im:id'] || i}`,
    title: clip(e?.title?.label),
    artist: clip(e?.['im:artist']?.label),
    dur: Math.round((e?.['im:duration']?.label ? e['im:duration'].label : 0) / 1000) || 0,
    cover: (e?.['im:image'] || [])[2]?.label || '',
    source: 'Apple Music',
    chartMeta: { src: 'Apple Music', date: (e?.['im:releaseDate'] || {}).label || '' }
  })).filter(t => t.title && within(t.chartMeta.date));
};
const deezerSelection = async (limit = 20) => {
  const sel = await jf(`https://api.deezer.com/editorial/0/selection?limit=${limit}`);
  const albums = (sel?.data || []).filter(a => a?.type === 'album').slice(0, 12);
  const looked = await Promise.all(albums.map(async (a) => {
    try {
      const al = await jf(`https://api.deezer.com/album/${a.id}`, 5000);
      const date = al?.release_date || '';
      if (!date || !within(date)) return null;
      return {
        id: `dzn_${a.id}`, title: clip(al.title), artist: clip(al.artist?.name), dur: 0,
        cover: al.cover_medium || '', source: 'Deezer · релизы',
        chartMeta: { src: 'Deezer', date }
      };
    } catch { return null; }
  }));
  return looked.filter(Boolean);
};
const appleNew = async (cc = 'us') => {
  const [its, dzn] = await Promise.all([
    itunesTopSongs(cc, 200).catch(() => []),
    deezerSelection(20).catch(() => [])
  ]);
  const seen = new Set(); const out = [];
  for (const t of [...its, ...dzn]) {
    if (seen.has(t.title.toLowerCase() + '|' + t.artist.toLowerCase())) continue;
    seen.add(t.title.toLowerCase() + '|' + t.artist.toLowerCase());
    out.push(t);
  }
  out.forEach((t, i) => t.chartMeta.pos = i + 1);
  if (!out.length) throw new Error('no fresh releases found');
  return out;
};
const deezerChart = async () => {
  const d = await jf('https://api.deezer.com/chart/0/tracks?limit=50');
  const data = d?.data || [];
  if (!data.length) throw new Error('deezer empty');
  return data.map((t, i) => deezerFromApi(t, i));
};

// ── сборка табов с честным fallback-порядком ──
async function buildRu() {
  try { return { items: await appleChart('ru'), src: 'Apple Music · Россия', meta: { source: 'Apple Music RU' } }; }
  catch {
    try {
      const d = await jf('https://api.deezer.com/chart/ru/tracks?limit=50');
      if (d?.data?.length) return { items: d.data.map((t, i) => deezerFromApi(t, i)), src: 'Deezer · Россия', meta: { source: 'Deezer RU' } };
    } catch {}
    const au = await audiusTrending(null, null, 50).catch(() => []);
    return { items: au.filter(t => /[а-яё]/i.test(t.title || '') || /[а-яё]/i.test(t.artist || '')).slice(0, 50), src: 'Audius · русские треки', meta: { source: 'Audius (fallback)' } };
  }
}
async function buildWorld() {
  try { return { items: await deezerChart(), src: 'Deezer · чарт мира', meta: { source: 'Deezer Global' } }; }
  catch { return { items: await appleChart('us'), src: 'Apple Music · мир', meta: { source: 'Apple Music Global' } }; }
}
async function buildNew() {
  try { return { items: await appleNew('us'), src: 'Apple Music · релизы', meta: { source: 'Apple Music New' } }; }
  catch {
    const au = await audiusTrending(null, null, 50).catch(() => []);
    return { items: au, src: 'Audius · новые', meta: { source: 'Audius (fallback)' } };
  }
}
async function buildCountry(cc) {
  const code = (/^[a-z]{2}$/.test(cc) ? cc : 'us');
  try { return { items: await appleChart(code), src: `Apple Music · ${code.toUpperCase()}`, meta: { source: `Apple Music ${code.toUpperCase()}` } }; }
  catch { return { items: await deezerChart(), src: 'Deezer · мир', meta: { source: 'Deezer (fallback)' } }; }
}

// Слоты = 2 снапшота в день: 06:00 UTC = 09:00 МСК (слот 'am'), 15:00 UTC = 18:00 МСК (слот 'pm')
// h<6 UTC → ещё вчера pm; 6..14 → am; 15..23 → pm
export function chartSlot(date = new Date()) {
  const h = date.getUTCHours();
  const day = date.toISOString().slice(0, 10);
  if (h < 6) {
    const d = new Date(day + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() - 1);
    return `${d.toISOString().slice(0, 10)}:pm`;
  }
  return `${day}:${h < 15 ? 'am' : 'pm'}`;
}
function prevSlot(slot) {
  const [dayStr, tag] = slot.split(':');
  if (tag === 'pm') return `${dayStr}:am`;
  const d = new Date(dayStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return `${d.toISOString().slice(0, 10)}:pm`;
}
export function slotLabel(slot) {
  const [d, tag] = String(slot || '').split(':');
  return tag === 'am' ? `${d} 09:00 МСК` : tag === 'pm' ? `${d} 18:00 МСК` : '';
}

function withDelta(items, prevItems) {
  const prevPos = new Map((prevItems || []).map((t, i) => [t.id, i + 1]));
  items.forEach((t, i) => {
    const cm = t.chartMeta || (t.chartMeta = {});
    cm.pos = i + 1;
    const pp = prevPos.get(t.id);
    if (pp == null) cm.delta = 'new';
    else { const d = pp - (i + 1); cm.delta = d > 0 ? 'up' : d < 0 ? 'down' : 'same'; cm.move = Math.abs(d); }
  });
  return items;
}

// основная точка входа: build+snap
export async function chartsV2(env, db, tab, country) {
  let out;
  if (tab === 'ru') out = await buildRu();
  else if (tab === 'world') out = await buildWorld();
  else if (tab === 'new') out = await buildNew();
  else if (tab === 'country') out = await buildCountry(country || 'us');
  else out = null; // viral — отдельно
  if (!out || !out.items?.length) return null;

  const slot = chartSlot();
  const key = `chartsnap:${tab}:${country || ''}:${slot}`;
  let snap = await db.kvGet(env, key);
  if (!snap || !Array.isArray(snap.items) || !snap.items.length) {
    // lazy-lock: пишем снапшот один раз (гонка безопасна — пишем одинаковые данные)
    snap = { items: out.items, src: out.src, at: Date.now(), slot };
    await db.kvSet(env, key, snap);
  }
  const prev = await db.kvGet(env, `chartsnap:${tab}:${country || ''}:${prevSlot(slot)}`);
  const items = withDelta(JSON.parse(JSON.stringify(snap.items)), prev?.items);
  return { items, src: snap.src || out.src, meta: { ...out.meta, slot, snapAt: snap.at, prev: !!prev, source: out.meta?.source } };
}

export { buildRu, buildWorld, buildNew, buildCountry, appleChart, appleNew, deezerChart };
