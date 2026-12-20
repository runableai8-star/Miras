// Гарантированная отправка музыки как АУДИО (плеер с кнопкой ▶), не как файл.
// 1) качаем байты трека через стрим и грузим multipart (Telegram обязан показать аудио);
// 2) если не вышло — URL-способ (только для файлов ≤ ~20 МБ);
// 3) иначе честный отказ.
const AUDIO_MAX = 45 * 1024 * 1024;

const safeName = (t0) => `${String((t0 && t0.artist) || 'Miras').slice(0, 40)} - ${String((t0 && t0.title) || 'Трек').slice(0, 60)}`
  .replace(/[\\/:*?"<>|\n\r]/g, '').trim() + '.mp3';

export async function sendAudioSmart(env, chatId, streamUrl, t0, caption) {
  const title = String((t0 && t0.title) || 'Трек').slice(0, 60);
  const performer = String((t0 && t0.artist) || 'Miras').slice(0, 60);
  const durS = Math.max(1, Math.round(+((t0 && t0.dur) || 0)));
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 90000);
    const res = await fetch(streamUrl, { signal: ac.signal, redirect: 'follow' });
    clearTimeout(timer);
    const len = Number(res.headers.get('content-length') || 0);
    if (res.ok && (!len || len <= AUDIO_MAX)) {
      const buf = await res.arrayBuffer();
      if (buf.byteLength && buf.byteLength <= AUDIO_MAX) {
        const fd = new FormData();
        fd.append('chat_id', String(chatId));
        fd.append('audio', new Blob([buf], { type: 'audio/mpeg' }), safeName(t0));
        fd.append('title', title);
        fd.append('performer', performer);
        fd.append('duration', String(durS));
        if (caption) fd.append('caption', String(caption).slice(0, 1000));
        const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendAudio`, { method: 'POST', body: fd })
          .then(x => x.json()).catch(() => null);
        if (r && r.ok && r.result && r.result.audio) return { ok: true, fid: r.result.audio.file_id };
      }
    }
  } catch {}
  const payload = { chat_id: Number(chatId), audio: streamUrl, title, performer, duration: durS };
  if (caption) payload.caption = String(caption).slice(0, 1000);
  let r2 = null;
  try {
    r2 = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendAudio`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    }).then(x => x.json());
  } catch {}
  if (r2 && r2.ok && r2.result && r2.result.audio) return { ok: true, fid: r2.result.audio.file_id };
  return { ok: false, why: (r2 && r2.description) || 'Telegram не принял аудио' };
}
