// Miras API router — Pages Function /api/* (D1 storage, Workers AI voice, source registry)
import { validateInitData, streamToken, verifyStreamToken } from '../lib/auth.js';
import { sendAudioSmart } from '../lib/audiosend.js';
import * as db from '../lib/db.js';
import { searchAll, resolveStream, charts as chartsFn, audiusTrack, audiusSearch } from '../lib/sources.js';
import { chartsV2, chartSlot, slotLabel } from '../lib/charts.js';
import { scStream, scResolve, scTrackMeta, scWarm, isSoundCloudUrl } from '../lib/sc.js';
import { variants, normalize, scoreCandidate } from '../lib/rank.js';
import { parseLrc } from '../lib/lrc.js';
import { FREE_SEARCH_LIMIT, FREE_EFFECTS, ALL_EFFECTS, PRO_PLANS, NICK_RE, TTL, OWNER, PL_LIMITS, SENDTRACK_RATE, TIMING_TTL_DAYS, COVER_SIZES } from '../config.js';
import { FREE_OFFLINE_LIMIT } from '../config.js';
import { vsbTrack, vsbDownload } from '../lib/vsb.js';

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
});
const ru = (msg, code = 400) => json({ error: { code, msg } }, code);
const isImgSrc = (v) => typeof v === 'string' && (v.startsWith('http://') || v.startsWith('https://') || v.startsWith('data:image/'));
async function modLog(env, uid, text) {
  try {
    const log = (await db.kvGet(env, 'modlog')) || [];
    log.unshift({ t: Date.now(), uid: String(uid).slice(0, 20), text: String(text).slice(0, 160) });
    await db.kvSet(env, 'modlog', log.slice(0, 80));
  } catch {}
}

function cors(req, extra = {}) {
  const o = req.headers.get('origin') || '';
  const allow = ['https://web.telegram.org', 'https://telegram.org'];
  const h = {
    'Access-Control-Allow-Origin': (allow.includes(o) || (o && o.includes('.pages.dev'))) ? o : 'null',
    'Access-Control-Allow-Headers': 'Content-Type, X-Init-Data',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
    'Access-Control-Max-Age': '86400',
    ...extra,
  };
  return h;
}

// §5: правки метаданных треков модератором (kvstore 'trackover': id -> {title, artist, cover})
function overApply(map, t) {
  if (!t || !map) return t;
  const o = map[t.id];
  if (!o) return t;
  return { ...t, title: o.title || t.title, artist: o.artist || t.artist, cover: o.cover || t.cover };
}
function overApplyAll(map, items) {
  if (!Array.isArray(items)) return items;
  return items.map(t => overApply(map, t));
}

function publicTrack(t) {
  if (t && (t.id || '').startsWith('dz_')) t = { ...t, preview: true, src: 'deezer-preview' };
  if (t && (t.id || '').startsWith('it_')) t = { ...t, preview: true, src: 'itunes-preview' };
  if (t && (t.id || '').startsWith('dz_')) t = { ...t, preview: true, src: 'deezer-preview' };
  if (t && (t.id || '').startsWith('it_')) t = { ...t, preview: true, src: 'itunes-preview' };
  if (t && (t.id || '').startsWith('dz_')) t = { ...t, preview: true, src: 'deezer-preview' };
  if (t && (t.id || '').startsWith('it_')) t = { ...t, preview: true, src: 'itunes-preview' };
  if (t && (t.id || '').startsWith('dz_')) t = { ...t, preview: true, src: 'deezer-preview' };
  if (t && (t.id || '').startsWith('it_')) t = { ...t, preview: true, src: 'itunes-preview' };
  if (t && (t.id || '').startsWith('dz_')) t = { ...t, preview: true, src: 'deezer-preview' };
  if (t && (t.id || '').startsWith('it_')) t = { ...t, preview: true, src: 'itunes-preview' };
  if (!t) return t;
  const { streamHint, sid, _src, _w, _score, ia, ...rest } = t;
  return rest; // never expose internal source names or raw stream hints
}

