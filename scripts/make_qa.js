// Генератор QA-страницы: index.html + мок Telegram.WebApp + мок /api (только для локального smoke, в прод не идёт)
const fs = require('fs');
const html = fs.readFileSync('public/index.html', 'utf8');

const mock = `<script>
// ── QA MOCK (qa_redesign.html only) ──
(function(){
  try {
    var desc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    Object.defineProperty(document.body, 'innerHTML', {
      set: function (v) { window.__errs.push('BIH<' + String(v).replace(/<[^>]*>/g, ' ').replace(/\\s+/g, ' ').trim().slice(0, 120) + '> @' + String((new Error().stack || '')).split('\\n')[2]); qaShow(); desc.set.call(this, v); },
      get: function () { return desc.get.call(this); },
      configurable: true
    });
  } catch (e) { try { window.__errs.push('hookfail:' + e.message); } catch (e2) {} }
})();
(function(){ try { var t = document.createElement('div'); t.id = 'qamockboot'; t.textContent = 'QA-MOCK-BOOT OK'; t.style.cssText = 'position:fixed;top:0;left:0;z-index:99999;color:#0f0;font:12px monospace;background:#000;padding:3px 6px'; (document.documentElement || document.body).appendChild(t); } catch(e) {} })();
setInterval(function () {
  try {
    var t = document.getElementById('qamockboot'); if (!t) return;
    var wa = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
    t.textContent = 'QA tg:' + (wa ? (wa.initData ? 'init' : 'noinit') : 'none')
      + ' fetch:' + (String(window.fetch).indexOf('function') === 0 ? 'fn' : 'raw')
      + ' screen:' + (document.getElementById('screenHome') && !document.getElementById('screenHome').hidden ? 'home' : (document.body && document.body.children.length || 0));
    t.title = (window.__errs || []).join('\\n');
  } catch (e) {}
}, 400);
window.__MV = "31";
window.__errs = [];
function qaShow() {
  if (new URLSearchParams(location.search).has('clean')) return;
  var d = document.getElementById('qaerr');
  if (!d) { d = document.createElement('div'); d.id = 'qaerr'; d.style.cssText = 'position:fixed;top:2px;left:2px;z-index:99999;color:#ff9;font:11px monospace;max-width:92vw;white-space:pre-wrap;background:rgba(0,0,0,.6);padding:4px'; (document.documentElement || document.body).appendChild(d); }
  d.textContent = ('QA ' + window.__errs.join(' | ')).slice(0, 900);
}
setInterval(qaShow, 250);
window.addEventListener('error', function (e) { window.__errs.push('E:' + String(e.message) + ' @' + (e.filename || '') + ':' + (e.lineno || 0)); qaShow(); });
window.addEventListener('unhandledrejection', function (e) { window.__errs.push('R:' + ((e.reason && e.reason.message) || e.reason)); qaShow(); });
// полный дамп ошибок в DOM + localStorage для чтения из консоли CDP/баш
setInterval(function () { try { document.documentElement.dataset.qaerrs = (window.__errs || []).join('\u2766'); window.__errs.forEach(function (m, i) { document.documentElement.setAttribute('qa-e' + Math.min(i, 12), String(m).slice(0, 300)); }); } catch (e) {} }, 500);
window.Telegram = { WebApp: {
  initData: 'qa-mock', initDataUnsafe: { user: { id: 8304189375, first_name: 'Artem', username: 'artem_test' } },
  ready(){}, expand(){}, disableVerticalSwipes(){}, requestFullscreen(){}, setHeaderColor(){}, setBackgroundColor(){},
  openLink(){}, openTelegramLink(){}, openInvoice(u, cb){ if (cb) cb('paid'); },
  HapticFeedback: { impactOccurred(){}, notificationOccurred(){} },
  BackButton: { show(){}, hide(){}, onClick(){}, offClick(){} },
  version: '9.4', platform: 'desktop', colorScheme: 'dark', isExpanded: true, viewportStableHeight: 760
}};
var cvk = function(a, b, seed) {
  var s = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="' + a + '"/><stop offset="1" stop-color="' + b + '"/></linearGradient></defs><rect width="320" height="320" fill="url(#g)"/><circle cx="160" cy="148" r="66" fill="rgba(255,255,255,.16)"/><circle cx="160" cy="148" r="24" fill="rgba(255,255,255,.42)"/></svg>';
  return 'data:image/svg+xml;base64,' + btoa(s);
};
var PAIRS = [['#1c1c22','#3a3a42'],['#23232a','#4b4b55'],['#101014','#2c2c34'],['#2a2a31','#55555e'],['#15151a','#33333c'],['#26262d','#4e4e58'],['#121216','#30303a'],['#202027','#44444e']];
var MT = []; for (var i = 0; i < 8; i++) { MT.push({ id: 'q' + (100 + i), title: ['Тихийгород','Пульс','Чёрная вода','Между строк','Север','Полночный эфир','Гравитация','Осколки'][i], artist: ['Ночной ветер','Мираж','Глубина','Артист ' + (i+1),'Полярная','Эфир','Ньютон','Стекло'][i], dur: 180 + i * 17, genre: 'pop', cover: cvk(PAIRS[i][0], PAIRS[i][1], i), full: true }); }
var SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
var realFetch = window.fetch.bind(window);
window.fetch = function (url, opts) {
  var u = String(url || '');
  if (u.indexOf('/api/') === 0) {
    var route = u.slice(4).split('?')[0];
    var qs = (u.split('?')[1] || '');
    var ok = function (d) { return Promise.resolve(new Response(JSON.stringify(d), { status: 200, headers: { 'Content-Type': 'application/json' } })); };
    var lrc = { status: 'synced', lines: [[0,'Тихий город засыпает'],[12,'Фонари качает медленно'],[24,'Мы с тобой не спим — мы просто ждём'],[36,'Как этот свет в ночи'],[48,'Тихий город слышит нас'],[60,'Каждый шаг оставит след'],[72,'Между строк живёт ответ'],[84,'И он светит сквозь туман']] };
    var GRAD1 = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="212"><defs><radialGradient id="g" cx="20%" cy="15%" r="90%"><stop offset="0%" stop-color="#5a5a66"/><stop offset="55%" stop-color="#22222a"/><stop offset="100%" stop-color="#0c0c10"/></radialGradient></defs><rect width="300" height="212" fill="url(#g)"/></svg>');
    var GRAD2 = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="212"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#e8e8ee"/><stop offset="45%" stop-color="#77778a"/><stop offset="100%" stop-color="#101014"/></linearGradient></defs><rect width="300" height="212" fill="url(#g)"/></svg>');
    var M = {
      '/me': { user: { id: 8304189375, nickname: 'artem_test', name: 'Artem', first_name: 'Artem' }, has_avatar: false, has_tg_photo: false, pro: false, owner: false, mod: true, free_limit: 15, used_searches: 3, offline_limit: 15, stats: { played: 128, hours: 46, favs: 12 } },
      '/settings': { settings: {} },
      '/pl': { lists: [{ id: 'favs', name: 'Избранное', sys: true }, { id: 'p1', name: 'Ночная смена', sys: false }, { id: 'p2', name: 'Дорога домой', sys: false }], covers: { p1: [MT[0].cover, MT[1].cover], p2: [MT[2].cover] } },
      '/pl/get': { items: MT.slice(0, 4) },
      '/favorites': { items: MT.slice(0, 3) },
      '/history': { items: MT.slice(2, 7) },
      '/charts': { items: MT.map(function (t, i) { return Object.assign({}, t, { chartMeta: i === 0 ? { delta: 'down', move: 2 } : i === 1 ? { delta: 'new' } : i === 3 ? { delta: 'up', move: 4 } : { delta: 'same' } }); }), src: 'Apple Music · Россия · декабрь', meta: { slotText: '06:00 UTC' } },
      '/trending': { items: MT.slice(0, 4) },
      '/trackday': { track: MT[5] },
      '/progress-get': { sec: 0 },
      '/progress': { ok: true }, '/timing': { ok: true }, '/register': { ok: true }, '/log': { ok: true }, '/settings-x': { ok: true },
      '/lyrics': lrc,
      '/track': { track: MT[0], stream: SILENT_WAV },
      '/mood': { items: MT.slice(2, 6), mood: 'тёмное + драйвовое' },
      '/search': { items: MT.slice(0, 5), took: 12 },
      '/admin/overview': { users: 128, newToday: 9, pro: 12, plays: 5400, hours: 902, searchesToday: 320, errors: 0, plays7: [0,1,2,3,4,5,6].map(function (i) { return { d: '2026-12-' + (27 + i), n: [12, 30, 22, 44, 38, 61, 47][i] }; }), top: MT.slice(0, 4).map(function (t, i) { return { title: t.title, artist: t.artist, plays: 400 - i * 60 }; }) },
      '/admin/mods': { mods: [ { uid: 8304189375, name: 'Artem' } ] },
      '/admin/users': { users: [ { id: 8304189375, nickname: 'artem_test', name: 'Artem', pro: false, plays: 412, searches: 7, favs: 12, created: 1797432000 }, { id: 5998789596, nickname: 'matvey', name: 'Матвей', pro: true, plays: 900, searches: 15, favs: 34, pro_until: 1831300800, created: 1797367800 } ] },
      '/admin/charts': { items: MT.slice(0, 8).map(function (t, i) { return { id: t.id, title: t.title, artist: t.artist, cover: t.cover, dur: t.dur || 180, hidden: i === 7 }; }), published: false },
      '/admin/uiwalls': { walls: [ { id: 'w1', name: 'Ночь', src: GRAD1, def: true }, { id: 'w2', name: 'Волна', src: GRAD2, def: false } ] },
      '/admin/modlog': { log: [ { t: Date.now() - 3600000, uid: '8304189375', text: 'Чарт «ru» опубликован (8 треков)' }, { t: Date.now() - 7200000, uid: '8304189375', text: 'Стандартные обои обновлены (2)' } ] },
      '/guest-start': { ok: true, sess: 'g.gtest1234.' + 'x'.repeat(43), uid: 'gtest1234', guest: true },
      '/ui': { walls: [ { id: 'w1', name: 'Ночь', src: GRAD1, def: true }, { id: 'w2', name: 'Волна', src: GRAD2, def: false } ], blocks: [] },
      '/admin/uiblocks': { items: [ { id: 'hero', name: 'Мой поток', sub: 'Музыка, которая рядом', hidden: false, order: 0 }, { id: 'mood', name: 'Пульс настроения', sub: 'Как ты себя чувствуешь?', hidden: false, order: 1 }, { id: 'tiles', name: '', sub: '', hidden: false, order: 2 }, { id: 'day', name: 'Трек дня', sub: '', hidden: true, order: 3 }, { id: 'recent', name: 'Недавнее', sub: '', hidden: false, order: 4 }, { id: 'continue', name: '', sub: '', hidden: false, order: 5 } ], published: true }
    };
    if (route === '/admin/charts' && (opts || {}).method === 'POST') return ok({ ok: true, count: 8 });
    if (route === '/admin/uiwalls' && (opts || {}).method === 'POST') return ok({ ok: true, count: 2 });
    if (route === '/admin/uiblocks' && (opts || {}).method === 'POST') return ok({ ok: true, count: 6 });
    if (route === '/admin/charts' && (opts || {}).method === 'DELETE') return ok({ ok: true });
    if (route === '/pl' && qs.indexOf('items=') === 0) return ok({ items: MT.slice(0, 4) });
    if (route === '/pl' && (opts || {}).body) {
      var b = JSON.parse((opts || {}).body || '{}');
      if (b.op === 'items') return ok({ items: MT.slice(0, 4) });
      return ok({ lists: [{ id: 'favs', name: 'Избранное', sys: true }, { id: 'p1', name: 'Ночная смена', sys: false }], covers: {} });
    }
    if (route === '/log') { var mm = ''; try { mm = JSON.parse(((opts || {}).body || '{}')).msg || ''; } catch (e) {} ; window.__errs.push('L:' + mm); qaShow(); return ok({ ok: true }); }
    if (route.indexOf('/pl/') === 0) return ok({ items: MT.slice(0, 4) });
    if (route === '/favorites' && (opts || {}).method === 'POST') return ok({ fav: true });
    if (M[route] !== undefined) return ok(M[route]);
    return ok({ items: [], ok: true });
  }
  return realFetch(url, opts);
};
  if (new URLSearchParams(location.search).get('autopl')) {
    function qaTryOpen(n) {
      var wrap = document.getElementById('recentList');
      if (wrap && wrap.children.length) { wrap.children[0].click(); return; }
      if (n < 40) setTimeout(function () { qaTryOpen(n + 1); }, 250);
    }
    setTimeout(function () { qaTryOpen(0); }, 1200);
  }
  if (new URLSearchParams(location.search).get('autoprof')) {
    setTimeout(function () {
      var btns = document.querySelectorAll('nav button, .island button');
      for (var i = 0; i < btns.length; i++) {
        if ((btns[i].textContent || '').indexOf('Профиль') > -1 || (btns[i].getAttribute && btns[i].getAttribute('aria-label') === 'Профиль')) { btns[i].click(); break; }
      }
      var pb = document.getElementById('profBtn') || document.querySelector('[data-go="profile"]');
      if (pb && !pb.hidden) pb.click();
    }, 2600);
  }
  if (new URLSearchParams(location.search).get('autosearch')) {
    setTimeout(function () {
      var inp = document.querySelector('input[type=search]');
      if (!inp) return;
      inp.value = 'кукла колдуна';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
      var f = document.querySelector('#searchForm, .searchpill form, form');
      if (f && f.requestSubmit) f.requestSubmit(); else if (f) f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    }, 2500);
  }
  if (new URLSearchParams(location.search).has('clean')) {
    setInterval(function () {
      var b = document.getElementById('qamockboot'); if (b) b.remove();
      var e = document.getElementById('qaerr'); if (e) e.textContent = '';
    }, 300);
  }
</script>`;

