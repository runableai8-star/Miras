// Telegram initData validation (HMAC-SHA256, Bot API spec) + signed stream tokens
const enc = new TextEncoder();

function hex(buf) { return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join(''); }

export async function hmac(key, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}

// returns Telegram user object or null. Never trust client-sent ids — only this one.
export async function validateInitData(initData, botToken) {
  if (!initData || !botToken) return null;
  const sp = new URLSearchParams(initData);
  const hash = sp.get('hash');
  if (!hash) return null;
  // 2026 Bot API: hash covers every field except `hash` itself — `signature` stays in the data-check string
  sp.delete('hash');
  const pairs = [...sp.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  // Миграция MiraiMus_bot → MirasApp_bot: initData может быть подписан любым из двух наших токенов
  const tokens = Array.isArray(botToken) ? botToken : String(botToken).split(',');
  const secrets = await Promise.all(tokens.filter(Boolean).map(t => hmac('WebAppData', t)));
  let ok = false;
  for (const secret of secrets) {
    const sig = hex(await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
      .then(k => crypto.subtle.sign('HMAC', k, enc.encode(pairs))));
    if (sig === hash) { ok = true; break; }
  }
  if (!ok) return null;
  const authDate = parseInt(sp.get('auth_date') || '0', 10);
  if (!authDate || Math.floor(Date.now() / 1000) - authDate > 86400) return null;
  try {
    const user = JSON.parse(sp.get('user') || 'null');
    if (!user || !user.id) return null;
    return user;
  } catch { return null; }
}

// short-lived signed token for the audio proxy (audio element cannot send custom headers)
export async function streamToken(secret, uid, trackId, ttlSec = 21600) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const sig = hex(await hmac(secret, `${uid}.${trackId}.${exp}`)).slice(0, 32);
  return `${exp}.${sig}`;
}

export async function verifyStreamToken(secret, uid, trackId, token) {
  if (!token) return false;
  const [exp, sig] = String(token).split('.');
  const e = parseInt(exp, 10);
  if (!e || Date.now() / 1000 > e) return false;
  const good = hex(await hmac(secret, `${uid}.${trackId}.${e}`)).slice(0, 32);
  return good === sig;
}