// ── guest web-session helpers (HMAC на STREAM_SECRET; токен бота не участвует) ──
function b64uFromBytes(buf) {
  let bin = '';
  const b = new Uint8Array(buf);
  for (let i = 0; i < b.length; i++) bin += String.fromCharCode(b[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function bytesFromB64u(str) {
  const pad = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(pad + '='.repeat((4 - (pad.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function guestHmac(env, payload) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('guest::' + env.STREAM_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64uFromBytes(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)));
}
async function guestUidFromSess(env, sess) {
  try {
    const m = /^g\.([a-z0-9]{4,20})\.([A-Za-z0-9_-]+)$/.exec(String(sess || ''));
    if (!m) return null;
    const sig = await guestHmac(env, 'guest:' + m[1]);
    // constant-time-ish compare
    if (sig.length !== m[2].length) return null;
    let diff = 0;
    for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ m[2].charCodeAt(i);
    return diff === 0 ? m[1] : null;
  } catch { return null; }
}

export async function onRequest({ request, env, params, waitUntil }) {
  globalThis.__wU = waitUntil || ((p) => {});
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request) });
  if (!env.BOT_TOKEN || !env.STREAM_SECRET) return ru('Сервис настраивается, зайдите чуть позже', 503);
  const rawRoute = params.route;
  const route = (Array.isArray(rawRoute) ? rawRoute.join('/') : String(rawRoute || '')).replace(/\/+$/, '');
  const url = new URL(request.url);
  const method = request.method;

  try {
    // temp: мост для входа в Telegram (qr-токен из песочницы), удалить после настройки
    if (route === 'qrtoken') {
      const k = url.searchParams.get('k');
      if (k !== env.WEBHOOK_SECRET) return json({ ok: false }, 403);
      if (method === 'POST') {
        const b = await request.json().catch(() => ({}));
        if (!b.token || String(b.token).length > 300) return json({ ok: false }, 400);
        const qr = String(b.qr || '').slice(0, 12000);
        await env.DB.prepare('CREATE TABLE IF NOT EXISTS qrstate (id INTEGER PRIMARY KEY CHECK (id=1), token TEXT, ts INTEGER)').run();
        try { await env.DB.prepare('ALTER TABLE qrstate ADD COLUMN qr TEXT').run(); } catch {}
        await env.DB.prepare('INSERT INTO qrstate (id, token, ts, qr) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET token=excluded.token, ts=excluded.ts, qr=excluded.qr').bind(String(b.token), Date.now(), qr).run();
        return json({ ok: true });
      }
      if (method === 'GET') {
        try {
          const r = await env.DB.prepare('SELECT token, ts, qr FROM qrstate WHERE id=1').first();
          return json({ ok: true, token: r ? r.token : null, ts: r ? r.ts : 0, qr: r ? (r.qr || '') : '' });
        } catch { return json({ ok: true, token: null, ts: 0, qr: '' }); }
      }
      return json({ ok: false }, 405);
    }
    if (route === 'tgadmin' && (method === 'GET' || method === 'POST')) {
      const k = url.searchParams.get('k');
      if (k !== env.WEBHOOK_SECRET) return json({ ok: false }, 403);
      const call = async (name, body) => {
        const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${name}`, {
          method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined
        });
        try { return await r.json(); } catch { return { ok: false, status: r.status }; }
      };
      if (method === 'GET') {
        const [me, mb1, mb2, wi] = await Promise.all([call('getMe'), call('getMenuButton', {}), call('getMenuButton'), call('getWebhookInfo')]);
        return json({ ok: true, me, menuButtonPost: mb1, menuButtonGet: mb2, webhook: wi });
      }
      const b = await request.json().catch(() => ({}));
      const u = String(b?.url || '').trim();
      if (!/^https:\/\/[a-z0-9.-]+\/.*/i.test(u) || u.length > 200) return ru('Некорректный URL', 400);
      const r = await call('setMenuButton', { menu_button: { type: 'web_app', text: 'Открыть Miras', web_app: { url: u } } }).catch(e => ({ ok: false, err: String(e) }));
      // главное: свежее сообщение с версионированной кнопкой (старые кнопки в чате ведут на старый URL)
      const sent = await call('sendMessage', {
        chat_id: 8304189375,
        text: '🔥 Miras обновлён — жми кнопку, откроется свежая версия',
        reply_markup: { inline_keyboard: [[{ text: '🎧 Открыть свежий Miras', web_app: { url: u } }]] }
      });
      return json({ ok: true, menuBtn: r, sent: sent?.ok === true, url: u });
    }
    if (route === 'stream' && (method === 'GET' || method === 'HEAD')) return await streamRoute(request, env, url);
    if (route.startsWith('cover/') && method === 'GET') return await coverRoute(env, url, route);
    if (route === 'avatar/get' && method === 'GET') {
      const who = (url.searchParams.get('uid') || '').replace(/[^0-9]/g, '').slice(0, 24);
      const img = await db.kvGet(env, `avatar:${who}`);
      if (!img) return new Response('no avatar', { status: 404 });
      const m = /^data:(image\/[a-z]+);base64,(.+)$/.exec(img);
      if (!m) return new Response('no avatar', { status: 404 });
      const buf = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
      return new Response(buf, { headers: { 'Content-Type': m[1], 'Cache-Control': 'public, max-age=600' } });
    }
    if (route === 'avatar/tg' && method === 'GET') {
      // public: Telegram profile photo proxied (bot token never leaves the server)
      const who = (url.searchParams.get('uid') || '').replace(/[^0-9]/g, '').slice(0, 20);
      if (!who) return new Response('no photo', { status: 404 });
      const ph = await tgPhoto(env, who);
      if (!ph) return new Response('no photo', { status: 404 });
      const buf = Uint8Array.from(atob(ph.b64), c => c.charCodeAt(0));
      return new Response(buf, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=1800' } });
    }
    if (route === 'log' && method === 'POST') {
      // compact client error reports, 7-day TTL, no PII beyond uid if provided
      const body = await request.json().catch(() => ({}));
      await db.cachePut(env, `log:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`, {
        msg: String(body.msg || '').slice(0, 300), src: String(body.src || '').slice(0, 60),
        ua: String(request.headers.get('user-agent') || '').slice(0, 120), at: Date.now(),
      }, 604800);
      return json({ ok: true });
    }

    if (route === 'cards' && method === 'GET') {
      const d = (await db.kvGet(env, 'cardassets')) || {};
      return json({ heroCover: d.heroCover || null, cardBg: d.cardBg || null });
    }
    if (route === 'ping') { musicHealth(env).catch(() => {}); return json({ ok: true, t: Date.now() }); }
    if (route === 'guest-start' && method === 'POST') {
      // веб-версия: выдать/подтвердить гостевую сессию (в Telegram не используется)
      const body = await request.json().catch(() => ({}));
      let uid = await guestUidFromSess(env, body?.s);
      if (!uid) {
        const rnd = new Uint8Array(9);
        crypto.getRandomValues(rnd);
        uid = 'g' + Array.from(rnd, b => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
      }
      const sess = 'g.' + uid + '.' + (await guestHmac(env, 'guest:' + uid));
      await db.kvSet(env, `guest:${uid}`, { at: Date.now(), ua: String(request.headers.get('user-agent') || '').slice(0, 120) }, 2592000);
      return json({ ok: true, sess, uid, guest: true });
    }

    const initData = request.headers.get('X-Init-Data') || url.searchParams.get('init') || '';
    let user = null;
    if (initData) {
      user = await validateInitData(initData, env.OLD_BOT_TOKEN ? [env.BOT_TOKEN, env.OLD_BOT_TOKEN] : env.BOT_TOKEN);
    } else {
      const gUid = await guestUidFromSess(env, request.headers.get('X-Guest-Sess'));
      if (gUid) user = { id: gUid, username: '', first_name: 'Гость', guest: true };
    }
    if (!user) return ru('Сессия недействительна, открой приложение заново', 401);
    const uid = String(user.id);
    const owner = String(uid) === OWNER(env);
    // moderators: owner + KV list + hardcoded founder username (@artizzdz)
    let isMod = owner || String(user.username || '').toLowerCase() === 'artizzdz';
    if (!isMod && (route.startsWith('admin') || route === 'me')) {
      const mods = (await db.kvGet(env, 'mods')) || [];
      isMod = mods.map(String).includes(uid);
    }

    if (method !== 'GET') {
      const rl = await db.rateLimit(env, uid, `${method}:${route.split('/')[0]}`, 90);
      if (!rl.ok) return ru('Слишком часто, подожди немного', 429);
    }

    switch (route) {
      case 'me': {
        let rec = await db.getUser(env, uid);
        if ((!rec || !rec.nickname) && user) {
          // авто-профиль: ник — из юзернейма Telegram, имя/фото — из профиля. Регистрация не нужна.
          try {
            let nick = String(user.username || '').replace(/[^a-zA-Z0-9_.]/g, '').slice(0, 20);
            if (nick.length < 3) nick = 'user_' + String(uid).slice(-6);
            if (await db.nickTaken(env, nick.toLowerCase(), uid)) nick = nick.slice(0, 15) + '_' + String(uid).slice(-4);
            rec = await db.saveUser(env, uid, { nickname: nick, tg_name: user.first_name || user.username || '', tg_photo: user.photo_url || '' });
          } catch (e) { console.log('me: autoprofile failed', e?.message || e); }
        }
        const pro = (await db.isPro(env, uid)) || owner;
        const used = await db.searchUsed(env, uid);
        const hist = await db.listHistory(env, uid, 'play', 3);
        const stats = await db.userStats(env, uid);
        const hasAvatar = !!(await db.kvGet(env, `avatar:${uid}`));
        let hasTgPhoto = !!(await db.cacheGet(env, `tgph:${uid}`));
        if (!hasTgPhoto && !rec?.tg_photo === false && !rec?.tg_photo) hasTgPhoto = false;
        if (!hasTgPhoto && rec && rec.tg_photo) {
          // check once via Bot API and cache the result for an hour
          try {
            const ph = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/getUserProfilePhotos`, {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ user_id: Number(uid), limit: 1 }), signal: AbortSignal.timeout(4000),
            }).then(r => r.json());
            hasTgPhoto = !!(ph?.result?.total_count);
            await db.cachePut(env, `tgph:${uid}`, { b64: hasTgPhoto ? 'known' : '' }, hasTgPhoto ? 3600 : 600);
          } catch {}
        }
        return json({
          user: rec || { id: uid, nickname: null, avatar: null },
          has_avatar: hasAvatar,
          has_tg_photo: hasTgPhoto,
          pro, owner, mod: isMod, free_limit: FREE_SEARCH_LIMIT, used_searches: used,
          offline_limit: pro ? 100 : FREE_OFFLINE_LIMIT,
          effects: { free: FREE_EFFECTS, all: ALL_EFFECTS },
          stats, history: hist,
        });
      }
      case 'register': {
        if (method !== 'POST') break;
        const body = await request.json().catch(() => ({}));
        const nick = String(body.nickname || '').trim();
        if (!NICK_RE.test(nick)) return ru('Ник: 3-20 символов, латиница, цифры, _ и точка');
        if (await db.nickTaken(env, nick.toLowerCase(), uid)) return ru('Этот ник уже занят, придумай другой');
        const u = await db.saveUser(env, uid, { nickname: nick, tg_name: user.first_name || user.username || '', tg_photo: user.photo_url || '' });
        return json({ ok: true, user: u });
      }
      case 'avatar': {
        if (method === 'POST') {
          const body = await request.json().catch(() => ({}));
          const img = String(body.image || '');
          if (!/^data:image\/(webp|png|jpeg);base64,/.test(img) || img.length > 80000) return ru('Картинка не подходит, выбери другую');
          await db.kvSet(env, `avatar:${uid}`, img);
          return json({ ok: true });
        }
        break;
      }
      case 'search': {
        if (method !== 'GET') break;
        const q = (url.searchParams.get('q') || '').trim();
        if (!q) return json({ items: [], quota: null });
        if (q.length > 120) return ru('Слишком длинный запрос');
        const pro = (await db.isPro(env, uid)) || owner;
        const used = await db.searchUsed(env, uid);
        if (!pro && used >= FREE_SEARCH_LIMIT) return json({ items: [], limit_reached: true, quota: { used, limit: FREE_SEARCH_LIMIT } });
        const ck = `search:${q.toLowerCase()}`;
        let items = await db.cacheGet(env, ck);
        if (!items) {
          // v2: всё параллельно — MTProto-полные версии и 6 источников одновременно; ответ ≤ ~2.2 с, охват шире
          const vsbP = (env.TG_SESSION && env.TG_API_ID)
            ? Promise.race([vsbTrack(env, q, console.log).catch(() => null), new Promise(res => setTimeout(() => res(null), 1400))])
            : Promise.resolve(null);
          const [vsbR, pipe] = await Promise.all([
            vsbP,
            runSearchPipeline(env, q, 26).catch(() => []),
          ]);
          items = pipe || [];
          if (vsbR && vsbR.meta) {
            const { meta } = vsbR;
            const id = 'vs_' + meta.docId.slice(0, 12) + '~' + meta.accessHash.slice(0, 8);
            const vt = {
              id, source: 'vsb', full: true,
              title: meta.title || q.slice(0, 60), artist: meta.performer || '',
              dur: meta.dur || 0, plays: 0, cover: '',
              _vsb: { docId: meta.docId, accessHash: meta.accessHash },
            };
            await db.cachePut(env, `track:${id}`, vt, 86400).catch(() => {});
            await db.kvSet(env, `vsb:q:${q.toLowerCase().slice(0, 100)}`, id, 604800).catch(() => {});
            // dedupe: vsb-полная версия побеждает дубль из пайплайна, сама вставляется в топ
            const vn = normalize(`${meta.performer || ''} ${meta.title || ''}`);
            items = items.filter((x) => normalize(`${x.artist} ${x.title}`) !== vn);
            items = [vt, ...items];
          }
        }
        if (!items || !items.length) items = await runSearchPipeline(env, q, 20).catch(() => []);
        const wU = globalThis.__wU || ((p) => {});
        wU(db.cachePut(env, ck, items, TTL.search).catch(() => {}));
        wU(db.bumpSearch(env, uid).catch(() => {}));
        wU(db.pushHistory(env, uid, 'search', q.toLowerCase(), { q }).catch(() => {}));
        const shown = overApplyAll(await db.kvGet(env, 'trackover') || {}, items);
        try { streamWarm(env, shown, new URL(request.url).origin); } catch {}
        // ⚡ stream-url прямо в ответе для топ-3: клиент греет буфер сразу при отрисовке,
        // без лишнего roundtrip /api/track (~0.4с). Токены uid-специфичные, в кеш не попадают.
        let stoks = null;
        try {
          stoks = [];
          for (let i = 0; i < Math.min(3, shown.length); i++) {
            const it = shown[i];
            if (it && it.full && !it.unavailable) {
              const st = await streamToken(env.STREAM_SECRET, uid, it.id);
              stoks.push(it.id);
              shown[i] = { ...it, stream: `/api/stream?id=${encodeURIComponent(it.id)}&uid=${encodeURIComponent(uid)}&s=${st}` };
            }
          }
        } catch {}
        return json({ items: shown, quota: { used: used + 1, limit: pro ? null : FREE_SEARCH_LIMIT }, pro });
      }
      case 'link': {
        if (method !== 'POST') break;
        const pro = (await db.isPro(env, uid)) || owner;
        const used = await db.searchUsed(env, uid);
        if (!pro && used >= FREE_SEARCH_LIMIT) return json({ items: [], limit_reached: true, quota: { used, limit: FREE_SEARCH_LIMIT } });
        const body = await request.json().catch(() => ({}));
        const u = String(body.url || '').trim();
        if (!/^https?:\/\/\S+\.\S+/i.test(u) || u.length > 600) return ru('Это не похоже на ссылку, проверь адрес');
        const ck = `link:${normalize(u).slice(0, 160)}`;
        const cached = await db.cacheGet(env, ck);
        if (cached) { try { streamWarm(env, cached.items, new URL(request.url).origin); } catch {} return json({ ...cached, quota: { used, limit: pro ? null : FREE_SEARCH_LIMIT }, pro, cached: true }); }
        // клиент сам достал название с телефона (резидентный IP, минуя закрытый egress) — сразу ищем по нему
        let meta = null, q = String(body.q || '').trim().slice(0, 160);
        if (!q) {
          meta = await videoMeta(u);
          if (!meta || !meta.title) return json({ needClient: true, url: u.slice(0, 500) });
          q = videoQuery(meta);
        }
        if (!q || /^(tiktok|make your day|instagram|youtube|log ?in|reels|original sound|sounds)\b/i.test(q.trim())) return json({ needClient: true, url: u.slice(0, 500) });
        const items = (await runSearchPipeline(env, q)).slice(0, 8);
        await db.bumpSearch(env, uid);
        await db.pushHistory(env, uid, 'search', q.toLowerCase(), { q, link: u.slice(0, 200) });
        const out = { items, query: q, video: meta ? { src: meta.src, title: (meta.title || '').slice(0, 120), author: (meta.author || '').slice(0, 80) } : null, quota: { used: used + 1, limit: pro ? null : FREE_SEARCH_LIMIT }, pro };
        await db.cachePut(env, ck, { items: out.items, query: out.query, video: out.video }, TTL.search);
        return json(out);
      }
      case 'charts': {
        if (method !== 'GET') break;
        const tabRaw = url.searchParams.get('tab') || 'tiktok';
        const country = (url.searchParams.get('country') || '').toLowerCase();
        const tab = ['tiktok', 'ru', 'world', 'new', 'country'].includes(tabRaw) ? tabRaw : 'tiktok';
        try {
          const modOv = await db.kvGet(env, `chartsmod:${tab}`);
          if (modOv && Array.isArray(modOv.items) && modOv.items.length) {
            return json({ items: modOv.items.filter(x => !x.hidden).slice(0, 100), tab, src: modOv.src || 'Модерация Miras', meta: { source: 'Miras editorial', at: modOv.at } });
          }
          if (tab === 'tiktok') {
            // честность: надёжного публичного TikTok-чарта нет → реальные данные Мирас, подписываем источник
            const seeded = await db.kvGet(env, 'trending:main');
            const items = (seeded && Array.isArray(seeded.items) && seeded.items.length) ? seeded.items : await chartsFn(env, 'world');
            return json({ items: items.slice(0, 100), tab, src: 'Данные Мирас · trending', meta: { source: 'Miras trending', viral: true } });
          }
          const v2 = await chartsV2(env, db, tab, country);
          if (!v2 || !v2.items?.length) throw new Error('no chart data');
          return json({ items: v2.items.slice(0, 100), tab, src: v2.src, meta: { ...v2.meta, slotText: slotLabel(v2.meta.slot) } });
        } catch (e) {
          // страховка: старый конвейер, но источник подписываем честно
          const items = await chartsFn(env, tab === 'tiktok' ? 'world' : tab).catch(() => []);
          return json({ items: items.slice(0, 100), tab, src: 'Audius · fallback', meta: { source: 'Audius (fallback)', degraded: String(e?.message || e).slice(0, 80) } });
        }
      }
      case 'mood': {
        if (method !== 'GET') break;
        const mood = (url.searchParams.get('mood') || 'calm-fast').slice(0, 24);
        const cfg = (await db.kvGet(env, 'mood:config')) || MOOD_DEFAULTS;
        const queries = cfg[mood] || MOOD_DEFAULTS[mood] || MOOD_DEFAULTS['calm-fast'];
        const pick = queries[Math.floor(Math.random() * queries.length)];
        const items = overApplyAll(await db.kvGet(env, 'trackover') || {}, await runSearchPipeline(env, pick, 18));
        return json({ items, mood });
      }
      case 'track': {
        if (method !== 'GET') break;
        const id = url.searchParams.get('id');
        if (!id || !( /^(au_|sc_|it_|dz_|vs_|cu_|ov_)[\w|.~%-]{1,180}$/i.test(id) || (id.startsWith('ia_') && id.length <= 200 && !/[<>"\\]/.test(id)) )) return ru('Трек не найден');
        let t = await db.cacheGet(env, `track:${id}`);
        if (!t) {
          t = await resolveUnified(env, id);
          if (t) await db.cachePut(env, `track:${id}`, t, TTL.search);
        }
        if (!t) return ru('Трек не найден, попробуй другой', 404);
        t = overApply(await db.kvGet(env, 'trackover') || {}, t);
        if (t.unavailable) return json({ track: publicTrack(t), unavailable: true });
        // sc: доступность скачет — дешёвая HEAD-проба карточки, чтобы мёртвые треки серели в списке.
        // Проба ушла в waitUntil: ответ /track не ждёт её (HEAD тянет resolve+CDN ~1-5с и отравлял и warm, и клик).
        // Вердикт кешируется на 15 минут и виден при СЛЕДУЮЩем запросе карточки; живость при тапе ловит wdTick-чейн.
        if (id.startsWith('sc_') && !t.unavailable) {
          if (!t._availAt || Date.now() - t._availAt > TTL.search * 1000) {
            try {
              const st0 = await streamToken(env.STREAM_SECRET, uid, id);
              const wUp = globalThis.__wU || ((p) => {});
              wUp((async () => {
                try {
                  const pr = await fetch(`${new URL(request.url).origin}/api/stream?id=${encodeURIComponent(id)}&uid=${encodeURIComponent(uid)}&s=${st0}`, { method: 'HEAD', signal: AbortSignal.timeout(3500) }).catch(() => null);
                  if (pr && pr.status >= 400) t.unavailable = true; else t._availAt = Date.now();
                  await db.cachePut(env, `track:${id}`, t, TTL.search);
                } catch {}
              })());
            } catch {}
          }
        }
        const token = await streamToken(env.STREAM_SECRET, uid, id);
        const q = ['mid', 'low'].includes(url.searchParams.get('q')) ? url.searchParams.get('q') : '';
        // warm: пока пользователь читает экран, мета стрима уже горячая — старт мгновенный
        try { if (id.startsWith('sc_') && !t.unavailable) globalThis.__wU(scWarm(env, id.slice(3), q || 'high')); } catch {}
        // ⚡ edge-чанк старта: КАЖДЫЙ resolve кладёт первые ~256КБ в CF edge-cache (waitUntil, ответ не ждёт).
        // Свитч на трек из очереди после клиентского prefetch = TTFB ~50мс вместо 1-3с холодного старта.
        try { globalThis.__wU(streamWarmOne(env, id, new URL(request.url).origin)); } catch {}
        return json({ track: t, stream: `/api/stream?id=${encodeURIComponent(id)}&uid=${uid}&s=${token}${q ? '&q=' + q : ''}` });
      }
      case 'timing': {
        // метрики запуска трека: этапы tap→handler→src→play→canplay→playing, раз в реальном плеере
        if (method !== 'POST') break;
        const b = await request.json().catch(() => ({}));
        const m = b && b.m && typeof b.m === 'object' ? b.m : null;
        if (!m) return json({ ok: false }, 400);
        const ts = Date.now();
        const pad = String(ts).padStart(14, '0');
        await db.kvSet(env, `timing:${pad}:${uid}`, { ...m, id: String(b.id || '').slice(0, 40), alt: Number(b.alt || 0), ts }).catch(() => {});
        if (Math.random() < 0.06) {
          const cut = 'timing:' + String(ts - TIMING_TTL_DAYS * 86400000).padStart(14, '0');
          try { await env.DB.prepare("DELETE FROM kvstore WHERE k LIKE 'timing:%' AND k < ?1").bind(cut).run(); } catch {}
        }
        return json({ ok: true });
      }
      case 'pl': {
        // плейлисты: Избранное системный + пользовательские, лимиты щедрые, без пейволла
        if (method === 'GET' && url.searchParams.get('items')) {
          const pid = String(url.searchParams.get('items') || '').slice(0, 40);
          const doc = (await db.kvGet(env, `pl:${uid}`)) || { lists: [] };
          if (!doc.lists.some(l => l.id === pid)) return ru('Плейлист не найден');
          if (pid === 'fav') return json({ items: ((await db.listFavs(env, uid)) || []).map(miniTrack) });
          const items = (await db.kvGet(env, `plc:${uid}:${pid}`)) || [];
          return json({ items });
        }
        if (method === 'GET') {
          let doc = await db.kvGet(env, `pl:${uid}`);
          if (!doc) {
            // миграция: старые избранное из favs → системный плейлист «Избранное»
            const rows = await env.DB.prepare('SELECT json FROM favs WHERE uid=? ORDER BY at DESC LIMIT 500').bind(String(uid)).all().catch(() => null);
            const items = (rows && rows.results ? rows.results.map(r => { try { return JSON.parse(r.json); } catch { return null; } }).filter(Boolean).map(miniTrack) : []);
            doc = { v: 1, lists: [{ id: 'fav', name: 'Избранное', n: items.length, at: 0, sys: 1 }] };
            if (items.length) await db.kvSet(env, `plc:${uid}:fav`, items.slice(0, PL_LIMITS.tracks));
            await db.kvSet(env, `pl:${uid}`, doc);
          }
          const covers = {};
          const favIts = ((await db.listFavs(env, uid).catch(() => [])) || []).map(miniTrack);
          for (const l of doc.lists) {
            if (l.id === 'fav') { l.name = 'Мой плейлист'; l.n = favIts.length; covers.fav = favIts.slice(0, 4).map(x => x.cover || ''); continue; }
            const its = l.n ? ((await db.kvGet(env, `plc:${uid}:${l.id}`)) || []) : [];
            covers[l.id] = its.slice(0, 4).map(x => x.cover || '');
          }
          return json({ lists: doc.lists, covers });
        }
        if (method !== 'POST') break;
        const body = await request.json().catch(() => ({}));
        const op = String(body.op || '');
        const doc = (await db.kvGet(env, `pl:${uid}`)) || { v: 1, lists: [{ id: 'fav', name: 'Избранное', n: 0, at: 0, sys: 1 }] };
        if (!doc.lists.some(l => l.id === 'fav')) doc.lists.unshift({ id: 'fav', name: 'Избранное', n: 0, at: 0, sys: 1 });
        const pid = String(body.plid || '').slice(0, 40);
        const findL = () => doc.lists.find(l => l.id === pid);
        if (op === 'create') {
          const name = String(body.name || '').trim().slice(0, 40);
          if (name.length < 1) return ru('Введите название');
          if (doc.lists.length >= PL_LIMITS.playlists + 1) return ru(`Лимит ${PL_LIMITS.playlists} плейлистов`);
          const id = 'p' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
          doc.lists.push({ id, name, n: 0, at: Date.now() });
          await db.kvSet(env, `pl:${uid}`, doc);
          await db.kvSet(env, `plc:${uid}:${id}`, []);
          return json({ ok: true, id, lists: doc.lists });
        }
        if (op === 'rename') {
          const l = findL();
          if (!l) return ru('Плейлист не найден');
          if (l.sys) return ru('Системный плейлист нельзя переименовать');
          l.name = String(body.name || '').trim().slice(0, 40) || l.name;
          await db.kvSet(env, `pl:${uid}`, doc);
          return json({ ok: true, lists: doc.lists });
        }
        if (op === 'delete') {
          const l = findL();
          if (!l) return ru('Плейлист не найден');
          if (l.sys) return ru('Системный плейлист нельзя удалить');
          doc.lists = doc.lists.filter(x => x.id !== pid);
          await db.kvSet(env, `pl:${uid}`, doc);
          await db.kvSet(env, `plc:${uid}:${pid}`, []);
          return json({ ok: true, lists: doc.lists });
        }
        if (op === 'add' || op === 'remove') {
          const l = findL();
          if (!l) return ru('Плейлист не найден');
          const t = body.track && typeof body.track === 'object' ? miniTrack(body.track) : null;
          if (!t || !t.id) return ru('Трек не найден');
          if (pid === 'fav') {
            const cur = ((await db.listFavs(env, uid)) || []);
            const has = cur.some(x => String(x.id) === t.id);
            if ((op === 'add') !== has) await db.toggleFav(env, uid, body.track);
            const n = cur.length + (op === 'add' ? (has ? 0 : 1) : (has ? -1 : 0));
            l.n = n; l.name = 'Мой плейлист';
            return json({ ok: true, added: op === 'add' && !has, n, lists: doc.lists });
          }
          const key = `plc:${uid}:${pid}`;
          let items = (await db.kvGet(env, key)) || [];
          if (op === 'add') {
            if (items.some(x => x.id === t.id)) return json({ ok: true, added: false, lists: doc.lists });
            if (items.length >= PL_LIMITS.tracks) return ru(`Лимит ${PL_LIMITS.tracks} треков в плейлисте`);
            items.unshift(t);
          } else items = items.filter(x => x.id !== t.id);
          l.n = items.length;
          await db.kvSet(env, key, items);
          await db.kvSet(env, `pl:${uid}`, doc);
          return json({ ok: true, added: op === 'add', n: l.n, lists: doc.lists });
        }
        return ru('Неизвестная операция');
      }
      case 'lyrics': {
        if (method !== 'GET') break;
        return await lyricsRoute(env, url);
      }
      case 'trending': {
        if (method !== 'GET') break;
        const seeded = await db.kvGet(env, 'trending:main');
        if (seeded && Array.isArray(seeded.items) && seeded.items.length) return json(seeded);
        const live = await chartsFn(env, 'world');
        const payload = { items: live, source: 'charts' };
        await db.kvSet(env, 'trending:main', payload);
        return json(payload);
      }
      case 'sendtrack': {
        // «Скачать» = полный трек файлом в чат Telegram, мгновенно
        if (method !== 'POST') break;
        const body0 = await request.json().catch(() => ({}));
        const id0 = String(body0.id || '');
        if (!id0 || !/^(au_|sc_|it_|dz_|ia_|vs_|cu_|ov_)[\w|.~%-]{1,180}$/i.test(id0)) return ru('Трек не найден');
        let t0 = await db.cacheGet(env, `track:${id0}`);
        if (!t0) { t0 = await resolveUnified(env, id0).catch(() => null); if (t0) await db.cachePut(env, `track:${id0}`, t0, TTL.search); }
        if (!t0 || t0.unavailable) return ru('Полная версия недоступна для отправки');
        const token0 = await streamToken(env.STREAM_SECRET, uid, id0);
        const origin0 = new URL(request.url).origin;
        const fileUrl = `${origin0}/api/stream?id=${encodeURIComponent(id0)}&uid=${uid}&s=${token0}`;
        if (!owner) {
          const day = new Date().toISOString().slice(0, 10);
          const rk = `rl:${uid}:st:${day}`;
          const used = (await db.kvGet(env, rk)) || 0;
          if (used >= SENDTRACK_RATE) return ru('Лимит отправок на сегодня исчерпан, попробуй завтра');
          await db.kvSet(env, rk, used + 1);
        }
        const durS = Math.max(1, Math.round(+t0.dur || 0));
        const cap = `🖤 ${String(t0.title || 'Трек').slice(0, 60)}\nСлушать в Miras: ${new URL(request.url).origin}/?t=${encodeURIComponent(id0)}`;
        const fidKey = `tfid:${uid}:${id0}`;
        const fid = await db.kvGet(env, fidKey);
        if (fid) {
          const rep = await tgApi(env, 'sendAudio', {
            chat_id: Number(uid), audio: fid,
            title: String(t0.title || 'Трек').slice(0, 60),
            performer: String(t0.artist || 'Miras').slice(0, 60),
            duration: durS, caption: cap,
          });
          if (rep && rep.ok) return json({ ok: true, instant: true });
        }
        // музыка приходит ТОЛЬКО как аудио-сообщение (MP3 с кнопкой ▶): сначала multipart, потом URL
        const smart = await sendAudioSmart(env, uid, fileUrl, t0, cap);
        if (smart.ok) {
          if (smart.fid) { try { await db.kvSet(env, fidKey, smart.fid); } catch {} }
          return json({ ok: true });
        }
        if (/chat not found/i.test(smart.why)) return ru('Сначала напиши боту /start, тогда трек придёт в чат');
        if (/file was too big|file is too big|request entity/i.test(smart.why)) return ru('Трек слишком большой для отправки в чат');
        return ru('Не получилось отправить в чат, попробуй позже');
      }
      case 'linktok': {
        // видео-ссылка из чата бота → мини-апп открывает поиск по этой ссылке
        if (method !== 'GET') break;
        const tok = (url.searchParams.get('tok') || '').replace(/[^a-z0-9]/gi, '').slice(0, 24);
        if (!tok) return ru('Ссылка не найдена');
        const saved = await db.kvGet(env, `linktok:${tok}`);
        if (!saved || !saved.url || Date.now() - (saved.at || 0) > 3600000) return ru('Ссылка устарела, отправь видео боту ещё раз');
        return json({ url: saved.url });
      }
      case 'play': {
        if (method !== 'POST') break;
        const body = await request.json().catch(() => ({}));
        if (!body.track || !body.track.id) return ru('Трек не найден');
        await db.pushHistory(env, uid, 'play', body.track.id, body.track);
        await db.bumpPlayed(env, uid, Math.round(+body.listenSec || 0));
        if (body.progressSec != null) await db.setProgress(env, uid, body.track.id, Math.round(+body.progressSec || 0));
        const st = await db.getSettings(env, uid) || {};
        if (st.autoplay !== false && body.autoplay) {
          // similar: next trending pick
          const sim = await db.cacheGet(env, `sim:${body.track.id}`);
          if (!sim) { const s = await chartsFn(env, 'world'); await db.cachePut(env, `sim:${body.track.id}`, s.slice(0, 8), 1800); }
        }
        return json({ ok: true });
      }
      case 'progress': {
        if (method !== 'POST') break;
        const body = await request.json().catch(() => ({}));
        if (!body.id) return ru('Трек не найден');
        await db.setProgress(env, uid, String(body.id).slice(0, 140), Math.round(+body.sec || 0));
        if (body.listen) await db.bumpPlayed(env, uid, Math.round(+body.listen || 0));
        return json({ ok: true });
      }
      case 'progress-get': {
        if (method !== 'GET') break;
        const id = (url.searchParams.get('id') || '').slice(0, 140);
        return json({ sec: await db.getProgress(env, uid, id) });
      }
      case 'favorites': {
        if (method === 'GET') return json({ items: await db.listFavs(env, uid) });
        if (method === 'POST') {
          const body = await request.json().catch(() => ({}));
          if (!body.track || !body.track.id) return ru('Трек не найден');
          const r = await db.toggleFav(env, uid, body.track);
          return json({ ok: true, ...r });
        }
        break;
      }
      case 'history': if (method === 'GET') return json({ items: await db.listHistory(env, uid, url.searchParams.get('kind') === 'search' ? 'search' : 'play') }); break;
      case 'history/clear': if (method === 'POST') { await db.clearHistory(env, uid); return json({ ok: true }); } break;
      case 'history/del': {
        if (method === 'POST') {
          const body = await request.json().catch(() => ({}));
          if (!body.id) return ru('Не указан трек');
          await db.delHistoryOne(env, uid, 'play', String(body.id));
          return json({ ok: true });
        }
        break;
      }
      case 'settings': {
        if (method === 'GET') return json({ settings: (await db.getSettings(env, uid)) || {} });
        if (method === 'POST' || method === 'PATCH') {
          const body = await request.json().catch(() => ({}));
          const cur = (await db.getSettings(env, uid)) || {};
          return json({ settings: await db.saveSettings(env, uid, { ...cur, ...sanitizeSettings(body) }) });
        }
        break;
      }
      case 'pro/invoice': {
        if (method !== 'POST') break;
        const body = await request.json().catch(() => ({}));
        const plan = PRO_PLANS[body.plan];
        if (!plan) return ru('Такого плана нет');
        const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/createInvoiceLink`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: plan.label, description: 'Безлимитный поиск, все эффекты и полная настройка интерфейса', payload: `${plan.payload}:${uid}`, currency: 'XTR', prices: [{ label: plan.label, amount: plan.price }] }),
        }).then(x => x.json());
        if (!r.ok) return ru('Магазин недоступен, попробуй позже', 502);
        return json({ url: r.result });
      }
      case 'pro/status': return json({ pro: (await db.isPro(env, uid)) || owner });
      case 'trending_set': {
        if (method !== 'POST') break;
        if (!owner) return ru('Только для владельца', 403);
        const body = await request.json().catch(() => ({}));
        const lines = String(body.lines || '').split('\n').map(s => s.trim()).filter(Boolean).slice(0, 40);
        const items = [];
        for (const line of lines) { try { const res = await audiusSearch(env, line, 3); if (res.length) items.push(res[0]); } catch {} }
        if (!items.length) return ru('Ни одной строки не удалось найти');
        await db.kvSet(env, 'trending:main', { items, source: 'owner' });
        return json({ ok: true, count: items.length });
      }
      case 'admin/overview': {
        if (!isMod) return ru('Нет доступа', 403);
        return json(await adminOverview(env));
      }
      case 'admin/users': {
        if (!isMod) return ru('Нет доступа', 403);
        const q = (url.searchParams.get('q') || '').trim().toLowerCase().slice(0, 40);
        const off = Math.max(0, parseInt(url.searchParams.get('offset') || '0', 10) || 0);
        return json(await adminUsers(env, q, off));
      }
      case 'admin/user': {
        if (!isMod) return ru('Нет доступа', 403);
        const target = String(url.searchParams.get('id') || '').slice(0, 24);
        return json(await adminUser(env, target));
      }
      case 'admin/pro': {
        if (method !== 'POST' || !isMod) return ru('Нет доступа', 403);
        const body = await request.json().catch(() => ({}));
        const target = String(body.uid || '').replace(/[^0-9]/g, '').slice(0, 20);
        if (!target) return ru('Нужен uid пользователя');
        if (body.revoke) {
          await env.DB.prepare('DELETE FROM pro WHERE uid=?').bind(target).run();
          botSend(env, target, 'Pro отключён модератором Miras');
          return json({ ok: true, until: 0 });
        }
        const days = Math.min(730, Math.max(1, parseInt(body.days, 10) || 30));
        const until = await db.grantPro(env, target, days);
        botSend(env, target, `🖤 Модератор выдал тебе Miras Pro на ${days} дн. — все эффекты и безлимит уже открыты`);
        return json({ ok: true, until });
      }
      case 'admin/broadcast': {
        if (method !== 'POST' || !isMod) return ru('Нет доступа', 403);
        const body = await request.json().catch(() => ({}));
        const text = String(body.text || '').trim().slice(0, 700);
        if (!text) return ru('Пустое сообщение');
        if (body.uid) {
          const ok = await botSend(env, String(body.uid).replace(/[^0-9]/g, ''), text);
          return json({ ok, sent: ok ? 1 : 0 });
        }
        const r = await env.DB.prepare('SELECT id FROM users ORDER BY created DESC LIMIT 400').all();
        let sent = 0;
        for (const row of (r.results || [])) {
          if (await botSend(env, row.id, `${text}\n\n— Miras`)) sent++;
        }
        return json({ ok: true, sent, total: (r.results || []).length });
      }
      case 'ui': {
        if (method !== 'GET') break;
        const walls = (await db.kvGet(env, 'ui:walls')) || [];
        const blocks = (await db.kvGet(env, 'ui:blocks')) || [];
        const bottomRaw = (await db.kvGet(env, 'ui:bottom')) || [];
        const bottom = (Array.isArray(bottomRaw) ? bottomRaw : []).filter(x => x && ['home', 'mini', 'profile'].includes(x.id)).map(({ id, hidden }) => ({ id, hidden: !!hidden }));
        return json({
          walls: walls.map(({ id, name, src, def }) => ({ id, name, src, def: !!def })),
          blocks: blocks.map(({ id, name, sub, hidden, order }) => ({ id, name: String(name || '').slice(0, 60), sub: String(sub || '').slice(0, 80), hidden: !!hidden, order: Number(order) || 0 })),
          bottom,
        });
      }
      case 'admin/charts': {
        if (!isMod) return ru('Нет доступа', 403);
        const ctab = ['ru', 'world', 'new'].includes(url.searchParams.get('tab')) ? url.searchParams.get('tab') : 'ru';
        if (method === 'GET') {
          const ov = await db.kvGet(env, `chartsmod:${ctab}`);
          if (ov && Array.isArray(ov.items)) return json({ items: ov.items, published: true, at: ov.at, hasDraft: false });
          const draft = await db.kvGet(env, `chartsdraft:${ctab}`);
          if (draft && Array.isArray(draft.items)) return json({ items: draft.items, published: false, hasDraft: true });
          const live = await chartsV2(env, db, ctab, '').catch(() => null);
          const items = (live?.items || []).slice(0, 50).map(t => ({ id: t.id, title: t.title || '', artist: t.artist || '', cover: t.cover || '', dur: t.dur || 0, hidden: false }));
          return json({ items, published: false, hasDraft: false });
        }
        if (method === 'DELETE') {
          await db.kvSet(env, `chartsmod:${ctab}`, null);
          await modLog(env, uid, `Чарт «${ctab}»: возвращён живой источник`);
          return json({ ok: true });
        }
        if (method !== 'POST') break;
        const body = await request.json().catch(() => ({}));
        if (!Array.isArray(body.items)) return ru('Нужен массив items');
        const clean = [];
        for (const t of body.items.slice(0, 100)) {
          if (!t || typeof t !== 'object' || t.hidden) continue;
          const it = {
            id: String(t.id || '').slice(0, 60) || 'cu_' + Math.abs([...(String(t.url || '') + String(t.title || ''))].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7)).toString(36),
            title: String(t.title || '').slice(0, 80), artist: String(t.artist || '').slice(0, 60),
            cover: isImgSrc(String(t.cover || '')) ? String(t.cover).slice(0, 600000) : '',
            dur: Math.max(0, Math.round(+t.dur || 0)) || 0, hidden: false,
          };
          if (it.id.startsWith('cu_') && t.url && /^https?:\/\//.test(String(t.url))) {
            await db.kvSet(env, `cu:${it.id}`, { url: String(t.url).slice(0, 800), title: it.title, artist: it.artist, cover: it.cover, dur: it.dur });
          }
          clean.push(it);
        }
        if (!clean.length) return ru('Все треки скрыты или список пуст');
        if (body.publish === false) {
          await db.kvSet(env, `chartsdraft:${ctab}`, { items: clean, at: Date.now() });
          return json({ ok: true, draft: true, count: clean.length });
        }
        await db.kvSet(env, `chartsmod:${ctab}`, { items: clean, src: 'Модерация Miras', at: Date.now() });
        await db.kvSet(env, `chartsdraft:${ctab}`, null);
        await modLog(env, uid, `Чарт «${ctab}» опубликован (${clean.length} треков)`);
        return json({ ok: true, count: clean.length });
      }
      case 'admin/uiwalls': {
        if (!isMod) return ru('Нет доступа', 403);
        if (method === 'GET') return json({ walls: (await db.kvGet(env, 'ui:walls')) || [] });
        if (method !== 'POST') break;
        const body = await request.json().catch(() => ({}));
        if (!Array.isArray(body.walls)) return ru('Нужен массив walls');
        const walls = [];
        for (const w0 of body.walls.slice(0, 12)) {
          if (!w0 || typeof w0 !== 'object' || !isImgSrc(String(w0.src || ''))) continue;
          if (!w0 || typeof w0 !== 'object' || !isImgSrc(String(w0.src || ''))) continue;
          walls.push({ id: String(w0.id || 'w' + walls.length).slice(0, 24), name: String(w0.name || 'Обои').slice(0, 24), src: String(w0.src), def: !!w0.def });
        }
        await db.kvSet(env, 'ui:walls', walls);
        await modLog(env, uid, `Стандартные обои обновлены (${walls.length})`);
        return json({ ok: true, count: walls.length });
      }
      case 'admin/uiblocks': {
        if (!isMod) return ru('Нет доступа', 403);
        const ALLOWED = ['hero', 'mood', 'tiles', 'day', 'recent', 'continue'];
        if (method === 'GET') {
          const live = (await db.kvGet(env, 'ui:blocks')) || [];
          const draft = (await db.kvGet(env, 'ui:blocksdraft')) || [];
          const bottomRaw = (await db.kvGet(env, 'ui:bottom')) || [];
          return json({ items: draft.length ? draft : live, published: !draft.length, liveCount: live.length, bottom: Array.isArray(bottomRaw) ? bottomRaw : [] });
        }
        if (method === 'POST') {
          const b = await request.json().catch(() => ({}));
          const items = Array.isArray(b?.items) ? b.items.slice(0, 12) : null;
          if (!items) return ru('Некорректный список', 400);
          for (const it of items) {
            if (!ALLOWED.includes(it?.id)) return ru('Неизвестный блок: ' + String(it?.id).slice(0, 20), 400);
            if (typeof it.name !== 'string' || it.name.length > 60 || typeof it.sub !== 'string' || it.sub.length > 80) return ru('Слишком длинное название', 400);
          }
          const norm = items.map((it, i) => ({ id: it.id, name: String(it.name || '').slice(0, 60), sub: String(it.sub || '').slice(0, 80), hidden: !!it.hidden, order: Number.isInteger(it.order) ? Math.max(0, Math.min(11, it.order)) : i }));
          const publish = b?.publish !== false;
          if (publish) {
            await db.kvSet(env, 'ui:blocks', norm);
            await db.kvSet(env, 'ui:blocksdraft', []);
            await modLog(env, uid, 'Блоки интерфейса опубликованы (' + norm.length + ')');
          } else {
            await db.kvSet(env, 'ui:blocksdraft', norm);
          }
          let bt = null;
          if (Array.isArray(b?.bottom)) {
            bt = b.bottom.filter(x => x && ['home', 'mini', 'profile'].includes(x?.id)).slice(0, 3).map(({ id, hidden }) => ({ id, hidden: !!hidden }));
            await db.kvSet(env, 'ui:bottom', bt);
            if (publish) await modLog(env, uid, 'Нижняя панель опубликована');
          }
          return json({ ok: true, count: norm.length, bottom: bt });
        }
        if (method === 'DELETE') {
          await db.kvSet(env, 'ui:blocks', []);
          await db.kvSet(env, 'ui:blocksdraft', []);
          return json({ ok: true });
        }
        break;
      }
      case 'admin/trackover': {
        if (!isMod) return ru('Нет доступа', 403);
        if (method === 'GET') return json({ over: (await db.kvGet(env, 'trackover')) || {} });
        if (method === 'POST') {
          const b = await request.json().catch(() => ({}));
          const id = String(b?.id || '');
          if (!id || id.length > 200) return ru('Некорректный трек', 400);
          const title = String(b?.title || '').slice(0, 120);
          const artist = String(b?.artist || '').slice(0, 90);
          const cover = String(b?.cover || '').slice(0, 600);
          if (!title && !artist && !cover) return ru('Пустая правка', 400);
          const over = (await db.kvGet(env, 'trackover')) || {};
          over[id] = { ...(over[id] || {}), ...(title ? { title } : {}), ...(artist ? { artist } : {}), ...(cover ? { cover } : {}) };
          await db.kvSet(env, 'trackover', over);
          await db.cacheDel(env, `track:${id}`).catch(() => {});
          await modLog(env, uid, `Правка трека ${id}: ${[title, artist].filter(Boolean).join(' — ')}`);
          return json({ ok: true, over });
        }
        if (method === 'DELETE') {
          const id = String(url.searchParams.get('id') || '');
          const over = (await db.kvGet(env, 'trackover')) || {};
          if (over[id]) { delete over[id]; await db.kvSet(env, 'trackover', over); await modLog(env, uid, `Сброс правок трека ${id}`); }
          return json({ ok: true, over });
        }
        break;
      }
      case 'admin/cards': {
        if (method !== 'POST') return ru('Метод не поддерживается', 405);
        const body = await request.json().catch(() => ({}));
        const cur = (await db.kvGet(env, 'cardassets')) || {};
        if ('heroCover' in body) cur.heroCover = body.heroCover || null;
        if ('cardBg' in body) cur.cardBg = body.cardBg || null;
        await db.kvSet(env, 'cardassets', cur);
        try { await db.modLog(env, uid, 'cards', JSON.stringify(body).slice(0, 300)); } catch (e) {}
        return json({ ok: true, data: { heroCover: cur.heroCover || null, cardBg: cur.cardBg || null } });
      }
      case 'admin/modlog': {
        if (!isMod) return ru('Нет доступа', 403);
        return json({ log: (await db.kvGet(env, 'modlog')) || [] });
      }
      case 'admin/mods': {
        if (!isMod) return ru('Нет доступа', 403);
        if (method === 'GET') return json({ mods: ((await db.kvGet(env, 'mods')) || []).map(String) });
        if (method === 'POST') {
          const body = await request.json().catch(() => ({}));
          if (body.remove) {
            const mods = ((await db.kvGet(env, 'mods')) || []).map(String).filter(x => x !== String(body.remove).replace(/[^0-9]/g, ''));
            await db.kvSet(env, 'mods', mods);
            return json({ mods });
          }
          const target = String(body.uid || '').replace(/[^0-9]/g, '').slice(0, 20);
          if (!target) return ru('Нужен uid');
          const mods = [...new Set([...(((await db.kvGet(env, 'mods')) || []).map(String)), target])];
          await db.kvSet(env, 'mods', mods);
          botSend(env, target, 'Тебе выдали доступ модератора Miras 🛡');
          return json({ mods });
        }
        break;
      }
      case 'trackday': {
        if (method !== 'GET') break;
        const day = new Date().toISOString().slice(0, 10);
        const cached = await db.kvGet(env, `trackday:${day}`);
        if (cached) return json({ track: cached });
        const list = await chartsFn(env, 'world');
        const pick = list[Math.floor((day.charCodeAt(9) * 7 + day.charCodeAt(6)) % Math.max(1, list.length))];
        if (!pick) return json({ track: null });
        await db.kvSet(env, `trackday:${day}`, pick);
        return json({ track: pick });
      }
    }
    return ru('Такого пути нет', 404);
  } catch (e) {
    return json({ error: { code: 500, msg: 'Что-то сломалось, попробуй ещё раз', detail: String(e).slice(0, 100) } }, 500);
  }
}

// ── search pipeline: parallel variants + fuzzy + lyrics-grok fallback (gated) ──
async function runSearchPipeline(env, raw, limit = 24) {
  if (isSoundCloudUrl(raw)) {
    const one = await scResolve(env, raw).catch(() => null);
    if (one) return [publicTrack(one)];
    return [];
  }
  const vs = variants(raw).slice(0, 4);
  // скорость: первый (оригинальный) запрос гоняем с ранним выходом; если он дал достаточно — остальные варианты не нужны
  const first = await searchAll(env, vs[0], { limit: 16, perSource: 12, early: true }).catch(() => []);
  const strong = first.length >= 10 || (first.length >= 5 && (first[0]?._s ?? 0) >= .55);
  let results = [first];
  if (!strong) {
    const rest = await Promise.all(vs.slice(1).map(v => searchAll(env, v, { limit: 16, perSource: 12, early: true }).catch(() => [])));
    results = results.concat(rest);
  }
  const flat = results.flat();
  const byKey = new Map();
  for (const it of flat) {
    const k = `${normalize(it.artist)}|${normalize(it.title).slice(0, 40)}`;
    const prev = byKey.get(k);
    // full-length version always wins over a 30s preview on the same canonical key
    if (!prev || (!prev.full && it.full)) byKey.set(k, it);
  }
  const uniq = [...byKey.values()];
  // rank against ORIGINAL query
  const qn = normalize(raw);
  for (const it of uniq) it._s = scoreCandidate(qn, it);
  uniq.sort((a, b) => b._s - a._s);
  // persist stream hints BEFORE sanitizing (proxy reads them later) — фоном, не тормозим ответ
  const wU = globalThis.__wU || ((p) => {});
  for (const it of uniq) {
    try {
      if (it.streamHint) wU(db.cachePut(env, `hint:${it.id}`, { hint: it.streamHint }, TTL.search).catch(() => {}));
      else if (it.id.startsWith('ia_')) {
        const rest = it.id.slice(3), cut = rest.indexOf('_');
        wU(db.cachePut(env, `hint:${it.id}`, { ia: [rest.slice(0, cut), rest.slice(cut + 1)] }, TTL.search).catch(() => {}));
      }
    } catch {}
  }
  let items = uniq.map(publicTrack);
  // lyrics-fragment fallback via Grok (only if configured and weak results)
  if (items.length < 5 && env.GROK_API_KEY && env.LYRICS_GROK_ENABLED === 'true') {
    try {
      const gr = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${env.GROK_API_KEY}` },
        body: JSON.stringify({
          model: 'openai/gpt-oss-120b', temperature: 0.1, max_tokens: 400,
          messages: [
            { role: 'system', content: 'Ты угадываешь песни по кусочку текста. Отвечай СТРОГО JSON без пояснений: [{"artist":"...","title":"..."}], максимум 5.' },
            { role: 'user', content: raw },
          ],
        }),
        signal: AbortSignal.timeout(6000),
      }).then(r => r.json());
      const txt = gr?.choices?.[0]?.message?.content || '';
      const m = /\[.*\]/s.exec(txt);
      const cands = m ? JSON.parse(m[0]) : [];
      const verified = [];
      for (const c of cands.slice(0, 5)) {
        const found = await searchAll(env, `${c.artist} ${c.title}`, { limit: 3, perSource: 3 }).catch(() => []);
        if (found.length) verified.push(...found.slice(0, 1).map(publicTrack));
      }
      items = [...items, ...verified];
    } catch {}
  }
  return items;
}

