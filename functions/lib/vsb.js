// Мост к @VoiceShazamBot через пользовательскую MTProto-сессию (gramjs).
// env: TG_SESSION (StringSession), TG_API_ID, TG_API_HASH.
// Схема: клиент Miras ищет трек → наш сервер шлёт текст боту → бот отвечает
// полным аудиофайлом → сервер отдаёт его клиенту (стрим/скачивание).
// gramjs грузится ЛЕНИВО и только при настроенной сессии.

const BOT = 'VoiceShazamBot';
let cachedEntity = null;
let gramMods = null;

async function gram() {
  if (gramMods) return gramMods;
  // минимальные глобалы, которых ждёт gramjs вне ноды
  try { if (!globalThis.process) globalThis.process = { env: {}, version: 'v20.0.0', browser: true, nextTick: (f) => setTimeout(f, 0), argv: [], platform: 'browser' }; else if (!globalThis.process.env) globalThis.process.env = {}; } catch {}
  try { if (!globalThis.Buffer) globalThis.Buffer = (await import('buffer')).Buffer; } catch {}
  const m = await import('./_gramjs.bundle.js');
  gramMods = { TelegramClient: m.TelegramClient, StringSession: m.StringSession };
  return gramMods;
}

async function client(env) {
  const { TelegramClient, StringSession } = await gram();
  const s = new StringSession(String(env.TG_SESSION || ''));
  const c = new TelegramClient(s, Number(env.TG_API_ID), String(env.TG_API_HASH), {
    connectionRetries: 1, useWSS: true, requestRetries: 1, timeout: 9,
    deviceModel: 'MirasBridge', systemVersion: 'web', appVersion: '1',
  });
  try { c.setLogLevel && c.setLogLevel(-1); } catch {}
  console.log('vsb: connecting…');
  await Promise.race([
    c.connect(),
    new Promise((_, rej) => setTimeout(() => rej(new Error('vsb: connect timeout 12s')), 12000)),
  ]);
  console.log('vsb: connected ok');
  return c;
}

async function entityOf(c) {
  if (cachedEntity) return cachedEntity;
  console.log('vsb: resolving entity', BOT);
  cachedEntity = await Promise.race([
    c.getEntity(BOT),
    new Promise((_, rej) => setTimeout(() => rej(new Error('vsb: getEntity timeout 12s')), 12000)),
  ]);
  console.log('vsb: entity ok');
  return cachedEntity;
}

function audioMeta(msg) {
  const d = msg && msg.media && msg.media.document;
  if (!d) return null;
  let audio = null, fileName = '';
  for (const a of (d.attributes || [])) {
    const cn = a.className || a.constructor?.name || '';
    if (cn === 'DocumentAttributeAudio') audio = a;
    if (cn === 'DocumentAttributeFilename') fileName = a.fileName || '';
  }
  if (!audio) return null;
  return {
    docId: String(d.id), accessHash: String(d.accessHash),
    size: Number(d.size || 0), mime: d.mimeType || 'audio/mpeg',
    title: audio.title || '', performer: audio.performer || '',
    dur: Math.round(audio.duration || 0), fileName,
  };
}

// Ищем трек: шлём запрос боту, ждём сообщение с аудио-документом (обычно 1–4 с).
export async function vsbTrack(env, q, log = () => {}) {
  const c = await client(env);
  try {
    const peer = await entityOf(c);
    const prev = await c.getMessages(peer, { limit: 1 });
    const prevId = prev.length ? prev[0].id : 0;
    await c.sendMessage(peer, { message: String(q).slice(0, 100) });
    console.log('vsb: query sent, polling…');
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 900));
      const msgs = await c.getMessages(peer, { limit: 3 });
      for (const m of msgs) {
        if (!m.id || (typeof m.id.lt === 'function' ? !m.id.gt(prevId) : m.id <= prevId)) continue;
        const meta = audioMeta(m);
        if (meta) {
          log('vsb: got audio', meta.title, meta.performer, meta.dur + 's', meta.size + 'B');
          return { meta };
        }
        if (m.message && /не найдено|not found|couldn'?t|не удалось|подписка/i.test(m.message)) {
          log('vsb: bot refused:', String(m.message).slice(0, 80));
          return null;
        }
      }
    }
    log('vsb: timeout waiting audio');
    return null;
  } finally {
    try { await c.disconnect(); } catch {}
  }
}

// Скачиваем байты трека (для пересылки клиенту и загрузки в чат владельца).
export async function vsbDownload(env, meta, log = () => {}) {
  const c = await client(env);
  try {
    const peer = await entityOf(c);
    const msgs = await c.getMessages(peer, { limit: 50 });
    const m = msgs.find(x => { const a = audioMeta(x); return a && a.docId === meta.docId; });
    if (!m) return null;
    const buf = await c.downloadMedia(m, {});
    log('vsb: downloaded', buf && (buf.length || buf.byteLength), 'B');
    return buf;
  } finally {
    try { await c.disconnect(); } catch {}
  }
}
