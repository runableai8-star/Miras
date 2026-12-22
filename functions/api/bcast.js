// /api/bcast?k=WEBHOOK_SECRET[&dry=1][&text=...] — рассылка всем пользователям Miras.
// Использует боевой BOT_TOKEN из секретов Pages и D1 users. Защита: ключ k.
export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  if (!env.WEBHOOK_SECRET || url.searchParams.get('k') !== env.WEBHOOK_SECRET) {
    return Response.json({ ok: false, error: 'forbidden' }, { status: 403 });
  }
  const dry = url.searchParams.get('dry') === '1';
  const text = (url.searchParams.get('text') || 'Да ✅').slice(0, 3500);
  let ids = [];
  try {
    const rows = await env.DB.prepare('SELECT id FROM users').all();
    ids = (rows.results || [])
      .map((r) => parseInt(String(r.id), 10))
      .filter((n) => Number.isFinite(n) && n > 0);
  } catch (e) {
    return Response.json({ ok: false, error: 'db: ' + String(e).slice(0, 120) }, { status: 500 });
  }
  if (dry) return Response.json({ ok: true, dry: true, total: ids.length });
  let sent = 0, failed = 0, blocked = 0;
  const errors = [];
  for (const cid of ids) {
    try {
      const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: cid, text, disable_web_page_preview: true })
      });
      const d = await r.json();
      if (d.ok) sent++;
      else if (r.status === 400 || r.status === 403) blocked++;
      else { failed++; if (errors.length < 5) errors.push(`${cid}: ${d.description || r.status}`); }
      await new Promise((res) => setTimeout(res, 45)); // ~22 msg/s
    } catch (e) {
      failed++;
      if (errors.length < 5) errors.push(`${cid}: net`);
    }
  }
  return Response.json({ ok: true, total: ids.length, sent, failed, blocked, errors });
}