// ── video link -> music query (TikTok / YouTube / Instagram / X / generic og:) ──
const DESKTOP_UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', 'Accept-Language': 'ru,en;q=0.9' };
const MOBILE_UA = { 'User-Agent': 'Mozilla/5.0 (Linux; Android 13; SM-S901N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36' };
function videoHost(u) {
  const h = /^https?:\/\/([^/?#]+)/i.exec(u);
  return (h ? h[1] : '').toLowerCase().replace(/^www\./, '');
}
async function videoMeta(u) {
  const host = videoHost(u);
  const isYt = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(host);
  const isTt = /(^|\.)(tiktok\.com)$/.test(host);
  const isX = /(^|\.)(twitter\.com|x\.com)$/.test(host);
  try {
    if (isYt) {
      const r = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(u)}&format=json`, { headers: DESKTOP_UA, signal: AbortSignal.timeout(6000) }).then(x => x.ok ? x.json() : null).catch(() => null);
      if (r && r.title) return { src: 'yt', title: r.title, author: r.author_name || '' };
      // fallback: noembed проксирует oEmbed со своей стороны
      const ne = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(u)}`, { headers: DESKTOP_UA, signal: AbortSignal.timeout(7000) }).then(x => x.ok ? x.json() : null).catch(() => null);
      if (ne && ne.title && !ne.error) return { src: 'yt', title: ne.title, author: ne.author_name || '' };
    }
    if (isTt) {
      const canon = u.replace(/[?#].*$/, '');
      // oembed первым (без лимитов), канонический URL без мусорных параметров
      const r = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(canon)}`, { headers: DESKTOP_UA, signal: AbortSignal.timeout(7000) }).then(x => x.ok ? x.json() : null).catch(() => null);
      if (r && r.title) return { src: 'tt', title: r.title, author: r.author_name || '' };
      // tikwm: точное music_info; у free-API лимит 1 rps на общий IP — терпеливые ретраи
      let tw = null;
      for (const wait of [0, 1600, 3200]) {
        if (wait) await new Promise(rs => setTimeout(rs, wait));
        tw = await fetch(`https://www.tikwm.com/api/?url=${encodeURIComponent(canon)}`, { headers: DESKTOP_UA, signal: AbortSignal.timeout(12000) }).then(x => x.ok ? x.json() : null).catch(() => null);
        if (tw && tw.code === 0 && tw.data) break;
      }
      if (tw && tw.code === 0 && tw.data) {
        const mi = tw.data.music_info || {};
        const mt = String(mi.title || '').trim();
        const junk = /^original sound/i.test(mt) || !mt;
        const title = junk ? String(tw.data.title || '') : (mi.author ? `${mi.author} - ${mt}` : mt);
        if (title.trim()) return { src: 'tt', title, author: junk ? (tw.data.author && tw.data.author.nickname || '') : (mi.author || '') };
      }
      // страница видео с мобильным UA: в __UNIVERSAL_DATA__ лежит JSON с музыкой (CF-egress его отдаёт)
      const uniParse = (html) => {
        const m = /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]{100,}?)<\/script>/.exec(html);
        if (!m) return null;
        try {
          const scope = JSON.parse(m[1]).__DEFAULT_SCOPE__ || {};
          const detail = scope['webapp.video-detail'] || {};
          const item = detail.itemInfo && detail.itemInfo.itemStruct;
          const mu = (item && item.music) || {};
          const mt = String(mu.title || '').trim();
          const junk = /^original sound/i.test(mt) || !mt;
          const desc = String((item && item.desc) || '').trim();
          const author = (item && item.author && item.author.uniqueId) || String(mu.authorName || '').trim();
          const title = !junk ? (mu.authorName ? `${mu.authorName} - ${mt}` : mt) : (desc || (mt && mt.replace(/^original sound\s*-\s*/i, '').trim()) || '');
          return title ? { src: 'tt', title: title.slice(0, 120), author: junk ? author : String(mu.authorName || author) } : null;
        } catch { return null; }
      };
      const pm = await fetch(canon, { headers: MOBILE_UA, redirect: 'follow', signal: AbortSignal.timeout(9000) }).then(r => r.ok ? r.text() : '').catch(() => '');
      const uni = pm && uniParse(pm);
      if (uni) return uni;
    }
    if (isX) {
      const r = await fetch(`https://publish.twitter.com/oembed?url=${encodeURIComponent(u)}`, { headers: DESKTOP_UA, signal: AbortSignal.timeout(6000) }).then(x => x.ok ? x.json() : null).catch(() => null);
      if (r && r.author_name && r.html) {
        const m = />([^<]{4,120})<\/a>/.exec(r.html);
        return { src: 'x', title: m ? m[1] : '', author: r.author_name };
      }
    }
  } catch {}
  // generic: page og: meta (instagram and others); bots often get og: где людям — логин-стена
  const ogParse = (html) => {
    const og = (prop) => { const re = new RegExp(`<meta[^>]+(?:property|name)="${prop}"[^>]+content="([^"]+)"`, 'i'); const m = re.exec(html); return m ? m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"') : ''; };
    let title = og('og:title') || og('twitter:title') || (/<title[^>]*>([^<]{4,160})<\/title>/i.exec(html) || [])[1] || '';
    const desc = og('og:description') || og('twitter:description') || '';
    const author = og('og:site_name') || og('author') || '';
    if (/^(TikTok|Instagram|Make Your Day|Log ?in|Reels)/i.test(title.trim()) && desc) title = desc;
    return title ? { src: host.split('.')[0], title, author, desc: desc.slice(0, 220) } : null;
  };
  try {
    const html = await fetch(u, { headers: DESKTOP_UA, redirect: 'follow', signal: AbortSignal.timeout(8000) }).then(r => r.ok ? r.text() : '').catch(() => '');
    if (html) { const m = ogParse(html); if (m) return m; }
    const htmlBot = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }, redirect: 'follow', signal: AbortSignal.timeout(8000) }).then(r => r.ok ? r.text() : '').catch(() => '');
    if (htmlBot) { const m = ogParse(htmlBot); if (m) return m; }
  } catch {}
  try {
    const html = await fetch(u, { headers: DESKTOP_UA, redirect: 'follow', signal: AbortSignal.timeout(8000) }).then(r => r.ok ? r.text() : '').catch(() => '');
    if (html) {
      const og = (prop) => { const re = new RegExp(`<meta[^>]+(?:property|name)="${prop}"[^>]+content="([^"]+)"`, 'i'); const m = re.exec(html); return m ? m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"') : ''; };
      let title = og('og:title') || og('twitter:title') || (/<title[^>]*>([^<]{4,160})<\/title>/i.exec(html) || [])[1] || '';
      const desc = og('og:description') || og('twitter:description') || '';
      const author = og('og:site_name') || og('author') || '';
      // страница-стена (логин/агрегатор) -> берём описание, там часто название трека
      if (/^(TikTok|Instagram|Make Your Day|Log in|Login)/i.test(title.trim()) && desc) title = desc;
      if (title) return { src: host.split('.')[0], title, author, desc: desc.slice(0, 220) };
    }
  } catch {}
  return null;
}
// clean video title -> search query
function videoQuery(meta) {
  let t = String(meta.title || '');
  // tiktok sound titles often start with the song; strip "Original Sound"/author prefixes and hashtags
  t = t.replace(/#[^\s#]+/g, ' ')
    .replace(/[(\[【][^)\]】]*(official|video|audio|lyrics?|mv|visualizer|premiere|клип|премьера|hd|4k|remaster|explicit|ft\.?|feat\.?)[^)\]】]*[)\]】]/gi, ' ')
    .replace(/\s+-\s+(official|lyric[s]?|audio|video|visualizer).*$/i, ' ')
    .replace(/\|/g, ' ').replace(/·/g, ' ')
    .replace(/\s*[-–—]\s*YouTube\s*$/i, ' ')
    .replace(/\b(YouTube|TikTok|Instagram|Reels)\b\s*$/i, ' ')
    .replace(/original sound[\s:—-]*/gi, ' ')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ')
    .replace(/\s{2,}/g, ' ').trim();
  if (t.length < 3) t = String(meta.title || '').replace(/\s{2,}/g, ' ').trim();
  if (t.length < 3) return '';
  const hasDash = /\s[—–-]\s/.test(t);
  // no artist in title -> prepend video author (channel/nickname) for a sharper query
  if (!hasDash && meta.author) t = `${String(meta.author).trim()} ${t}`;
  return t.slice(0, 120);
}