const qaBust = 'qa' + Date.now();
const out = html
  .replace('navigator.serviceWorker.register(\'/sw.js\').catch(() => {})', 'void 0')
  .replace('/app.js?v=53', '/app.js?v=53&' + qaBust)
  .replace('/styles.css?v=41', '/styles.css?v=41&' + qaBust)
  .replace('/fx/engine.js', '/fx/engine.js?' + qaBust)
  .replace('<script src="https://telegram.org/js/telegram-web-app.js"></script>', '<div id="qaerr" style="position:fixed;bottom:4px;left:6px;z-index:99999;color:#ff9;font:11px monospace;max-width:80vw;white-space:pre-wrap"></div><script src="https://telegram.org/js/telegram-web-app.js"></script>' + mock);
if (!out.includes('qaerr') || out === html) { console.error('INJECT FAILED'); process.exit(1); }
const outWeb = out.replace('window.Telegram = { WebApp: {', 'window.__qaTgMock = { WebApp: {').replace(
    'var t = document.getElementById(\'qamockboot\'); if (!t) return;',
    'window.Telegram = {}; var t = document.getElementById(\'qamockboot\'); if (!t) return;'
  );
fs.writeFileSync('public/qa_web.html', outWeb);
fs.writeFileSync('public/qa_redesign.html', out); // локальный тест; перед деплоем public/qa_*.html удаляются (в git не хранятся)
console.log('qa_redesign.html written, bytes:', out.length);
