// SoundCloud adapter — public web API (client_id from public assets) + fMP4 HLS relay.
// Only freely provided public streams; no DRM circumvention, no paid access.
// Mirrors bot.py caching scheme: search cache (upstream), stream meta TTL 1800s,
// soft concurrency limiter, human-readable failures (all surfaced as generic source errors).
import * as db from './db.js';

const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36', 'Accept': 'application/json' };
const SC_API = 'https://api-v2.soundcloud.com';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ── soft per-isolate concurrency limiter (bot.py Semaphore(2) analog) ──
let ACTIVE = 0;
async function withSlot(fn) {
  const t0 = Date.now();
  while (ACTIVE >= 4) {
    if (Date.now() - t0 > 2500) break; // do not stall the request pipeline
    await sleep(120);
  }
  ACTIVE++;
  try { return await fn(); } finally { ACTIVE--; }
}

async function rawText(url, ms = 5000) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`sc status ${r.status}`);
  return r.text();
}
async function jfetch(url, ms = 4500) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`sc status ${r.status}`);
  return r.json();
}

// ── client_id: env secret → kv cache (24h) → scrape public assets (heavy, rare) ──
let CID_MEM = null, CID_AT = 0;
export async function clientId(env) {
  const out = [];
  const envCid = String(env.SOUNDCLOUD_CLIENT_ID || '').trim();
  if (envCid) out.push(envCid);
  if (CID_MEM && Date.now() - CID_AT < 3600000 && !out.includes(CID_MEM)) out.push(CID_MEM);
  try {
    const kv = await db.cacheGet(env, 'sc:cid');
    if (kv && kv.cid && Date.now() - (kv.at || 0) < 86400000 && !out.includes(kv.cid)) out.push(kv.cid);
  } catch {}
  if (out.length) return out;
  // scrape: homepage → asset scripts → client_id literal (once per 24h, cached in D1)
  const html = await rawText('https://soundcloud.com/', 6000);
  const assets = [...new Set([...html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"']+\.js/g)].map(m => m[0]))].slice(0, 8);
  const found = new Set();
  await Promise.all(assets.map(async u => {
    try {
      const js = await rawText(u, 8000);
      for (const m of js.matchAll(/["']?client_id["']?\s*[:=]\s*["']([0-9a-zA-Z]{28,45})["']/g)) found.add(m[1]);
    } catch {}
  }));
  if (!found.size) throw new Error('sc client_id unavailable');
  const cid = [...found][0];
  CID_MEM = cid; CID_AT = Date.now();
  try { await db.cachePut(env, 'sc:cid', { cid, at: Date.now() }, 86400); } catch {}
  return [cid];
}

let GOOD_CID = null;
async function scCall(env, path, ms = 4500) {
  const cids = await clientId(env);
  if (GOOD_CID && cids.includes(GOOD_CID)) cids.unshift(...cids.splice(cids.indexOf(GOOD_CID), 1));
  let lastErr = null;
  for (const cid of cids) {
    try {
      const j = await jfetch(`${path.includes('?') ? path + '&' : path + '?'}client_id=${cid}`, ms);
      GOOD_CID = cid;
      return j;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('sc unreachable');
}

// ── normalization (bot.py: name, artist, duration, cover, url/id) ──
function scMap(t) {
  if (!t || t.kind !== 'track' || !t.id) return null;
  const u = t.user || {}, pm = t.publisher_metadata || {};
  return {
    id: `sc_${t.id}`,
    title: String(t.title || '').trim(),
    artist: String(pm.artist || u.username || 'SoundCloud').trim(),
    dur: Math.round((t.duration || 0) / 1000),
    cover: String(t.artwork_url || u.avatar_url || '').replace(/large(?=\.\w+$)/, 't500x500'),
    genre: String(t.genre || ''), plays: t.playback_count || 0,
    full: true, preview30: false,
  };
}

// ── search: text query or direct permalink ──
export async function scSearch(env, q, limit = 12) {
  return withSlot(async () => {
    const d = await scCall(env, `${SC_API}/search/tracks?q=${encodeURIComponent(String(q).slice(0, 120))}&limit=${Math.min(50, limit + 10)}`);
    return (d.collection || [])
      .filter(t => t.kind === 'track' && t.streamable && t.policy !== 'SNIPPET' && (t.duration || 0) > 30000)
      .slice(0, limit).map(scMap).filter(Boolean);
  });
}

const URL_RE = /^https?:\/\/(www\.|m\.)?(soundcloud\.com|snd\.sc)\/\S+$/i;
export function isSoundCloudUrl(s) { return URL_RE.test(String(s || '').trim()); }
export async function scResolve(env, url) {
  return withSlot(async () => {
    const d = await scCall(env, `${SC_API}/resolve?url=${encodeURIComponent(String(url).trim())}`);
    return d && d.kind === 'track' && d.streamable && d.policy !== 'SNIPPET' ? scMap(d) : null;
  });
}

export async function scTrackMeta(env, tid) {
  const t = await scCall(env, `${SC_API}/tracks/${encodeURIComponent(tid)}`);
  const m = scMap(t);
  if (!m || !t.streamable || t.policy === 'SNIPPET') return null;
  // честные метаданные: у MONETIZE-треков полный звук только в encrypted-HLS (обход = DRM, запрещён).
  // Нет progressive/plain-HLS → легально лишь 30-с превью: помечаем заранее, клиент показывает бейдж и 0:30.
  const trs = (t.media && t.media.transcodings) || [];
  const fullOk = trs.some((x) => (x.format && x.format.protocol === 'progressive') || /mp3/.test(x.preset || '') || (x.format && x.format.protocol === 'hls'));
  if (!fullOk) return { ...m, full: false, preview: true, dur: 30, durFull: m.dur, src: 'sc-preview' };
  return m;
}

// ── HLS → fMP4: playlist → patched init + sidx + segment list (all sizes known) ──
const META_MEM = new Map(); // tid -> { at, meta }
const PROG_MEM = new Map(); // tid -> { at, promise } — in-flight дедуп: один resolve на параллельный шквал
async function rawBuf(url, ms = 8000) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`sc seg ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
function u32be(u8, off, v) { u8[off] = (v >>> 24) & 255; u8[off + 1] = (v >>> 16) & 255; u8[off + 2] = (v >>> 8) & 255; u8[off + 3] = v & 255; }
function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s); }
function unb64(s) { const bin = atob(s); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8; }

function findChild(u8, boxStart, boxSize, type) {
  let off = boxStart + 8;
  const end = boxStart + boxSize;
  const want = [...type].map(c => c.charCodeAt(0));
  while (off + 8 <= end) {
    const size = (u8[off] << 24) | (u8[off + 1] << 16) | (u8[off + 2] << 8) | u8[off + 3];
    if (size < 8) break;
    if (want.every((c, i) => u8[off + 4 + i] === c)) return { start: off, size };
    off += size;
  }
  return null;
}
// top-level file boxes start at offset 0 (children start at boxStart+8)
function findTop(u8, type) {
  let off = 0;
  const want = [...type].map(c => c.charCodeAt(0));
  while (off + 8 <= u8.length) {
    const size = (u8[off] << 24) | (u8[off + 1] << 16) | (u8[off + 2] << 8) | u8[off + 3];
    if (size < 8) break;
    if (want.every((c, i) => u8[off + 4 + i] === c)) return { start: off, size };
    off += size;
  }
  return null;
}
// set mvhd/mdhd/tkhd durations + inject mehd into mvex (Chrome needs real mvhd duration)
function patchInit(init, totalMs, sampleRate) {
  const u8 = new Uint8Array(init);
  const totalSamples = Math.round(totalMs * sampleRate / 1000);
  const moov = findTop(u8, 'moov');
  if (!moov) return u8;
  const mvhd = findChild(u8, moov.start, moov.size, 'mvhd');
  const trak = findChild(u8, moov.start, moov.size, 'trak');
  const mdia = trak && findChild(u8, trak.start, trak.size, 'mdia');
  const mdhd = mdia && findChild(u8, mdia.start, mdia.size, 'mdhd');
  const tkhd = trak && findChild(u8, trak.start, trak.size, 'tkhd');
  const mvex = findChild(u8, moov.start, moov.size, 'mvex');
  const dv = new DataView(u8.buffer);
  if (mvhd && u8[mvhd.start + 8] === 0) dv.setUint32(mvhd.start + 24, Math.min(totalMs, 0xFFFFFFFF));
  if (mdhd && u8[mdhd.start + 8] === 0) dv.setUint32(mdhd.start + 24, Math.min(totalSamples, 0xFFFFFFFF));
  if (tkhd && u8[tkhd.start + 8] === 0) dv.setUint32(tkhd.start + 28, Math.min(totalMs, 0xFFFFFFFF));
  if (mvex && !findChild(u8, mvex.start, mvex.size, 'mehd')) {
    const out = new Uint8Array(u8.length + 16);
    out.set(u8.slice(0, mvex.start + 8), 0);
    u32be(out, mvex.start + 8, 16); out[mvex.start + 12] = 0x6d; out[mvex.start + 13] = 0x65; out[mvex.start + 14] = 0x68; out[mvex.start + 15] = 0x64; // mehd
    u32be(out, mvex.start + 20, Math.min(totalSamples, 0xFFFFFFFF));
    out.set(u8.slice(mvex.start + 8), mvex.start + 24);
    u32be(out, mvex.start, mvex.size + 16);
    u32be(out, moov.start, moov.size + 16);
    return out;
  }
  return u8;
}
function buildSidx(tid, segs) {
  const n = segs.length;
  const size = 34 + n * 12; // v0: header 34 bytes (reserved u32 + reference_count u16), then 12-byte entries
  const s = new Uint8Array(size);
  u32be(s, 0, size); s[4] = 0x73; s[5] = 0x69; s[6] = 0x64; s[7] = 0x78; // sidx
  u32be(s, 8, 0); // version 0
  u32be(s, 12, Math.min(Number(tid) || 1, 0xFFFFFFFF)); // reference_ID
  u32be(s, 16, 1000); // timescale ms
  u32be(s, 20, 0); u32be(s, 24, 0); // earliest_presentation, first_offset
  u32be(s, 28, 0); // reserved
  s[32] = (n >> 8) & 0xFF; s[33] = n & 0xFF; // reference_count u16
  let o = 34;
  for (const sg of segs) {
    u32be(s, o, sg.size & 0x7FFFFFFF);
    u32be(s, o + 4, sg.dur & 0xFFFFFFFF);
    u32be(s, o + 8, 0x90000000); // starts_with_SAP=1 SAP_type=1
    o += 12;
  }
  return s;
}

async function scStreamMeta(env, tid, quality = 'high', force = false) {
  // ── быстрый путь: прогрессивный mp3 (mp3_0_1). SC ушёл с aac-пресетов: старый
  // сборщик sidx падал -> 404 -> юзеры ждали звук. Прогрессив = прямая ссылка. ──
  const pk = `sc:prog:${tid}`;
  if (!force) {
    try {
      const pr = await db.cacheGet(env, pk);
      if (pr && pr.url && Date.now() - (pr.at || 0) < 900000) return pr; // 15 минут жизни подписи (SC live ~30 мин); протухнет — wdTick alt=1 перерresolveит
      if (pr && pr.url && Date.now() - (pr.at || 0) >= 900000) force = true; // ссылка протухла — переresolve
    } catch {}
  }
  if (!force) {
    // in-flight дедуп: search-warm + preload + probe + scWarm бьют одновременно —
    // все ждут ОДИН resolve вместо ~5-10 параллельных scCall
    const key = String(tid);
    const infl = PROG_MEM.get(key);
    if (infl && Date.now() - infl.at < 10000) {
      const e = await infl.p.catch(() => null);
      if (e && e.url) return e;
    }
    const p = (async () => {
      const t = await scCall(env, `${SC_API}/tracks/${encodeURIComponent(tid)}`);
      if (t && t.streamable && t.media) {
        const prog = (t.media.transcodings || []).find(x => x.format && x.format.protocol === 'progressive')
          || (t.media.transcodings || []).find(x => /mp3/.test(x.preset || ''));
        if (prog) {
          const sj = await jfetch(`${prog.url}?client_id=${(await clientId(env))[0]}`);
          if (sj && sj.url) {
            const entry = { prog: true, url: sj.url, at: Date.now() };
            try { await db.cachePut(env, pk, entry, 7200); } catch {}
            return entry;
          }
        }
      }
      return null;
    })();
    PROG_MEM.set(key, { at: Date.now(), p });
    const e = await p.catch(() => null);
    if (e && e.url) return e;
    PROG_MEM.delete(key);
    // прогрессив не нашёлся — падаем в legacy-сборку ниже
  }
  const q = quality === 'mid' || quality === 'low' ? '96k' : '160k';
  const mk = `${tid}:${q}`;
  const hot = force ? null : META_MEM.get(mk);
  if (hot && Date.now() - hot.at < 900000) return hot.meta;
  const ck = `sc:meta2:${tid}:${q}`; // v2: fixed sidx layout
  let meta = null;
  if (!force) { try { const c = await db.cacheGet(env, ck); if (c && c.segs && c.initB64) meta = c; } catch {} }
  if (!meta) {
    meta = await withSlot(async () => {
      const t = await scCall(env, `${SC_API}/tracks/${encodeURIComponent(tid)}`);
      if (!t || !t.media || !t.streamable) throw new Error('sc not streamable');
      const trs = t.media.transcodings || [];
      // шифрованные HLS (cbc-encrypted-hls) не склеиваются: только открытые, иначе трек недоступен
      const plain = trs.filter(x => x.format && x.format.protocol === 'hls');
      const tr = plain.find(x => x.preset === `aac_${q}`) || plain.find(x => x.preset === 'aac_160k') || plain.find(x => x.preset === 'aac_96k')
        || plain.find(x => x.format && x.format.mime_type === 'audio/mpegurl') || null;
      if (!tr) throw new Error('sc encrypted only');
      const sj = await jfetch(`${tr.url}?client_id=${(await clientId(env))[0]}`);
      const pl = await rawText(sj.url);
      const segs = []; let d = null;
      for (const line of pl.split('\n')) {
        const s = line.trim();
        if (s.startsWith('#EXTINF')) d = Math.round(parseFloat(s.slice(8)) * 1000);
        else if (s && !s.startsWith('#')) { segs.push({ url: s, dur: d || 10000, size: 0 }); d = null; }
      }
      const mapLine = (pl.match(/#EXT-X-MAP[^\n]*/) || [''])[0];
      const initUri = (mapLine.match(/URI="([^"]+)"/) || [])[1];
      if (!initUri || !segs.length) throw new Error('sc bad playlist');
      // sizes via Range 0-0 probes (Content-Range total) — cheap, parallel
      for (let i = 0; i < segs.length; i += 12) {
        await Promise.all(segs.slice(i, i + 12).map(async sg => {
          try {
            const r = await fetch(sg.url, { headers: { ...UA, Range: 'bytes=0-0' }, signal: AbortSignal.timeout(5000) });
            const cr = r.headers.get('content-range') || '';
            sg.size = parseInt((cr.match(/\/(\d+)$/) || [])[1] || '0', 10);
          } catch { sg.size = 0; }
        }));
      }
      if (segs.some(s => !s.size)) throw new Error('sc size probe failed');
      const totalMs = segs.reduce((a, s) => a + s.dur, 0);
      const initBuf = await rawBuf(initUri);
      const patched = patchInit(initBuf, totalMs, 44100);
      const sidx = buildSidx(tid, segs);
      return { tid: String(tid), initB64: b64(patched), sidxB64: b64(sidx), segs, headerLen: patched.length + sidx.length, total: patched.length + sidx.length + segs.reduce((a, s) => a + s.size, 0), dur: Math.round(totalMs / 1000) };
    });
    try { await db.cachePut(env, ck, meta, 1800); } catch {}
  }
  META_MEM.set(mk, { at: Date.now(), meta });
  return meta;
}

// ── byte-range responder: virtual file = [patched init + sidx] + segments ──
async function scRangeResponse(meta, rangeHeader) {
  const header = new Uint8Array(meta.headerLen);
  header.set(unb64(meta.initB64), 0);
  header.set(unb64(meta.sidxB64), unb64(meta.initB64).length);
  const total = meta.total;
  let a = 0, b = total - 1;
  const m = /bytes=(\d*)-(\d*)/.exec(rangeHeader || '');
  if (m) { if (m[1]) a = parseInt(m[1], 10); if (m[2]) b = parseInt(m[2], 10); }
  if (a >= total) return new Response('range not satisfiable', { status: 416 });
  if (b >= total) b = total - 1;
  const len = b - a + 1;
  // plan which pieces intersect [a, b]
  const plan = [];
  if (a < header.length) plan.push({ buf: header.slice(a, Math.min(b + 1, header.length)) });
  let cum = header.length;
  for (const sg of meta.segs) {
    const start = cum, end = cum + sg.size - 1;
    cum = end + 1;
    if (end < a || start > b) continue;
    plan.push({ url: sg.url, from: Math.max(a - start, 0), to: Math.min(b - start, sg.size - 1) });
  }
  let pos = a;
  const stream = new ReadableStream({
    async pull(ctrl) {
      const p = plan.shift();
      if (!p) { ctrl.close(); return; }
      try {
        if (p.buf) { ctrl.enqueue(p.buf); return; }
        const r = await fetch(p.url, { headers: { ...UA, Range: `bytes=${p.from}-${p.to}` }, signal: AbortSignal.timeout(9000) });
        if (!r.ok) throw new Error(`seg ${r.status}`);
        ctrl.enqueue(new Uint8Array(await r.arrayBuffer()));
      } catch (e) { pos = -1; ctrl.error(e); }
    },
  });
  const h = new Headers({
    'Content-Type': 'audio/mp4',
    'Accept-Ranges': 'bytes',
    'Content-Length': String(len),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
  });
  // Cloudflare strips Content-Length, но Content-Range не трогает: Chromium строит
  // seekable только по 206+Content-Range — иначе «streaming mode», seek мёртв.
  const isRange = !!m;
  if (isRange) h.set('Content-Range', `bytes ${a}-${b}/${total}`);
  return new Response(stream, { status: isRange ? 206 : 200, headers: h });
}

// entry used by streamRoute
export async function scStream(env, tid, request, quality, alt = 0) {
  let meta = null;
  try { meta = await scStreamMeta(env, tid, quality, alt === 1); } catch { meta = null; } // encrypted-only / probe fail -> 404
  if (!meta && alt === 1) { try { meta = await scStreamMeta(env, tid, 'mid', false); } catch { meta = null; } }
  if (!meta) return new Response('no origin', { status: 404 });
  if (meta.prog && meta.url) {
    // прогрессивный mp3: редирект на CDN — без прокси байтов, с нативными Range.
    // протухшая подпись -> audio error -> клиент тихо ретраит с alt=1 -> переresolve.
    return Response.redirect(meta.url, 302);
  }
  return scRangeResponse(meta, request.headers.get('range'));
}
// pre-resolve so the first byte is hot by the time the user presses play
export async function scWarm(env, tid, quality = 'high') {
  try { await scStreamMeta(env, tid, quality); } catch {}
}

export { scMap };