async function lookupPreview(id) {
  try {
    if (id.startsWith('it_')) {
      const d = await fetch(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id.slice(3))}`, { signal: AbortSignal.timeout(3500) }).then(r => r.json());
      const t = (d.results || [])[0];
      if (t) return { hint: t.previewUrl, title: t.trackName, artist: t.artistName, dur: Math.round((t.trackTimeMillis || 0) / 1000), cover: (t.artworkUrl100 || '').replace('100x100', '600x600'), genre: t.primaryGenreName || '' };
    }
    if (id.startsWith('dz_')) {
      const t = await fetch(`https://api.deezer.com/track/${encodeURIComponent(id.slice(3))}`, { signal: AbortSignal.timeout(3500) }).then(r => r.json());
      if (t && t.title) return { hint: t.preview, title: t.title_short || t.title, artist: t.artist?.name || '', dur: t.duration || 30, cover: (t.album?.cover_medium || '').replace('250x250', '500x500'), genre: '' };
    }
  } catch {}
  return null;
}
// ── официальный 30-с превью по имени (Deezer → iTunes поиск) — легальный фолбэк,
// когда SC отдаёт только cbc/ctr-encrypted-hls (расшифровка = DRM-обход, запрещён) ──
async function findPreviewByName(env, cacheKey, title, artist) {
  try {
    const cached = await db.kvGet(env, `pv:${cacheKey}`);
    if (cached && cached.url) return cached;
    const q = encodeURIComponent(`${artist || ''} ${title || ''}`.trim());
    try {
      const d = await fetch(`https://api.deezer.com/search?q=${q}&limit=5`, { signal: AbortSignal.timeout(4000) }).then(r => r.json());
      const hit = (d.data || []).find(x => x.preview && x.title);
      if (hit) { const pv = { url: hit.preview, title: hit.title_short || hit.title, artist: hit.artist?.name || '', dur: 30, preview: true }; await db.kvSet(env, `pv:${cacheKey}`, pv, 86400); return pv; }
    } catch {}
    try {
      const d = await fetch(`https://itunes.apple.com/search?term=${q}&entity=song&limit=5`, { signal: AbortSignal.timeout(4000) }).then(r => r.json());
      const hit = (d.results || []).find(x => x.previewUrl);
      if (hit) { const pv = { url: hit.previewUrl, title: hit.trackName, artist: hit.artistName, dur: 30, preview: true }; await db.kvSet(env, `pv:${cacheKey}`, pv, 86400); return pv; }
    } catch {}
  } catch {}
  return null;
}
async function streamPreviewUrl(request, url, pv) {
  const range = request.headers.get('range');
  const upc = await fetch(pv.url, { headers: range ? { Range: range } : {}, redirect: 'follow', signal: AbortSignal.timeout(7000) });
  const hc = new Headers();
  for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges']) { const v = upc.headers.get(k); if (v) hc.set(k, v); }
  if (!hc.has('accept-ranges')) hc.set('accept-ranges', 'bytes');
  hc.set('Content-Type', hc.get('content-type') || 'audio/mpeg');
  hc.set('Access-Control-Allow-Origin', '*');
  hc.set('Cache-Control', 'public, max-age=86400, immutable');
  hc.set('X-Preview-30', '1');
  return new Response(upc.body, { status: upc.status, headers: hc });
}
async function resolveUnified(env, id) {
  if (id.startsWith('sc_')) return scTrackMeta(env, id.slice(3));
  if (id.startsWith('au_')) return audiusTrack(id.slice(3));
  if (id.startsWith('it_') || id.startsWith('dz_')) {
    // full-length rule: never serve a 30s preview — upgrade to a full source or mark unavailable
    const cached = await db.cacheGet(env, `hint:${id}`);
    if (cached && cached.upgraded) {
      const up = await resolveUnified(env, cached.upgraded);
      if (up && !up.unavailable) return up;
    }
    let meta = cached && cached.title ? cached : null;
    if (!meta) {
      meta = await lookupPreview(id);
      if (meta) await db.cachePut(env, `hint:${id}`, meta, TTL.search);
    }
    const title = meta ? meta.title : 'Трек';
    const artist = meta ? meta.artist : '';
    const dur = meta ? (meta.dur || 30) : 30;
    const cover = meta ? (meta.cover || '') : '';
    const genre = meta ? (meta.genre || '') : '';
    if (meta) {
      const qn = normalize(`${artist} ${title}`);
      const found = await searchAll(env, `${artist} ${title}`.trim(), { limit: 8, perSource: 8 }).catch(() => []);
      const fulls = found.filter(x => x.full && x.id !== id);
      const best = fulls.sort((a, b) => scoreCandidate(qn, b) - scoreCandidate(qn, a))[0];
      if (best && (!dur || dur < 45 || Math.abs((best.dur || 0) - dur) <= 8)) {
        try { await db.cachePut(env, `hint:${id}`, { ...meta, upgraded: best.id }, TTL.search); } catch {}
        const up = await resolveUnified(env, best.id);
        if (up && !up.unavailable) return up;
      }
    }
    // официальный 30-с превью доступен (streamRoute) — честно помечаем вместо unavailable
    return { id, title, artist, dur: dur && dur < 45 ? dur : (dur || 30), cover, genre, plays: 0, full: false, preview30: true, preview: true };
  }
  if (id.startsWith('cu_')) {
    const m = await db.kvGet(env, `cu:${id}`);
    if (!m) return null;
    return { id, title: m.title || 'Трек', artist: m.artist || 'Miras', dur: m.dur || 0, cover: m.cover || '', plays: 0, full: true, preview30: false };
  }
  if (id.startsWith('ia_')) {
    const rest = id.slice(3), cut = rest.indexOf('_');
    const ident = rest.slice(0, cut), file = rest.slice(cut + 1);
    return { id, title: decodeURIComponent(file || ident).replace(/\.[a-z0-9]+$/i, ''), artist: 'Internet Archive', dur: 0, cover: `https://archive.org/services/img/${ident}`, genre: '', plays: 0, full: true, preview30: false };
  }
  return null;
}

