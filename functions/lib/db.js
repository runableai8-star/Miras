// D1 storage layer — tables: users, pro, rate, counters, settings, history, favs, cache, kv, trending
const dayUTC = () => new Date().toISOString().slice(0, 10);
const minuteUTC = () => new Date().toISOString().slice(0, 16);
const now = () => Math.floor(Date.now() / 1000);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, nickname TEXT, nick_lc TEXT UNIQUE, tg_name TEXT, tg_photo TEXT, created INTEGER, updated INTEGER);
CREATE TABLE IF NOT EXISTS pro (uid TEXT PRIMARY KEY, until INTEGER);
CREATE TABLE IF NOT EXISTS rate (uid TEXT, k TEXT, n INTEGER, PRIMARY KEY (uid, k));
CREATE TABLE IF NOT EXISTS counters (uid TEXT, k TEXT, n INTEGER, PRIMARY KEY (uid, k));
CREATE TABLE IF NOT EXISTS settings (uid TEXT PRIMARY KEY, json TEXT);
CREATE TABLE IF NOT EXISTS history (uid TEXT, kind TEXT, ref TEXT, json TEXT, at INTEGER, PRIMARY KEY (uid, kind, ref));
CREATE TABLE IF NOT EXISTS favs (uid TEXT, track_id TEXT, json TEXT, at INTEGER, PRIMARY KEY (uid, track_id));
CREATE TABLE IF NOT EXISTS cache (k TEXT PRIMARY KEY, json TEXT, exp INTEGER);
CREATE TABLE IF NOT EXISTS kvstore (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS progress (uid TEXT, track_id TEXT, sec INTEGER, at INTEGER, PRIMARY KEY (uid, track_id));
`;

// ВАЖНО: нельзя кешировать D1-промис в глобале изолята — Cloudflare запрещает
// await промиса из другого запроса («created by a request that has already ended»).
// Флаг boolean безопасен: каждый вызов создаёт СВОЙ свежий промис (batch идемпотентен, IF NOT EXISTS).
let _schemaDone = false;
export async function init(env) {
  if (_schemaDone) return;
  try {
    await env.DB.batch(SCHEMA.split(';').map(s => s.trim()).filter(Boolean).map(sql => env.DB.prepare(sql)));
    _schemaDone = true;
  } catch (e) {
    // конкурентный batch того же isolate мог уже создать таблицы — это не ошибка
    if (!/exists|busy/i.test(String(e?.message || e))) throw e;
    _schemaDone = true;
  }
}

// ── users ──
export async function getUser(env, uid) {
  await init(env);
  const r = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(String(uid)).first();
  return r ? { id: r.id, nickname: r.nickname, tg_name: r.tg_name, tg_photo: r.tg_photo, created: r.created } : null;
}
export async function saveUser(env, uid, patch) {
  await init(env);
  await init(env);
  const cur = (await getUser(env, uid)) || {};
  const next = { ...cur, ...patch };
  await env.DB.prepare(`INSERT INTO users (id, nickname, nick_lc, tg_name, tg_photo, created, updated)
    VALUES (?1,?2,?3,?4,?5,?6,?7)
    ON CONFLICT(id) DO UPDATE SET nickname=excluded.nickname, nick_lc=COALESCE(excluded.nick_lc, users.nick_lc), tg_name=excluded.tg_name, tg_photo=excluded.tg_photo, updated=excluded.updated`)
    .bind(String(uid), next.nickname ?? null, next.nickname ? next.nickname.toLowerCase() : null, next.tg_name ?? null, next.tg_photo ?? null, cur.created || now(), now()).run();
  return next;
}
export async function nickTaken(env, lc, uid) {
  await init(env);
  const r = await env.DB.prepare('SELECT id FROM users WHERE nick_lc=?').bind(lc).first();
  return r && r.id !== String(uid);
}

// ── pro ──
export async function isPro(env, uid) {
  await init(env);
  const r = await env.DB.prepare('SELECT until FROM pro WHERE uid=?').bind(String(uid)).first();
  return !!(r && r.until > Date.now());
}
export async function grantPro(env, uid, days) {
  await init(env);
  const r = await env.DB.prepare('SELECT until FROM pro WHERE uid=?').bind(String(uid)).first();
  const base = r && r.until > Date.now() ? r.until : Date.now();
  const until = base + days * 86400000;
  await env.DB.prepare('INSERT INTO pro (uid, until) VALUES (?1, ?2) ON CONFLICT(uid) DO UPDATE SET until=excluded.until').bind(String(uid), until).run();
  return until;
}

// ── rate limit + daily search quota ──
export async function rateLimit(env, uid, endpoint, maxPerMin = 60) {
  await init(env);
  await init(env);
  const k = `${endpoint}:${minuteUTC()}`;
  const r = await env.DB.prepare('SELECT n FROM rate WHERE uid=? AND k=?').bind(String(uid), k).first();
  const n = r ? r.n : 0;
  if (n >= maxPerMin) return { ok: false, retry: 60 };
  await env.DB.prepare('INSERT INTO rate (uid, k, n) VALUES (?1,?2,1) ON CONFLICT(uid,k) DO UPDATE SET n=n+1').bind(String(uid), k).run();
  return { ok: true };
}
export async function searchUsed(env, uid) {
  await init(env);
  const r = await env.DB.prepare('SELECT n FROM counters WHERE uid=? AND k=?').bind(String(uid), `q:${dayUTC()}`).first();
  return r ? r.n : 0;
}
export async function bumpSearch(env, uid) {
  await init(env);
  await env.DB.prepare('INSERT INTO counters (uid, k, n) VALUES (?1,?2,1) ON CONFLICT(uid,k) DO UPDATE SET n=n+1')
    .bind(String(uid), `q:${dayUTC()}`).run();
}

// ── settings ──
export async function getSettings(env, uid) {
  await init(env);
  const r = await env.DB.prepare('SELECT json FROM settings WHERE uid=?').bind(String(uid)).first();
  return r ? JSON.parse(r.json) : null;
}
export async function saveSettings(env, uid, s) {
  await init(env);
  const j = JSON.stringify(s);
  await env.DB.prepare('INSERT INTO settings (uid, json) VALUES (?1,?2) ON CONFLICT(uid) DO UPDATE SET json=excluded.json').bind(String(uid), j).run();
  return s;
}

// ── history & favorites (kind: 'play' | 'search') ──
export async function pushHistory(env, uid, kind, ref, item, max = 60) {
  await init(env);
  await init(env);
  await env.DB.prepare('INSERT INTO history (uid, kind, ref, json, at) VALUES (?1,?2,?3,?4,?5) ON CONFLICT(uid,kind,ref) DO UPDATE SET json=excluded.json, at=excluded.at')
    .bind(String(uid), kind, String(ref).slice(0, 160), JSON.stringify(item), Date.now()).run();
}
export async function listHistory(env, uid, kind, limit = 50) {
  await init(env);
  const r = await env.DB.prepare('SELECT json FROM history WHERE uid=? AND kind=? ORDER BY at DESC LIMIT ?').bind(String(uid), kind, limit).all();
  return (r.results || []).map(x => JSON.parse(x.json));
}
export async function delHistoryOne(env, uid, kind, ref) {
  await init(env);
  await env.DB.prepare('DELETE FROM history WHERE uid=? AND kind=? AND ref=?').bind(String(uid), kind, String(ref).slice(0, 160)).run();
}
export async function clearHistory(env, uid) {
  await init(env);
  await env.DB.prepare('DELETE FROM history WHERE uid=?').bind(String(uid)).run();
}
export async function toggleFav(env, uid, track) {
  await init(env);
  await init(env);
  const r = await env.DB.prepare('SELECT json FROM favs WHERE uid=? AND track_id=?').bind(String(uid), String(track.id)).first();
  if (r) { await env.DB.prepare('DELETE FROM favs WHERE uid=? AND track_id=?').bind(String(uid), String(track.id)).run(); return { fav: false }; }
  await env.DB.prepare('INSERT INTO favs (uid, track_id, json, at) VALUES (?1,?2,?3,?4)')
    .bind(String(uid), String(track.id), JSON.stringify({ id: track.id, title: track.title, artist: track.artist, dur: track.dur, cover: track.cover }), Date.now()).run();
  return { fav: true };
}
export async function listFavs(env, uid) {
  await init(env);
  const r = await env.DB.prepare('SELECT json FROM favs WHERE uid=? ORDER BY at DESC LIMIT 200').bind(String(uid)).all();
  return (r.results || []).map(x => JSON.parse(x.json));
}

// ── generic cache / kvstore ──
export async function cacheGet(env, key) {
  await init(env);
  const r = await env.DB.prepare('SELECT json FROM cache WHERE k=?1 AND exp>?2').bind(key, now()).first();
  return r ? JSON.parse(r.json) : null;
}
export async function cacheDel(env, key) {
  await init(env);
  await env.DB.prepare('DELETE FROM cache WHERE k=?1').bind(key).run();
}
export async function cachePut(env, key, val, ttlSec) {
  await init(env);
  await init(env);
  await env.DB.prepare('INSERT INTO cache (k, json, exp) VALUES (?1,?2,?3) ON CONFLICT(k) DO UPDATE SET json=excluded.json, exp=excluded.exp')
    .bind(key, JSON.stringify(val), now() + Math.max(60, ttlSec)).run();
}
export async function kvSet(env, key, val, noExpire = true) {
  await init(env);
  await init(env);
  await env.DB.prepare('INSERT INTO kvstore (k, v) VALUES (?1,?2) ON CONFLICT(k) DO UPDATE SET v=excluded.v').bind(key, JSON.stringify(val)).run();
}
export async function kvGet(env, key) {
  await init(env);
  const r = await env.DB.prepare('SELECT v FROM kvstore WHERE k=?').bind(key).first();
  return r ? JSON.parse(r.v) : null;
}
export async function kvDelete(env, key) {
  await init(env);
  await env.DB.prepare('DELETE FROM kvstore WHERE k=?').bind(key).run();
}

// ── stats & progress ──
export async function userStats(env, uid) {
  const played = await env.DB.prepare(`SELECT n FROM counters WHERE uid=? AND k=?`).bind(String(uid), 'played').first();
  const secs = await env.DB.prepare(`SELECT n FROM counters WHERE uid=? AND k=?`).bind(String(uid), 'listen_sec').first();
  const favs = await env.DB.prepare(`SELECT COUNT(*) c FROM favs WHERE uid=?`).bind(String(uid)).first();
  return { played: played?.n || 0, hours: Math.round((secs?.n || 0) / 360) / 10, favs: favs?.c || 0 };
}
export async function bumpPlayed(env, uid, secs) {
  await init(env);
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO counters (uid, k, n) VALUES (?1,'played',1) ON CONFLICT(uid,k) DO UPDATE SET n=n+1`).bind(String(uid)),
    env.DB.prepare(`INSERT INTO counters (uid, k, n) VALUES (?1,'listen_sec',?2) ON CONFLICT(uid,k) DO UPDATE SET n=n+?2`).bind(String(uid), Math.max(0, Math.min(600, secs | 0))),
  ]);
}
export async function setProgress(env, uid, trackId, sec) {
  await init(env);
  await env.DB.prepare(`INSERT INTO progress (uid, track_id, sec, at) VALUES (?1,?2,?3,?4)
    ON CONFLICT(uid, track_id) DO UPDATE SET sec=excluded.sec, at=excluded.at`)
    .bind(String(uid), String(trackId).slice(0, 140), Math.max(0, Math.min(36000, sec | 0)), Date.now()).run();
}
export async function getProgress(env, uid, trackId) {
  const r = await env.DB.prepare(`SELECT sec FROM progress WHERE uid=? AND track_id=?`).bind(String(uid), String(trackId).slice(0, 140)).first();
  return r ? r.sec : 0;
}

export async function notifyUsers(env, limit = 100) {
  await init(env);
  const r = await env.DB.prepare(`SELECT uid FROM settings WHERE json LIKE '%"notify":true%' LIMIT ?`).bind(limit).all();
  return (r.results || []).map(x => x.uid);
}
