// Telegram webhook — /tg/webhook, secret-token checked on every request (D1 storage)
import { search } from '../lib/provider.js';
import * as db from '../lib/db.js';
import { FREE_SEARCH_LIMIT, PRO_PLANS, OWNER } from '../config.js';
import { streamToken } from '../lib/auth.js';

const API = (env) => `https://api.telegram.org/bot${env.BOT_TOKEN}`;
const tg = async (env, method, body) => {
  try {
    return await fetch(`${API(env)}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }).then(x => x.json());
  } catch { return null; }
};
const deepLink = (env, id) => `https://t.me/${env.BOT_USERNAME || 'MirassApp_bot'}?startapp=track_${encodeURIComponent(id)}`;
// сборка поднимается при каждом деплое: новый URL документа -> Telegram WebView не отдаёт кеш
const APP_BUILD = 'v81-20261220';
const mini = (env) => {
  const b = env.MINI_APP_URL || 'https://mirai-ach.pages.dev';
  return b + (b.includes('?') ? '&' : '?') + 'v=' + APP_BUILD;
};

function trackKeyboard(env, items) {
  const rows = items.slice(0, 5).map(t => [{
    text: `${t.title.slice(0, 42)} — ${t.artist.slice(0, 28)}`,
    url: deepLink(env, t.id),
  }]);
  return { inline_keyboard: rows.length ? rows : [[{ text: 'Открыть Miras', web_app: { url: mini(env) } }]] };
}

async function doSearch(env, uid, q) {
  const pro = (await db.isPro(env, uid)) || String(uid) === OWNER(env);
  const used = await db.searchUsed(env, uid);
  if (!pro && used >= FREE_SEARCH_LIMIT) return { limit: true };
  await db.bumpSearch(env, uid);
  const items = await search(env, q);
  return { items: items.slice(0, 5), used: used + 1, pro };
}

export async function onRequest({ request, env }) {
  const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token');
  if (!env.WEBHOOK_SECRET || secret !== env.WEBHOOK_SECRET) return new Response('forbidden', { status: 403 });
  // Мост миграции: /tg/webhook-old обслуживает старого бота его же токеном,
  // все ответы и кнопки внутри уже ведут на @MirassApp_bot (BOT_USERNAME) — юзеры переезжают плавно.
  if (new URL(request.url).pathname.endsWith('/tg/webhook-old') && env.OLD_BOT_TOKEN) {
    env = { ...env, BOT_TOKEN: env.OLD_BOT_TOKEN };
  }
  const upd = await request.json().catch(() => null);
  if (!upd) return new Response('ok');

  try {
    if (upd.pre_checkout_query) {
      await tg(env, 'answerPreCheckoutQuery', { pre_checkout_query_id: upd.pre_checkout_query.id, ok: true });
      return new Response('ok');
    }
    if (upd.message && upd.message.successful_payment) {
      const sp = upd.message.successful_payment;
      const uid = String(sp.invoice_payload).split(':')[1] || String(upd.message.from.id);
      const plan = String(sp.invoice_payload).startsWith('pro_year') ? PRO_PLANS.year : PRO_PLANS.month;
      await db.grantPro(env, uid, plan.days);
      const receipt = [
        '✦ Pro активирован, спасибо ❄️',
        '',
        'Чек:',
        `План: ${plan.label}`,
        `Сумма: ${sp.total_amount} ⭐ (Telegram Stars)`,
        `Транзакция: ${sp.telegram_payment_charge_id || '—'}`,
        `Дата: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
      ].join('\n');
      await tg(env, 'sendMessage', { chat_id: upd.message.chat.id, text: receipt });
      return new Response('ok');
    }
    if (upd.inline_query) {
      const q = (upd.inline_query.query || '').trim().slice(0, 120);
      const uid = String(upd.inline_query.from.id);
      if (!q) return new Response('ok');
      await tg(env, 'sendChatAction', { chat_id: uid, action: 'typing' });
      const res = await doSearch(env, uid, q);
      if (res.limit || !res.items || !res.items.length) {
        await tg(env, 'answerInlineQuery', {
          inline_query_id: upd.inline_query.id, cache_time: 0,
          results: [{ type: 'article', id: 'mirai0', title: 'Открыть Miras', description: res.limit ? 'Лимит поисков на сегодня исчерпан' : 'Ничего не нашлось', input_message_content: { message_text: '🎧 Miras' } }],
        });
        return new Response('ok');
      }
      const results = res.items.map((t, i) => ({
        type: 'article', id: `mirai${i}`,
        title: t.title.slice(0, 60),
        description: `${t.artist} · ${Math.floor(t.dur / 60)}:${String(t.dur % 60).padStart(2, '0')}`,
        thumbnail_url: t.cover || undefined,
        url: deepLink(env, t.id),
        hide_url: false,
        input_message_content: { message_text: `🎧 ${t.title} — ${t.artist}\nСлушать в Miras: ${deepLink(env, t.id)}` },
      }));
      await tg(env, 'answerInlineQuery', { inline_query_id: upd.inline_query.id, results, cache_time: 60 });
      return new Response('ok');
    }
    if (upd.callback_query) {
      const cb = upd.callback_query; const cid = cb.message?.chat?.id || String(cb.from.id);
      if (cb.data === 'about') {
        await tg(env, 'sendMessage', { chat_id: cid, text: 'Что умеет Miras:\n\n• Поиск по 5 источникам, полные треки\n• Слова песни в 4 режимах — вплоть до «созвездий»\n• Аналоговый плеер-циферблат и 19 визуальных эффектов\n• Офлайн до 100 треков и свои обои\n• Чарты только из реальных источников' });
      } else if (cb.data === 'pro_info') {
        const plans = `${PRO_PLANS.month.label}: ${PRO_PLANS.month.price} ⭐\n${PRO_PLANS.year.label}: ${PRO_PLANS.year.price} ⭐`;
        await tg(env, 'sendMessage', {
          chat_id: cid,
          text: `✦ Miras Pro\n\n${plans}\n\nОплата — Telegram Stars, активация мгновенная.`,
          reply_markup: { inline_keyboard: [[{ text: 'Купить месяц ⭐', callback_data: 'pro_buy_month' }, { text: 'Купить год ⭐', callback_data: 'pro_buy_year' }]] },
        });
      } else if (String(cb.data || '').startsWith('pro_buy_')) {
        const planKey = cb.data === 'pro_buy_year' ? 'year' : 'month';
        const plan = PRO_PLANS[planKey];
        const invoice = await tg(env, 'createInvoiceLink', {
          title: plan.label, description: 'Безлимитный поиск, все эффекты и полная настройка интерфейса',
          payload: `${plan.payload}:${cb.from.id}`, currency: 'XTR', prices: [{ label: plan.label, amount: plan.price }],
        });
        if (invoice && invoice.ok && invoice.result) {
          await tg(env, 'sendMessage', { chat_id: cid, text: 'Оплата Telegram Stars — открой счёт:', reply_markup: { inline_keyboard: [[{ text: `Оплатить ${plan.price} ⭐`, url: invoice.result }]] } });
        } else {
          await tg(env, 'sendMessage', { chat_id: cid, text: 'Счёт не создался, попробуй в приложении' });
        }
      }
      await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id }).catch?.(null);
      try { await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id }); } catch {}
      return new Response('ok');
    }
    if (upd.message && upd.message.text) { await handleMessage(env, upd.message); return new Response('ok'); }
  } catch {}
  return new Response('ok');
}

async function handleMessage(env, msg) {
  const cid = msg.chat.id;
  const uid = String(msg.from.id);
  const text = String(msg.text || '').trim();
  const cmd = text.split(/\s+/)[0].split('@')[0].toLowerCase();
  const args = text.slice(cmd.length).trim();
  const isOwner = String(uid) === OWNER(env);

  if (cmd === '/start') {
    const first = !(await db.getUser(env, uid));
    const kb = { inline_keyboard: [
      [{ text: '🎧 Открыть Miras', web_app: { url: mini(env) } }],
      [{ text: 'Что умеет Miras', callback_data: 'about' }, { text: 'Miras Pro ✦', callback_data: 'pro_info' }],
    ] };
    const hello = (msg.from.first_name || msg.from.username || 'друг').replace(/[<>&]/g, '');
    if (first) {
      // винил-постер — единое приветствие (тихо пропускается при ошибке)
      try {
        await tg(env, 'sendPhoto', {
          chat_id: cid,
          photo: `https://mirai-ach.pages.dev/brand/post_welcome.jpg`,
          caption: `❄️ <b>Miras</b> — музыка, которая звучит как ты\n\nПривет, ${hello}! Здесь одна строчка из припева находит трек, тексты поют вместе с битом, а плеер крутится, как винил на обложке.\n\nЖми «Открыть Miras» — и пусть заиграет то самое.`,
          parse_mode: 'HTML',
          reply_markup: kb,
        });
      } catch {}
    }
    await tg(env, 'sendMessage', {
      chat_id: cid,
      text: first
        ? 'А если просто напишешь название песни — найду её и вставлю прямо в чат ❄️'
        : 'С возвращением ❄️\n\nНапиши название трека — или открой приложение, там всё играет',
      reply_markup: first ? undefined : kb,
    });
    if (first) {
      try { await db.saveUser(env, uid, { tg_name: msg.from.first_name || msg.from.username || '' }); } catch {}
    }
    return;
  }
  if (cmd === '/stats') {
    if (String(uid) !== String(env.TELEGRAM_OWNER_ID || '').trim()) return; // только для владельца
    const rows = await env.DB.prepare("SELECT k, v FROM kvstore WHERE k LIKE 'timing:%' ORDER BY k DESC LIMIT 500").all().catch(() => ({ results: [] }));
    const vals = [];
    let fails = 0, total24 = 0;
    const cut = Date.now() - 86400000;
    for (const r of rows.results || []) {
      try {
        const j = JSON.parse(r.v);
        if (!j || (j.ts && j.ts < cut)) continue;
        total24++;
        if (j.fail) { fails++; continue; }
        const t = Number(j.total);
        if (t > 0 && t < 30000) vals.push(t);
      } catch {}
    }
    vals.sort((a, b) => a - b);
    const pct = (p) => vals.length ? Math.round(vals[Math.min(vals.length - 1, Math.floor(vals.length * p))]) : 0;
    let canary = '';
    try {
      const seeded = await db.kvGet(env, 'trending:main');
      const ids = (seeded && seeded.items ? seeded.items.slice(0, 8).map(x => x.id).filter(Boolean) : []);
      const times = [];
      for (const id of ids) {
        const t0 = Date.now();
        try {
          const r = await fetch(`${new URL(env.MINI_APP_URL || 'https://mirai-ach.pages.dev').origin}/api/track?id=${encodeURIComponent(id)}`, { headers: { 'X-Init-Data': await ownerInit(env) }, signal: AbortSignal.timeout(6000) });
          const j = await r.json().catch(() => null);
          if (j && j.track && !j.track.unavailable) times.push(Date.now() - t0); else times.push(-1);
        } catch { times.push(-1); }
      }
      const ok = times.filter(x => x >= 0);
      const s = ok.sort((a, b) => a - b);
      canary = `\nКанарея (8 треков): ok ${ok.length}/${ids.length}, p50 ${s.length ? s[Math.floor(s.length / 2)] : 0}мс, p95 ${s.length ? s[Math.floor(s.length * 0.95)] : 0}мс`;
    } catch { canary = '\nКанарея: недоступна'; }
    const alert = (vals.length >= 20 && pct(0.95) > 2000) || (total24 > 0 && fails / total24 > 0.05);
    await tg(env, 'sendMessage', { chat_id: uid, text: `📊 Метрики старта (24ч): выборка ${vals.length}, p50 ${pct(0.5)}мс, p95 ${pct(0.95)}мс, отказы ${fails}/${total24}${canary}${alert ? '\n⚠️ p95 > 2с или отказы > 5% — нужно смотреть' : ''}` });
    return;
  }
  if (cmd === '/help') {
    await tg(env, 'sendMessage', {
      chat_id: cid,
      text: 'Что умеет Miras:\n\n• /search и просто текст, найду трек\n• /trending, что сейчас слушают\n• /profile, твой профиль\n• /pro, про подписку\n• Напиши @MirassApp_bot и запрос в любом чате, вставлю трек туда\n\nПока ищу, пишу только «Идёт поиск трека…», аудио в чат не отправляю, всё играет внутри приложения',
      reply_markup: { inline_keyboard: [[{ text: 'Открыть Miras', web_app: { url: mini(env) } }]] },
    });
    return;
  }
  if (cmd === '/trending') {
    await tg(env, 'sendChatAction', { chat_id: cid, action: 'typing' });
    const data = await db.kvGet(env, 'trending:main');
    const items = (data && data.items || []).slice(0, 8);
    if (!items.length) { await tg(env, 'sendMessage', { chat_id: cid, text: 'Пока не собрано, скоро появится' }); return; }
    await tg(env, 'sendMessage', {
      chat_id: cid,
      text: '🔥 Сейчас слушают:',
      reply_markup: { inline_keyboard: items.map(t => [{ text: `${t.title.slice(0, 40)} — ${t.artist.slice(0, 26)}`, url: deepLink(env, t.id) }]) },
    });
    return;
  }
  if (cmd === '/profile') {
    const u = await db.getUser(env, uid);
    const pro = (await db.isPro(env, uid)) || isOwner;
    const used = await db.searchUsed(env, uid);
    await tg(env, 'sendMessage', {
      chat_id: cid,
      text: `Профиль Miras\n\nНик: ${u && u.nickname ? u.nickname : 'не задан'}\nСтатус: ${pro ? 'Pro 🖤' : 'Free'}\nПоисков сегодня: ${used}${pro ? '' : ` из ${FREE_SEARCH_LIMIT}`}`,
      reply_markup: { inline_keyboard: [[{ text: 'Открыть профиль', web_app: { url: mini(env) } }]] },
    });
    return;
  }
  if (cmd === '/pro') {
    const pro = (await db.isPro(env, uid)) || isOwner;
    if (pro) { await tg(env, 'sendMessage', { chat_id: cid, text: 'Pro уже активен ❄️ все возможности открыты' }); return; }
    await tg(env, 'sendMessage', {
      chat_id: cid,
      text: `✦ Miras Pro\n\nБезлимитный поиск, все эффекты с настройками, полная кастомизация\n\nМесяц, ${PRO_PLANS.month.price} ⭐\nГод, ${PRO_PLANS.year.price} ⭐\n\nОплата — Telegram Stars, чек пришлю сюда`,
      reply_markup: { inline_keyboard: [[{ text: 'Купить месяц ⭐', callback_data: 'pro_buy_month' }, { text: 'Купить год ⭐', callback_data: 'pro_buy_year' }]] },
    });
    return;
  }
  if (cmd === '/claim_owner' && !env.TELEGRAM_OWNER_ID) {
    const claimed = await db.kvGet(env, 'owner:claim');
    if (!claimed) { await db.kvSet(env, 'owner:claim', uid); await tg(env, 'sendMessage', { chat_id: cid, text: 'Права владельца закреплены за тобой 🖤' }); }
    else await tg(env, 'sendMessage', { chat_id: cid, text: 'Владелец уже назначен' });
    return;
  }
  if (cmd === '/trending_set' && isOwner) {
    if (!args) { await tg(env, 'sendMessage', { chat_id: cid, text: 'Пришли списком, каждая строка: Исполнитель - Название' }); return; }
    await tg(env, 'sendChatAction', { chat_id: cid, action: 'typing' });
    const lines = args.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 40);
    const items = [];
    for (const line of lines) { try { const r = await search(env, line, 1); if (r.length) items.push(r[0]); } catch {} }
    if (!items.length) { await tg(env, 'sendMessage', { chat_id: cid, text: 'Ни одной строки не удалось найти, проверь формат' }); return; }
    await db.kvSet(env, 'trending:main', { items, source: 'owner' });
    await tg(env, 'sendMessage', { chat_id: cid, text: `Готово, обновил тренды: ${items.length} треков` });
    // broadcast to users who opted in (Уведомления в профиле)
    const uids = await db.notifyUsers(env);
    const first = items[0];
    for (const u of uids.slice(0, 80)) {
      if (u === uid) continue;
      await tg(env, 'sendMessage', {
        chat_id: Number(u) || u,
        text: `🔥 Обновил подборку: добавил ${items.length} треков\nПервый: ${first ? `${first.title.slice(0, 40)} — ${first.artist.slice(0, 28)}` : ''}`,
        reply_markup: { inline_keyboard: first ? [[{ text: 'Слушать', url: deepLink(env, first.id) }]] : [] },
      }).catch(() => {});
    }
    return;
  }

  // видео-ссылка из чата → сохранить и отдать кнопку «Искать в Miras» (мини-апп подхватит ?startapp=lt_…)
  const um = text.match(/https?:\/\/[^\s]+/i);
  if (um && !cmd.startsWith('/')) {
    const url0 = um[0].slice(0, 500);
    const tok = 'lt' + Math.random().toString(36).slice(2, 10);
    await db.kvSet(env, `linktok:${tok}`, { url: url0, uid, at: Date.now() });
    await tg(env, 'sendMessage', {
      chat_id: cid,
      text: '🎬 Вижу видео-ссылку, открой Miras — вытащу из неё трек',
      reply_markup: { inline_keyboard: [[{ text: 'Искать в Miras', url: `https://t.me/${env.BOT_USERNAME || 'MirassApp_bot'}?startapp=${tok}` }]] },
    });
    return;
  }
  const q = cmd === '/search' ? args : (cmd.startsWith('/') ? '' : text);
  if (!q) {
    if (cmd.startsWith('/')) await tg(env, 'sendMessage', { chat_id: cid, text: 'Напиши после команды что искать, например /search blinding lights' });
    return;
  }
  const rl = await db.rateLimit(env, uid, 'tgsearch', 20);
  if (!rl.ok) { await tg(env, 'sendMessage', { chat_id: cid, text: 'Слишком часто, подожди немного' }); return; }
  const res = await doSearch(env, uid, q);
  if (res.limit) {
    await tg(env, 'sendMessage', {
      chat_id: cid,
      text: `Бесплатные ${FREE_SEARCH_LIMIT} поисков на сегодня закончились, Pro снимает лимит полностью`,
      reply_markup: { inline_keyboard: [[{ text: 'Открыть Miras', web_app: { url: mini(env) } }]] },
    });
    return;
  }
  if (!res.items || !res.items.length) {
    await tg(env, 'sendMessage', { chat_id: cid, text: 'Ничего не нашлось, попробуй другими словами или кусочек припева' });
    return;
  }
  // 🔊 название в чат → музыка приходит как ЗВУК (аудио-сообщение, не файл)
  const first = res.items[0];
  if (first) {
    try {
      const origin = String(env.MINI_APP_URL || 'https://mirai-ach.pages.dev').replace(/\/$/, '');
      const tok = await streamToken(env.STREAM_SECRET, String(uid), first.id, 3600);
      const fileUrl = `${origin}/api/stream?id=${encodeURIComponent(first.id)}&uid=${encodeURIComponent(String(uid))}&s=${tok}`;
      const au = await tg(env, 'sendAudio', {
        chat_id: cid, audio: fileUrl,
        title: String(first.title || 'Трек').slice(0, 60),
        performer: String(first.artist || 'Miras').slice(0, 60),
        duration: Math.max(1, Math.round(first.dur || 0)),
      });
      if (au && au.ok) {
        await tg(env, 'sendMessage', {
          chat_id: cid,
          text: '🎧 Трек пришёл звуком выше. Остальное — тапни, откроется в Miras:',
          reply_markup: trackKeyboard(env, res.items.slice(1).length ? res.items.slice(1) : res.items),
        });
        return;
      }
    } catch (e) { /* не удалось аудио — падаем в обычные кнопки */ }
  }
  await tg(env, 'sendMessage', {
    chat_id: cid,
    text: 'Нашёл, тапни по треку, он откроется в Miras:',
    reply_markup: trackKeyboard(env, res.items),
  });
}

// корректные initData владельца (по спецификации Telegram: secret = HMAC_SHA256(botToken,"WebAppData"))
async function ownerInit(env) {
  const uid = String(env.TELEGRAM_OWNER_ID || '').trim();
  const params = new URLSearchParams();
  params.set('auth_date', String(Math.floor(Date.now() / 1000)));
  params.set('query_id', 'AAHcanary000000');
  params.set('user', JSON.stringify({ id: Number(uid), first_name: 'Owner', username: 'owner', photo_url: '', auth_date: Math.floor(Date.now() / 1000) }));
  const pairs = [...params.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  const enc = new TextEncoder();
  const skRaw = await crypto.subtle.importKey('raw', enc.encode(env.BOT_TOKEN), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const secret = new Uint8Array(await crypto.subtle.sign('HMAC', skRaw, enc.encode('WebAppData')));
  const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(pairs)));
  params.set('hash', [...sig].map(b => b.toString(16).padStart(2, '0')).join(''));
  return params.toString();
}