// ── audio proxy: Range + signed token + fallback chain ──
// ── прогрев стрима: первые ~128КБ топ-результатов кладём в edge-кеш,
// чтобы тап по треку стартовал звук за <0.5с (TTFB ~30-80мс вместо 1-3с) ──
async function streamWarmOne(env, id, origin) {
  try {
    const ck = new Request(`https://cache.mirai/s3/${encodeURIComponent(id)}/0`);
    const hit = await caches.default.match(ck);
    if (hit) return;
    const tok = await streamToken(env.STREAM_SECRET, 'warm', id);
    const up = await fetch(`${origin}/api/stream?id=${encodeURIComponent(id)}&uid=warm&s=${tok}`, { headers: { Range: 'bytes=0-131071' }, signal: AbortSignal.timeout(9000) });
    if (up.status !== 200 && up.status !== 206 || !up.body) return;
    // CF Cache API отклоняет 206: храним как 200 с x-mr-total, при выдаче собираем честный 206.
    // Кап 1.6МБ: начало трека из кеша, хвост — прямым range-запросом на источник.
    const total = (parseInt((up.headers.get('content-range') || '').split('/')[1], 10) || parseInt(up.headers.get('content-length'), 10) || 0);
    const reader = up.body.getReader();
    const chunks = [];
    let got = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        chunks.push(value); got += value.byteLength;
        if (got >= 262144) { try { await reader.cancel(); } catch {} break; } // 256КБ хватит для canplay + старта; меньше грузим от SC
      }
    } catch {}
    const buf = new Uint8Array(got);
    let off = 0;
    for (const c of chunks) { buf.set(c, off); off += c.byteLength; }
    if (buf.byteLength < 1024) return;
    const h = new Headers();
    h.set('Cache-Control', 'public, max-age=480');
    h.set('Content-Type', up.headers.get('content-type') || 'audio/mpeg');
    if (total) h.set('x-mr-total', String(total));
    await caches.default.put(ck, new Response(buf, { status: 200, headers: h }));
  } catch {}
}
function streamWarm(env, items, origin) {
  const wU = globalThis.__wU || ((p) => {});
  // последовательно, топ-1 первым: его chunk должен попасть в кеш как можно раньше
  const seq = (async () => {
    for (const it of (items || []).filter((x) => x && x.full).slice(0, 3)) {
      await streamWarmOne(env, it.id, origin).catch(() => {});
    }
  })();
  wU(seq);
}

async function streamRoute(request, env, url) {
  const id = url.searchParams.get('id') || '';
  const uid = url.searchParams.get('uid') || '';
  const tok = url.searchParams.get('s') || '';
  if (!(await verifyStreamToken(env.STREAM_SECRET, uid, id, tok))) return new Response('forbidden', { status: 403 });

  const headers = new Headers();
  const range = request.headers.get('range');
  if (range) headers.set('Range', range);
  // мгновенный старт: начало файла (bytes=0-) берём из edge-кеша прогрева
  const rm = /^bytes=(\d*)-(\d*)$/.exec((range || '').trim());
  const warmId = rm ? (rm[1] === '' || rm[1] === '0') : true;
  if (warmId && request.method === 'GET') {
    try {
      const hit = await caches.default.match(new Request(`https://cache.mirai/s3/${encodeURIComponent(id)}/0`));
      if (hit) {
        const hh = new Headers(hit.headers);
        hh.set('Access-Control-Allow-Origin', '*');
        hh.set('Cache-Control', 'no-store');
        const tot = parseInt(hit.headers.get('x-mr-total'), 10) || 0;
        if (tot && hit.body) {
          const buf = await hit.arrayBuffer();
          hh.set('Content-Range', `bytes 0-${buf.byteLength - 1}/${tot}`);
          hh.set('Content-Length', String(buf.byteLength));
          return new Response(buf, { status: 206, headers: hh });
        }
        return new Response(hit.body, { status: 200, headers: hh });
      }
    } catch {}
  }

  let origin = null;
  if (id.startsWith('sc_')) {
    const altN = Number(url.searchParams.get('alt') || 0);
    // SC с жёстким бюджетом 7с (раньше мог висеть минуту) — иначе сразу другой источник
    let r = null;
    if (altN < 2) r = await Promise.race([scStream(env, id.slice(3), request, url.searchParams.get('q') || '', altN).catch(() => null), new Promise(res => setTimeout(() => res(null), 7000))]);
    if (r && r.status !== 404 && r.status < 500) return r;
    // запасной ПОЛНЫЙ источник (Audius / Internet Archive и др.) по названию — редирект на его стрим
    try {
      let m = await db.cacheGet(env, `track:${id}`);
      if (!m || !m.title) m = await Promise.race([scTrackMeta(env, id.slice(3)).catch(() => null), new Promise(res => setTimeout(() => res(null), 3000))]);
      if (m && m.title) {
        const qn = normalize(`${m.artist || ''} ${m.title}`);
        const found = await searchAll(env, `${m.artist || ''} ${m.title}`.trim(), { limit: 10, perSource: 8, timeout: 3000 }).catch(() => []);
        const cands = found.filter(x => x.full && !x.preview30 && !String(x.id).startsWith('sc_') && !String(x.id).startsWith('it_') && !String(x.id).startsWith('dz_') && (!m.dur || !x.dur || Math.abs(x.dur - m.dur) <= 12));
        const best = cands.sort((a, b) => scoreCandidate(qn, b) - scoreCandidate(qn, a))[0];
        if (best && scoreCandidate(qn, best) >= 0.6) {
          const tk = await streamToken(env.STREAM_SECRET, uid, best.id);
          return Response.redirect(`${url.origin}/api/stream?id=${encodeURIComponent(best.id)}&uid=${encodeURIComponent(uid)}&s=${tk}`, 302);
        }
      }
    } catch {}
    if (!r) r = new Response('no origin', { status: 404 });
    // SC отдал только encrypted-hls: легальный фолбэк — официальный 30-с превью по имени
    try {
      const t = await scTrackMeta(env, id.slice(3));
      const pv = t && t.title ? await findPreviewByName(env, id, t.title, t.artist || '') : null;
      if (pv) return await streamPreviewUrl(request, url, pv);
    } catch {}
    return r;
  }
  if (id.startsWith('vs_')) return await vsbStream(request, env, id);
  if (id.startsWith('cu_')) {
    const m = await db.kvGet(env, `cu:${id}`);
    if (!m || !m.url) return new Response('no origin', { status: 404 });
    const upc = await fetch(m.url, { headers: range ? { Range: range } : {}, redirect: 'follow' });
    const hc = new Headers();
    for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges']) { const v = upc.headers.get(k); if (v) hc.set(k, v); }
    if (!hc.has('accept-ranges')) hc.set('accept-ranges', 'bytes');
    hc.set('Access-Control-Allow-Origin', '*'); hc.set('Cache-Control', 'no-store');
    return new Response(upc.body, { status: upc.status, headers: hc });
  }
  if (id.startsWith('au_')) {
    const direct = `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(id.slice(3))}/stream?app_name=mirai`;
    // быстрый путь: 302 прямо на CDN Audius (минус один прокси-хоп) — px=1 вернёт старый прокси
    if (url.searchParams.get('px') !== '1') return Response.redirect(direct, 302);
    origin = direct;
  } else if (id.startsWith('ia_')) {
    const raw = await db.cacheGet(env, `hint:${id}`);
    if (raw && raw.ia) origin = `https://archive.org/download/${raw.ia[0]}/${encodeURIComponent(raw.ia[1])}`;
    else {
      const rest = id.slice(3), cut = rest.indexOf('_');
      origin = `https://archive.org/download/${rest.slice(0, cut)}/${encodeURIComponent(rest.slice(cut + 1))}`;
    }
  } else if (id.startsWith('it_') || id.startsWith('dz_')) {
    // official 30s preview (Deezer/iTunes public API field) — единственный легальный источник для этих id
    let pv = await db.kvGet(env, `pv:${id}`);
    if (!pv || !pv.url) {
      const meta = await lookupPreview(id);
      if (!meta || !meta.hint) return new Response('no preview', { status: 404 });
      pv = { url: meta.hint };
      await db.kvSet(env, `pv:${id}`, pv, 86400);
    }
    return await streamPreviewUrl(request, url, pv);
  } else {
    let hint = await db.cacheGet(env, `hint:${id}`);
    if (!hint || !hint.hint) {
      hint = await lookupPreview(id);
      if (hint && hint.hint) await db.cachePut(env, `hint:${id}`, hint, TTL.search);
    }
    origin = hint && hint.hint ? hint.hint : null;
  }
  if (!origin) return new Response('no origin', { status: 404 });

  const up = await fetch(origin, { headers, redirect: 'follow' });
  const h = new Headers();
  for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
    const v = up.headers.get(k); if (v) h.set(k, v);
  }
  if (!h.has('accept-ranges')) h.set('accept-ranges', 'bytes');
  h.set('Access-Control-Allow-Origin', '*');
  h.set('Cache-Control', 'no-store');
  return new Response(up.body, { status: up.status, headers: h });
}

// ── @VoiceShazamBot: выдача полного трека клиенту ──
async function proxyTgFile(env, fid, request) {
  const g = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/getFile`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ file_id: fid }),
  }).then(r => r.json()).catch(() => null);
  const p = g && g.result && g.result.file_path;
  if (!p) return new Response('no origin', { status: 404 });
  const range = request.headers.get('range');
  const up = await fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${p}`, { headers: range ? { Range: range } : {}, redirect: 'follow' });
  const h = new Headers();
  for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges']) { const v = up.headers.get(k); if (v) h.set(k, v); }
  if (!h.has('accept-ranges')) h.set('accept-ranges', 'bytes');
  h.set('Access-Control-Allow-Origin', '*');
  h.set('Cache-Control', 'no-store');
  return new Response(up.body, { status: up.status, headers: h });
}

async function vsbStream(request, env, id) {
  const fid = await db.kvGet(env, `vsb:fid:${id}`).catch(() => null);
  if (fid) return await proxyTgFile(env, fid, request);
  const t0 = await db.cacheGet(env, `track:${id}`).catch(() => null);
  let buf = null;
  const meta = t0 && t0._vsb ? t0._vsb : null;
  if (meta) buf = await vsbDownload(env, meta, console.log).catch(() => null);
  if (!buf) {
    // файл бота уехал из последних сообщений — перезапросим по названию
    const q = `${(t0 && t0.artist) || ''} ${(t0 && t0.title) || ''}`.trim() || (t0 && t0.title) || '';
    if (!q) return new Response('no origin', { status: 404 });
    let r = null;
    try {
      r = await Promise.race([
        vsbTrack(env, q, console.log),
        new Promise(res => setTimeout(() => res(null), 20000)),
      ]);
    } catch (vsbErr) { console.log('vsb: search failed', vsbErr?.message || vsbErr); }
    if (!r || !r.meta) return new Response('no origin', { status: 404 });
    buf = await vsbDownload(env, r.meta, console.log).catch(() => null);
    if (!buf) return new Response('no origin', { status: 404 });
    if (t0) {
      t0._vsb = { docId: r.meta.docId, accessHash: r.meta.accessHash };
      await db.cachePut(env, `track:${id}`, t0, 86400).catch(() => {});
    }
  }
  // один раз кладём файл боту в чат владельца → file_id, дальше мгновенно
  const name = `${String((t0 && t0.artist) || 'Miras').slice(0, 40)} - ${String((t0 && t0.title) || id).slice(0, 40)}`.replace(/[^\wа-яёА-ЯЁ -]/g, '') + '.mp3';
  const fd = new FormData();
  fd.append('chat_id', String(env.TELEGRAM_OWNER_ID || '').trim());
  fd.append('audio', new Blob([buf], { type: 'audio/mpeg' }), name);
  const res = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendAudio`, { method: 'POST', body: fd });
  const j = await res.json().catch(() => null);
  const fid2 = j && j.result && j.result.audio && j.result.audio.file_id;
  if (fid2) {
    await db.kvSet(env, `vsb:fid:${id}`, fid2, 604800).catch(() => {});
    return await proxyTgFile(env, fid2, request);
  }
  console.log('vsb sendAudio fail:', String((j && j.description) || res.status).slice(0, 120));
  return new Response(buf, { headers: { 'Content-Type': 'audio/mpeg', 'Content-Length': String(buf.byteLength || buf.length), 'Access-Control-Allow-Origin': '*', 'Accept-Ranges': 'bytes' } });
}

// ── lyrics (LRCLIB only when Grok disabled) ──

// ── music health-check: lazy каждые 15 мин, 3 трека-маяка, алерт владельцу при сбое ──
async function musicHealth(env) {
  const last = await db.kvGet(env, 'musichealth') || {};
  if (last.ts && Date.now() - last.ts < 15 * 60 * 1000) return last;
  const probes = ['sc_2220184487', 'au_2x6rAy', 'dz_4144483362'];
  const res = {};
  for (const pid of probes) {
    try {
      let ok = false;
      if (pid.startsWith('sc_')) { const m = await scTrackMeta(env, pid.slice(3)); ok = !!(m && m.title); }
      else if (pid.startsWith('au_')) { const m = await audiusTrack(pid.slice(3)); ok = !!(m && m.title); }
      else if (pid.startsWith('dz_')) { const m = await lookupPreview(pid); ok = !!(m && m.hint); }
      res[pid.slice(0, 2)] = ok ? 'ok' : 'fail';
    } catch { res[pid.slice(0, 2)] = 'fail'; }
  }
  const failed = Object.values(res).filter(v => v === 'fail').length;
  const rec = { ts: Date.now(), res, failed, alerted: false };
  if (failed >= 2 && !last.alertedAtSpike) {
    try {
      const msg = `Miras music health: ${failed}/3 источников не ответили (${JSON.stringify(res)})`;
      await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: OWNER(env), text: msg }) });
      rec.alerted = true;
    } catch {}
  }
  if (failed < 2) rec.alertedAtSpike = false;
  else rec.alertedAtSpike = last.alertedAtSpike || true;
  await db.kvSet(env, 'musichealth', rec, 86400);
  return rec;
}

async function lyricsRoute(env, url) {
  const id = url.searchParams.get('id') || '';
  const title = (url.searchParams.get('title') || '').trim();
  const artist = (url.searchParams.get('artist') || '').trim();
  const dur = parseInt(url.searchParams.get('dur') || '0', 10) || 0;
  const force = url.searchParams.get('force') === '1';
  const ck = `lyrics:${id}:${normalize(`${artist} ${title}`)}`;
  if (!force) {
    const cached = await db.cacheGet(env, ck);
    if (cached) return json(cached);
  }
  // language guard: never show lyrics in a different script than the track's own (RU song -> RU text)
  const trackLang = langOf(`${artist} ${title}`);
  const langOk = (txt) => { const l = langOf(txt); return l === trackLang || l === 'mix' || trackLang === 'mix'; };
  let result = { status: 'none' };
  try {
    // candidate pairs: cleaned title × cleaned artist ( tolerate ±5s via no-duration retry )
    const pairs = lyricCandidates(title, artist);
    const UA = { 'User-Agent': 'mirai-app' };
    const gets = await Promise.all(pairs.filter(([t, a]) => a).map(([t, a, withDur]) => {
      const u = `https://lrclib.net/api/get?track_name=${encodeURIComponent(t)}&artist_name=${encodeURIComponent(a)}${withDur && dur ? `&duration=${dur}` : ''}`;
      return fetch(u, { headers: UA, signal: AbortSignal.timeout(3800) }).then(r => r.json()).catch(() => null);
    }));
    const okDur = (x) => !dur || !x.duration || Math.abs(x.duration - dur) <= 3;
    const usable = (x) => x && (x.syncedLyrics || x.plainLyrics) && langOk(x.syncedLyrics || x.plainLyrics) && okDur(x);
    const pick = gets.find(usable) || null;
    let best = pick;
    if (!best) {
      // step 2: поиск «артист + тайтл»; step 3: только тайтл (re-upload кейсы), фильтр ±3с
      const vs = [...new Set(pairs.map(p => p[0]))];
      const attempts = [`${artist} ${title}`.trim(), title, ...vs.map(v => `${artist} ${v}`.trim()), ...vs];
      const sim = (a, b) => { const A = normalize(a), B = normalize(b); if (!A || !B) return 0; let hit = 0; for (let i = 0; i < Math.min(A.length, 40); i++) if (B.includes(A.slice(0, 12))) hit++; return Math.min(1, (B.includes(A.slice(0, Math.min(16, A.length))) ? 1 : 0) + hit * 0.02); };
      // все поисковые запросы параллельно (раньше шли по очереди: до 4×3.8с); приоритет — по порядку attempts
      const srs = await Promise.all(attempts.slice(0, 5).map(q => fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, { headers: UA, signal: AbortSignal.timeout(3500) }).then(r => r.json()).catch(() => [])));
      for (const sr of srs) {
        if (!Array.isArray(sr) || !sr.length) continue;
        const pool = sr.filter(x => (x.syncedLyrics || x.plainLyrics) && langOk(x.syncedLyrics || x.plainLyrics));
        best = pool.filter(okDur).sort((a, b) => (b.syncedLyrics ? 1 : 0) - (a.syncedLyrics ? 1 : 0) || sim(b.trackName, title) - sim(a.trackName, title))[0]
          || pool.filter((x) => sim(x.trackName, title) >= 0.5).sort((a, b) => (b.syncedLyrics ? 1 : 0) - (a.syncedLyrics ? 1 : 0))[0]
          || null;
        if (best) break;
      }
    }
    if (best && best.syncedLyrics) result = { status: 'synced', lines: parseLrc(best.syncedLyrics) };
    else if (best && best.plainLyrics) result = { status: 'plain', text: best.plainLyrics, note: 'Текст может быть неточным' };
    else result = { status: 'none' };
  } catch { result = { status: 'none' }; }
  // real lyrics only: no AI-written text, no voice recognition
  if (result.status === 'plain' && dur >= 30 && result.text) {
    const raw = result.text.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 80);
    if (raw.length >= 4) {
      const weights = raw.map(l => Math.max(2, l.length));
      const total = weights.reduce((a, b) => a + b, 0);
      let acc = 0;
      const lines = raw.map((l, i) => { const t = Math.round(dur * acc / total); acc += weights[i]; return [t, l]; });
      result = { status: 'approx', lines, note: 'Текст может быть неточным' };
    }
  }
  await db.cachePut(env, ck, result, result.status === 'none' ? TTL.lyricsMiss : TTL.lyrics);
  return json(result);
}

const MOOD_DEFAULTS = {
  'calm-slow': ['lo-fi chill mix', 'ambient calm', 'acoustic peaceful'],
  'calm-fast': ['chill house mix', 'indie pop feel good', 'deep house relax'],
  'dark-slow': ['dark ambient mix', 'moody rnb', 'sad piano'],
  'dark-fast': ['hard techno mix', 'phonk drift', 'dubstep drop'],
  'light-slow': ['soft pop ballads', 'dreamy indie', 'soulful slow jams'],
  'light-fast': ['pop party 2024', 'dance hits mix', 'upbeat funk'],
};

function sanitizeSettings(s) {
  const out = {};
  if (s && typeof s === 'object') {
    if ('accent' in s) out.accent = String(s.accent).slice(0, 20);
    if ('blur' in s) out.blur = Math.min(3, Math.max(0, +s.blur || 0));
    if ('radius' in s) out.radius = Math.min(28, Math.max(6, +s.radius || 0));
    if ('density' in s) out.density = String(s.density).slice(0, 12);
    if ('font' in s) out.font = String(s.font).slice(0, 16);
    if ('effect' in s && ALL_EFFECTS.includes(s.effect)) out.effect = s.effect;
    if ('effParams' in s && typeof s.effParams === 'object') {
      const allowed = ['color', 'intensity', 'speed', 'sensitivity', 'density'];
      const p = {};
      for (const k of allowed) if (k in s.effParams) p[k] = Math.min(2, Math.max(0, +s.effParams[k] || 0));
      if (Object.keys(p).length) out.effParams = p;
    }
    if ('volume' in s) out.volume = Math.min(1, Math.max(0, +s.volume));
    if ('glass' in s && typeof s.glass === 'object' && s.glass) {
      const g = s.glass, og = {};
      if ('a' in g) og.a = Math.min(40, Math.max(8, +g.a || 8));
      if ('b' in g) og.b = Math.min(40, Math.max(6, +g.b || 6));
      if ('s' in g) og.s = Math.min(220, Math.max(80, +g.s || 150));
      if ('h' in g) og.h = Math.min(35, Math.max(0, +g.h || 21));
      if ('fx' in g) og.fx = Math.min(110, Math.max(10, +g.fx || 44));
      if ('edge' in g) og.edge = Math.min(90, Math.max(10, +g.edge || 48));
      if (Object.keys(og).length) out.glass = og;
    }
    if ('eq' in s && typeof s.eq === 'object') {
      const BANDS = ['b31', 'b62', 'b125', 'b250', 'b500', 'b1k', 'b2k', 'b4k', 'b8k', 'b16k'];
      const bands = {};
      for (const k of BANDS) if (k in s.eq) bands[k] = Math.min(12, Math.max(-12, +s.eq[k] || 0));
      if (Object.keys(bands).length) out.eq = bands;
    }
    if ('quality' in s) out.quality = String(s.quality).slice(0, 8);
    if ('smooth' in s) out.smooth = ['auto', 'max', 'eco'].includes(s.smooth) ? s.smooth : 'auto';
    if ('bassBoost' in s) out.bassBoost = Math.min(12, Math.max(0, +s.bassBoost || 0));
    if ('loudnorm' in s) out.loudnorm = !!s.loudnorm;
    if ('crossfade' in s) out.crossfade = Math.min(12, Math.max(0, +s.crossfade || 0));
    if ('mono' in s) out.mono = !!s.mono;
    if ('autoplay' in s) out.autoplay = !!s.autoplay;
    if ('speed' in s) out.speed = Math.min(2, Math.max(0.5, +s.speed || 1));
    if ('lyrFont' in s) out.lyrFont = String(s.lyrFont).slice(0, 16);
    if ('lyrSize' in s) out.lyrSize = Math.min(30, Math.max(12, +s.lyrSize || 18));
    if ('lyrAlign' in s) out.lyrAlign = ['left', 'center'].includes(s.lyrAlign) ? s.lyrAlign : 'center';
    if ('lyrOffset' in s) out.lyrOffset = Math.min(5, Math.max(-5, +s.lyrOffset || 0));
    if ('haptics' in s) out.haptics = !!s.haptics;
    if ('reduceMotion' in s) out.reduceMotion = !!s.reduceMotion;
    if ('notify' in s) out.notify = !!s.notify;
    if ('darkCards' in s) out.darkCards = !!s.darkCards;
    if ('wallDim' in s) out.wallDim = Math.min(80, Math.max(0, Math.round(+s.wallDim || 16)));
    const pic = (v, max) => { const w = String(v || ''); return (w.startsWith('data:image/') && w.length <= max) || (/^https:\/\//.test(w) && w.length <= 600) ? w.slice(0, max) : ''; };
    if ('cardWall' in s) out.cardWall = pic(s.cardWall, 520000);
    if ('heroCover' in s) out.heroCover = pic(s.heroCover, 520000);
  }
  return out;
}


// ── admin helpers ──

async function tgApi(env, method, body) {
  try {
    return await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }).then(x => x.json());
  } catch { return null; }
}
async function botSend(env, uid, text) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: Number(uid), text: String(text).slice(0, 800), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(5000),
    }).then(x => x.json());
    return !!r.ok;
  } catch { return false; }
}
async function adminOverview(env) {
  const day = new Date().toISOString().slice(0, 10);
  const one = async (sql, bind = []) => { try { const r = await env.DB.prepare(sql).bind(...bind).first(); return r ? Object.values(r)[0] : 0; } catch { return 0; } };
  const [users, newToday, pro, plays, listenSec, searchesToday, errCount] = await Promise.all([
    one('SELECT COUNT(*) c FROM users'),
    one('SELECT COUNT(*) c FROM users WHERE created > ?1', [Math.floor(Date.now() / 1000) - 86400]),
    one('SELECT COUNT(*) c FROM pro WHERE until > ?1', [Date.now()]),
    one(`SELECT SUM(n) c FROM counters WHERE k='played'`),
    one(`SELECT SUM(n) c FROM counters WHERE k='listen_sec'`),
    one('SELECT SUM(n) c FROM counters WHERE k=?1', [`q:${day}`]),
    one(`SELECT COUNT(*) c FROM cache WHERE k LIKE 'log:%' AND exp > ?1`, [Date.now()]),
  ]);
  let plays7 = [];
  try {
    const r = await env.DB.prepare(`SELECT strftime('%Y-%m-%d', at/1000, 'unixepoch') d, COUNT(*) c FROM history WHERE kind='play' GROUP BY d ORDER BY d DESC LIMIT 7`).all();
    plays7 = (r.results || []).map(x => ({ d: x.d, n: x.c })).reverse();
  } catch {}
  let top = [];
  try {
    const r = await env.DB.prepare(`SELECT ref, COUNT(*) c, MAX(json) j FROM history WHERE kind='play' GROUP BY ref ORDER BY c DESC LIMIT 8`).all();
    top = (r.results || []).map(x => { try { const t = JSON.parse(x.j); return { id: x.ref, title: t.title, artist: t.artist, cover: t.cover, plays: x.c }; } catch { return null; } }).filter(Boolean);
  } catch {}
  let recent = [];
  try {
    const r = await env.DB.prepare(`SELECT u.id, u.nickname, u.tg_name, u.created, p.until AS pro_until FROM users u LEFT JOIN pro p ON p.uid = u.id ORDER BY u.created DESC LIMIT 10`).all();
    recent = r.results || [];
  } catch {}
  return { users, newToday, pro, plays, hours: Math.round((listenSec || 0) / 360) / 10, searchesToday, errors: errCount, plays7, top, recent };
}
async function adminUsers(env, q, offset) {
  const day = new Date().toISOString().slice(0, 10);
  const like = `%${q.replace(/[%_]/g, '')}%`;
  let rows = [];
  try {
    const base = `SELECT u.id, u.nickname, u.tg_name, u.created, p.until AS pro_until,
      (SELECT n FROM counters c WHERE c.uid=u.id AND c.k='played') AS plays,
      (SELECT n FROM counters c WHERE c.uid=u.id AND c.k=?1) AS searches,
      (SELECT COUNT(*) FROM favs f WHERE f.uid=u.id) AS favs
      FROM users u LEFT JOIN pro p ON p.uid=u.id`;
    const sql = q
      ? `${base} WHERE u.nick_lc LIKE ?2 OR u.id LIKE ?2 OR LOWER(u.tg_name) LIKE ?2 ORDER BY u.created DESC LIMIT 40 OFFSET ?3`
      : `${base} ORDER BY u.created DESC LIMIT 40 OFFSET ?2`;
    const bind = q ? [`q:${day}`, like, offset] : [`q:${day}`, offset];
    const r = await env.DB.prepare(sql).bind(...bind).all();
    rows = (r.results || []).map(x => ({ ...x, pro: !!(x.pro_until && x.pro_until > Date.now()) }));
  } catch (e) { return { users: [], error: String(e).slice(0, 80) }; }
  return { users: rows };
}
async function adminUser(env, target) {
  const rec = await db.getUser(env, target);
  if (!rec) return { user: null };
  const proUntil = await env.DB.prepare('SELECT until FROM pro WHERE uid=?').bind(target).first();
  const stats = await db.userStats(env, target);
  const st = await db.getSettings(env, target);
  const hist = await db.listHistory(env, target, 'play', 8);
  return { user: { ...rec, pro_until: proUntil?.until || 0, stats, settings: st || {}, history: hist } };
}

// ── Telegram profile photo proxy (bot token never reaches the client) ──
async function tgPhoto(env, uid) {
  const ck = `tgph:${uid}`;
  const cached = await db.cacheGet(env, ck);
  if (cached && !cached.b64) return null; // known-no-photo
  if (cached && cached.b64) return cached;
  try {
    const ph = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/getUserProfilePhotos`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: Number(uid), limit: 1 }), signal: AbortSignal.timeout(4000),
    }).then(r => r.json());
    const sizes = ph?.result?.photos?.[0];
    if (!sizes) return null;
    const big = sizes[sizes.length - 1];
    const gf = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/getFile`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file_id: big.file_id }), signal: AbortSignal.timeout(4000),
    }).then(r => r.json());
    if (!gf?.result?.file_path) return null;
    const bin = await fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${gf.result.file_path}`, { signal: AbortSignal.timeout(5000) });
    const buf = await bin.arrayBuffer();
    let s = '', bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const out = { b64: btoa(s), unique: big.file_unique_id };
    await db.cachePut(env, ck, out, 3600);
    return out;
  } catch { return null; }
}

// lyric matching candidates: strip remix/feat/brackets/labels, tolerate duration mismatch
// language detector: кириллица vs латиница; 'mix' if both significant
function langOf(s) {
  const str = String(s || '');
  const cyr = (str.match(/[\u0400-\u04FF]/g) || []).length;
  const lat = (str.match(/[A-Za-z]/g) || []).length;
  if (cyr >= 4 && lat >= 4) return 'mix';
  if (cyr >= 4) return 'cyr';
  if (lat >= 4) return 'lat';
  return 'mix';
}
function lyricCandidates(title, artist) {
  const clean = (s) => String(s || '')
    .replace(/[(\[][^)\]]]*(official|lyrics?|audio|video|remix|feat|ft|extended|radio edit|visualizer| performance|hardtekk|sped up|slowed|nightcore|speed up)[^)\]]*[)\]]*/gi, '')
    .replace(/\s+-\s+(official|lyric[s]?|audio|video|visualizer).*$/i, '')
    .replace(/\s+(feat|ft)\.?\s+.*$/i, '')
    .replace(/\s{2,}/g, ' ').trim();
  const t = clean(title) || title;
  // варианты: снять хвосты « - (что угодно)» и « (что угодно)» — ремиксы/релоады часто несут мусор в имени
  const variants = [t];
  const stripTail = (x) => x.replace(/\s+-\s+[(\[]?[^-()\[\]]*[)\]]?$/i, '').replace(/\s+[(\[][^)\]]*[)\]]$/i, '').replace(/\s+-\s+\S+$/i, '').replace(/\s{2,}/g, ' ').trim();
  let cur = t;
  for (let i = 0; i < 3; i++) { cur = stripTail(cur); if (cur && cur.length >= 3 && !variants.includes(cur)) variants.push(cur); else break; }
  const a0 = String(artist || '').trim();
  const artists = [a0, ...a0.split(/[,&/]+/).map(x => x.trim()).filter(Boolean)];
  const pairs = [];
  for (const v of variants) {
    for (const a of [...new Set(artists)]) {
      if (a) pairs.push([v, a, true], [v, a, false]);
    }
    if (a0) pairs.push([v, a0, false]);
    pairs.push([v, '', false]); // title-only: поиск без артиста (re-upload/feat кейсы)
  }
  if (t !== title) pairs.push([title, artist, false]);
  return pairs.slice(0, 10);
}

// ── mini track shape for playlists ──
function miniTrack(t) {
  return { id: String(t.id || '').slice(0, 60), title: String(t.title || '').slice(0, 120), artist: String(t.artist || '').slice(0, 80), dur: Math.round(+t.dur || 0), cover: String(t.cover || '').slice(0, 300), genre: String(t.genre || '').slice(0, 24) };
}

// ── covers proxy: cacheable, CORS, size upgrade, designed placeholder fallback ──
async function coverRoute(env, url, route) {
  const raw = route.startsWith('cover/') ? route.slice(6) : (url.searchParams.get('id') || '');
  const tid = decodeURIComponent(raw).slice(0, 80);
  if (!tid || !/^([a-z]{1,4}_[\w|.~%-]{1,180}|[\w-]{3,60})$/i.test(tid)) return new Response('bad id', { status: 400 });
  let s = parseInt(url.searchParams.get('s') || '320', 10) || 320;
  s = COVER_SIZES.reduce((best, x) => Math.abs(x - s) < Math.abs(best - s) ? x : best, COVER_SIZES[0]);
  const cache = caches.default;
  const ckey = new Request(`https://mirai-cover.internal/${tid}?s=${s}`);
  try { const hit = await cache.match(ckey); if (hit) return hit; } catch {}
  let cover = '';
  try {
    let t = await db.cacheGet(env, `track:${tid}`);
    if (!t) { t = await resolveUnified(env, tid); if (t) await db.cachePut(env, `track:${tid}`, t, TTL.search); }
    if (t && !t.unavailable) cover = String(t.cover || '');
  } catch {}
  // upgrade size tokens to the best available variant
  const want = s >= 640 ? 't1200x1200' : (s >= 320 ? 't500x500' : 't200x200');
  let up = cover;
  if (/t\d+x\d+\.(jpg|png|webp)/i.test(up)) {
    up = up.replace(/t\d+x\d+\.(jpg|png|webp)/i, `${want}.$1`);
  } else if (up.includes('-large')) up = up.replace('-large', want);
  const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; MirasCover/1.0)' };
  let resp = null;
  for (const candidate of [up, cover]) {
    if (!candidate) continue;
    try {
      const r = await fetch(candidate, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(6000) });
      const buf = await r.arrayBuffer();
      if (r.ok && buf.byteLength > 1000) { resp = new Response(buf, { headers: { 'Content-Type': r.headers.get('content-type') || 'image/jpeg', 'Cache-Control': 'public, max-age=2592000, immutable', 'Access-Control-Allow-Origin': '*' } }); break; }
    } catch {}
  }
  if (!resp) {
    // deterministic gradient placeholder from the track id + Miras mark
    let h = 0; for (const ch of tid) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const h1 = h % 360, h2 = (h1 + 80 + (h % 90)) % 360;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h1},34%,14%)"/><stop offset="1" stop-color="hsl(${h2},40%,26%)"/></linearGradient></defs><rect width="100" height="100" rx="14" fill="url(#g)"/><path d="M44 68V36l16-3v29" stroke="rgba(255,255,255,.75)" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="41" cy="68" r="4" fill="rgba(255,255,255,.75)"/><circle cx="57" cy="62" r="4" fill="rgba(255,255,255,.75)"/></svg>`;
    resp = new Response(svg, { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=2592000, immutable', 'Access-Control-Allow-Origin': '*' } });
  }
  try { await cache.put(ckey, resp.clone()); } catch {}
  return resp;
}
