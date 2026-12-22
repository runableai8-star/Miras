// Miras app v2 — bento home, track screen, voice, mood, offline, adaptive tier
(function () {
  'use strict';
  const tg = window.Telegram?.WebApp;
  try {
    if (String(window.__MV || '') !== '33' && !sessionStorage.getItem('mvHeal')) {
      sessionStorage.setItem('mvHeal', '1');
      location.reload();
      throw new Error('mv reload');
    }
    sessionStorage.removeItem('mvHeal');
  } catch {}
  const _missing = new Set();
  const $ = (id) => {
    const el = document.getElementById(id);
    if (!el) { if (!_missing.has(id)) { _missing.add(id); logErr('missing #' + id); } return document.createElement('div'); }
    return el;
  };
  const soft = (id) => document.getElementById(id); // тихая проба: без лога missing (элемент может быть сознательно убран)
  // страховка: если в клиенте жив старый SW — выгнать его (один раз за сессию)
  try { if (!sessionStorage.getItem('swKilled') && navigator.serviceWorker?.getRegistrations) { sessionStorage.setItem('swKilled','1'); navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())); } } catch {}
  const FXMETA = {};
  const FREE_EFFECTS = ['aurora', 'softglow'];
  const OFFLINE_LIMIT_PRO = 100, OFFLINE_LIMIT_FREE = 15;
  const PHRASES = ['Найди трек по кусочку строчки…', 'Что играет в том самом тиктоке?', 'Песня, которая застряла в голове…', 'Напиши пару слов из припева', 'Тот самый трек из рилса', 'Ночной драйв без остановки', 'Что-нибудь для грустного вечера', 'Трек, который слушают все', 'Назови артиста или кусочек названия', 'Музыка под дождь за окном', 'Бит, от которого мурашки', 'Новый хит, о котором ещё не знают', 'Вставь ссылку на видео — найдём трек', 'Что послушать по дороге домой?', 'Начни печатай, остальное найдём'];
  const EQ_BANDS = [['b31', 31, 'lowshelf'], ['b62', 62, 'peaking'], ['b125', 125, 'peaking'], ['b250', 250, 'peaking'], ['b500', 500, 'peaking'], ['b1k', 1000, 'peaking'], ['b2k', 2000, 'peaking'], ['b4k', 4000, 'peaking'], ['b8k', 8000, 'peaking'], ['b16k', 16000, 'highshelf']];
  const EQ_PRESETS = { flat: { b31: 0, b62: 0, b125: 0, b250: 0, b500: 0, b1k: 0, b2k: 0, b4k: 0, b8k: 0, b16k: 0 }, bass: { b31: 7, b62: 6, b125: 4, b250: 2, b500: 0, b1k: 0, b2k: 0, b4k: 0, b8k: 0, b16k: 0 }, vocal: { b31: -2, b62: -1, b125: 0, b250: 1, b500: 2, b1k: 4, b2k: 3, b4k: 1, b8k: 0, b16k: 0 }, treble: { b31: 0, b62: 0, b125: 0, b250: 0, b500: 0, b1k: 1, b2k: 3, b4k: 4, b8k: 5, b16k: 6 }, night: { b31: -4, b62: -3, b125: -2, b250: -1, b500: 0, b1k: 1, b2k: 2, b4k: 2, b8k: 1, b16k: 0 } };
  const EQ_NAMES = { flat: 'Ровный', bass: 'Басы', vocal: 'Вокал', treble: 'Верх', night: 'Ночь' };

  const S = {
    user: null, pro: false, owner: false, mod: false, freeLimit: 15, used: 0, offLimit: 15,
    settings: {}, tab: 'home', sub: null, trackOpen: false,
    audio: (() => { const a = new Audio(); a.crossOrigin = 'anonymous'; a.preload = 'auto'; return a; })(), ctx: null, eqNodes: {}, bassNode: null, comp: null, gain: null,
    // __miraiAudio: qa hook (set below)
    monoSplit: null, analyser: null, audioOk: false,
    queue: [], qIndex: -1, cur: null, curStreamUrl: '',
    playing: false, shuffle: false, repeat: 'off', lrc: null, curLrcIdx: -1,
    tier: 'high', listenAcc: 0, progTimer: 0, sleepAt: 0,
    offline: [], favCount: 0, moodPos: [.25, .25],
    // audio state machine
    state: 'idle', reqId: 0, trackCtl: null, retried: false, endFired: false, stallTimer: 0,
  };
  function setState(st) {
    S.state = st;
    try { if ('mediaSession' in navigator) navigator.mediaSession.playbackState = st === 'playing' ? 'playing' : (st === 'paused' ? 'paused' : 'none'); } catch {}
    qaOverlay();
  }
  // hidden QA overlay (localStorage.mirai_qa=1): state, reqId, time, buffered, invariants
  let qaEl = null;
  function qaOverlay() {
    if (!qaEl && localStorage.getItem('mirai_qa') === '1') {
      qaEl = document.createElement('div');
      qaEl.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:9999;font:10px monospace;color:#0f0;background:rgba(0,0,0,.7);padding:6px 8px;border-radius:8px;pointer-events:none;white-space:pre';
      document.body.appendChild(qaEl);
    }
    if (!qaEl) return;
    let buf = '';
    try { const br = S.audio.buffered; for (let i = 0; i < (br ? br.length : 0); i++) buf += (buf ? ',' : '') + `${Math.round(br.start(i))}-${Math.round(br.end(i))}`; } catch {}
    qaEl.textContent = `st=${S.state} req=${S.reqId} t=${S.audio.currentTime.toFixed(1)}/${(S.audio.duration || 0).toFixed(0)} buf=${buf}\naudioEls=${document.querySelectorAll('audio').length} ctx=${window.__miraiCtxCount || 0} playing=${S.playing}`;
  }
  setInterval(() => { // invariants
    if (localStorage.getItem('mirai_qa') !== '1') return;
    const bad = [];
    if (document.querySelectorAll('audio').length > 1) bad.push('MULTI-AUDIO');
    if ((window.__miraiCtxCount || 0) > 1) bad.push('MULTI-CTX');
    if (S.playing && S.audio.paused) bad.push('PHANTOM-PLAYING');
    if (!S.playing && !S.audio.paused && S.state === 'playing') bad.push('GHOST-AUDIO');
    if (bad.length) { logErr('invariant: ' + bad.join(',')); if (qaEl) qaEl.textContent += '\n⚠ ' + bad.join(','); }
  }, 3000);

  // ── utils ──
  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let toastT;
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2400); }
  // инлайн-сообщение внутри окна плеера (без всплывающих плашек поверх композиции)
  function tNote(msg) {
    const el = $('tNotice');
    if (!el || S.trackOpen !== true) { toast(msg); return; }
    el.textContent = msg;
    el.hidden = false;
    el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
    clearTimeout(tNote._t);
    tNote._t = setTimeout(() => { el.hidden = true; }, 3200);
  }
  function haptic(kind) { if (S.settings.haptics === false) return; try { tg?.HapticFeedback?.impactOccurred(kind || 'light'); } catch {} }
  let guestSess = localStorage.getItem('m_gsess') || '';
  async function api(path, opts = {}) {
    const headers = {};
    if (tg && tg.initData) headers['X-Init-Data'] = tg.initData;
    else if (guestSess) headers['X-Guest-Sess'] = guestSess;
    if (opts.body) headers['Content-Type'] = 'application/json';
    const u = '/api' + path + ((opts.method || 'GET') === 'GET' ? (path.includes('?') ? '&' : '?') + 'r=' + Date.now() : '');
    let r;
    for (let attempt = 0; ; attempt++) {
      // жёсткий таймаут на попытку: раньше зависший сокет = «грузится вечно»
      const tc = new AbortController(); const onAb = () => tc.abort();
      if (opts.signal) { if (opts.signal.aborted) tc.abort(); else opts.signal.addEventListener('abort', onAb, { once: true }); }
      const tm = setTimeout(() => tc.abort(), (opts.method || 'GET') === 'GET' ? 6500 : 12000);
      try { r = await fetch(u, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined, signal: tc.signal, cache: 'no-store' }); clearTimeout(tm); opts.signal?.removeEventListener('abort', onAb); break; }
      catch (netE) {
        clearTimeout(tm); opts.signal?.removeEventListener('abort', onAb);
        if (attempt >= 2 || opts.signal?.aborted) throw netE;
        await new Promise(res => setTimeout(res, 250 * (attempt + 1)));
      }
    }
    const j = await r.json().catch(() => ({ error: { code: r.status, msg: 'Сеть недоступна' } }));
    if (!r.ok) throw Object.assign(new Error(j?.error?.msg || 'Что-то сломалось'), { code: j?.error?.code, data: j });
    return j;
  }
  function logErr(msg) { try { fetch('/api/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ msg: String(msg).slice(0, 300), src: 'app' }) }).catch(() => {}); } catch {} }
  window.addEventListener('error', (e) => logErr('onerror: ' + e.message));
  window.addEventListener('unhandledrejection', (e) => logErr('rejection: ' + (e.reason?.message || e.reason)));
  function safe(fn) { return (...a) => { try { return fn(...a); } catch (e) { logErr(e.message || e); toast('Что-то пошло не так, но мы не упали'); } }; }

  // ── safe areas (Telegram) ──
  function applySafeArea() {
    const r = document.documentElement;
    const s = tg?.safeAreaInset || {}, cs = tg?.contentSafeAreaInset || {};
    const st = (s.top ?? 0), sb = (s.bottom ?? 0), cst = (cs.top ?? 0), csb = (cs.bottom ?? 0);
    const envT = parseInt(getComputedStyle(r).getPropertyValue('--tg-safe-area-inset-top') || '0') || 0;
    const envB = parseInt(getComputedStyle(r).getPropertyValue('--tg-safe-area-inset-bottom') || '0') || 0;
    r.style.setProperty('--sat', Math.max(st, envT) + 'px');
    r.style.setProperty('--sab', Math.max(sb, envB) + 'px');
    r.style.setProperty('--csat', cst + 'px');
    r.style.setProperty('--csab', csb + 'px');
  }
  applySafeArea();
  tg?.onEvent?.('safeAreaChanged', applySafeArea);
  tg?.onEvent?.('contentSafeAreaChanged', applySafeArea);

  // ── adaptive tier ──
  function detectTier() {
    const forced = S.settings.smooth;
    if (forced === 'max') return setTier('high');
    if (forced === 'eco') return setTier('low');
    const mem = navigator.deviceMemory || 4, cores = navigator.hardwareConcurrency || 4;
    let weak = mem <= 2 || cores <= 2;
    let frames = 0, t0 = performance.now(), slow = 0;
    const probe = (now) => {
      frames++; const dt = now - (probe.p || now); probe.p = now;
      if (dt > 24) slow++;
      if (now - t0 < 2000) requestAnimationFrame(probe);
      else {
        if (weak || slow > frames * .3) setTier('medium');
        else setTier(mem <= 3 || cores <= 4 ? 'medium' : 'high');
        if (slow > frames * .55) setTier('low');
        startFpsMonitor();
      }
    };
    requestAnimationFrame(probe);
  }
  function setTier(t) {
    const prev = S.tier;
    S.tier = t;
    document.body.dataset.tier = t;
    if (prev !== t) window.dispatchEvent(new CustomEvent('mirai-tier', { detail: t }));
  }
  // постоянный монитор: падение ниже 50fps на 3с — шаг вниз (только вниз, не вверх)
  window.__miraiPerf = { fps: 0, tier: 'high', longTasks: 0, heapMB: 0 };
  function startFpsMonitor() {
    if (startFpsMonitor.on) return;
    startFpsMonitor.on = true;
    let frames = 0;
    const tick = (now) => {
      frames++;
      const dt = now - (tick.p || now); tick.p = now;
      if (dt > 0 && dt < 1000) tick.acc = (tick.acc || 0) + dt;
      if (dt > 50) window.__miraiPerf.longTasks++;
      if (!tick.t0) tick.t0 = now;
      if (now - tick.t0 >= 1000) {
        const fps = Math.round(frames * 1000 / (tick.acc || 1000));
        window.__miraiPerf.fps = fps;
        window.__miraiPerf.tier = S.tier;
        try { if (performance.memory) window.__miraiPerf.heapMB = Math.round(performance.memory.usedJSHeapSize / 1048576); } catch {}
        frames = 0; tick.acc = 0; tick.t0 = now;
        tick.bad = (fps && fps < 50) ? (tick.bad || 0) + 1 : 0;
        if (tick.bad >= 3 && S.settings.smooth !== 'max') {
          tick.bad = 0;
          if (S.tier === 'high') setTier('medium');
          else if (S.tier === 'medium') setTier('low');
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  // re-evaluate on degradation
  
  // ── typewriter (one scheduler, paused on focus) ──
  // Референс: статический плейсхолдер 1:1 — без каракулей
  let tw = { i: 0, pos: 0, dir: 1, hold: 0, timer: 0 };
  function startTypewriter() {
    const input = $('searchInput');
    clearInterval(tw.timer);
    tw.timer = setInterval(() => {}, 46);
  }

  // ── screens ──
  function showScreen(tab) {
    if (S.trackOpen) closeTrack(); // смена раздела при открытом плеере: сначала закрываем плеер, чтобы экраны не смешивались
    S.tab = tab;
    $('screenHome').hidden = tab !== 'home';
    $('screenProfile').hidden = tab !== 'profile';
    if (tab === 'profile') { const sp = $('screenProfile'); sp.classList.remove('anim'); void sp.offsetWidth; sp.classList.add('anim'); }
    document.querySelectorAll('.tabbtn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  }
  // нижний островок вместо старого bottombar: прячется на подэкранах и в плеере
  const islandEl = document.getElementById('island');
  function barHide() { if (islandEl) islandEl.classList.add('hidden'); }
  function barShow() { if (islandEl && !S.sub) islandEl.classList.remove('hidden'); }
  function openSub(id) {
    const el = $(id);
    if (!el || S.sub === id) return;
    closeSub(true);
    S.sub = id;
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add('open'));
    barHide();
    tg?.BackButton?.show(); tg?.BackButton?.onClick(closeSub);
  }
  function closeSub(silent) {
    if (!S.sub) return;
    const el = $(S.sub);
    S.sub = null;
    if (el) { el.classList.remove('open'); setTimeout(() => { el.hidden = true; }, 300); }
    if (!S.trackOpen) { tg?.BackButton?.hide(); barShow(); }
    if (!silent) haptic('light');
  }
  document.querySelectorAll('[data-back]').forEach(b => b.onclick = () => { if (b.closest('#scrAdmin') && adSecOpen) { closeAdSection(); return; } closeSub(); });
  document.querySelectorAll('.tabbtn').forEach(b => b.onclick = () => { showScreen(b.dataset.tab); haptic('light'); });

  // ── moderation / admin ──
  let adBcTarget = null;
  function bindAdmin() {
    $('modBtn').onclick = () => { haptic('light'); openAdmin(); };
    let adSearchT = 0;
    $('adSearch').addEventListener('input', () => {
      clearTimeout(adSearchT);
      adSearchT = setTimeout(() => loadAdminUsers($('adSearch').value.trim()), 350);
    });
    adBcTarget = null;
    $('adBcText').placeholder = 'Сообщение всем пользователям…';
    $('adBcSend').textContent = 'Отправить всем';
    $('adBcSend').onclick = () => {
      const text = $('adBcText').value.trim();
      if (!text) { toast('Напиши сообщение'); return; }
      const who = adBcTarget ? `отправить лично ${adBcTarget.nick}?` : 'отправить всем пользователям?';
      confirmSheet('Точно?', who, async () => {
        const r = await api('/admin/broadcast', { method: 'POST', body: { text, uid: adBcTarget?.uid } });
        toast(adBcTarget ? (r.sent ? 'Отправлено' : 'Бот не смог написать (юзер не стартовал бота)') : `Доставлено ${r.sent} из ${r.total}`);
        $('adBcText').value = '';
      });
    };
    $('adModAdd').onclick = safe(async () => {
      const uidv = $('adModUid').value.trim();
      if (!uidv) return;
      const r = await api('/admin/mods', { method: 'POST', body: { uid: uidv } });
      $('adModUid').value = '';
      renderMods(r.mods);
      toast('Модератор выдан');
    });
  }
  function renderMods(mods) {
    const w = $('adMods'); w.innerHTML = '';
    (mods || []).forEach(m0 => {
      const m = typeof m0 === 'string' ? m0 : String(m0?.uid ?? m0?.name ?? '');
      if (!m) return;
      const b = document.createElement('button');
      b.className = 'chipbtn active';
      b.textContent = `${m} ✕`;
      b.onclick = safe(async () => {
        const r = await api('/admin/mods', { method: 'POST', body: { remove: m } });
        renderMods(r.mods);
      });
      w.appendChild(b);
    });
    if (!(mods || []).length) w.innerHTML = '<p class="tartist" style="margin:0">Пока только основатель</p>';
  }

  // ── Модерация: чарты / обои / журнал ──
  let adChartTab = 'ru', adChartItems = null, adChartMeta = null, adChartDirty = false, adWallsArr = null, adWallsDirty = false, adChartSearchT = 0;
  function updateAdChartStatus() {
    const el = $('adChartStatus'); if (!el || !el.id) return;
    let cls = '', txt = '';
    if (adChartDirty) { cls = 'dirty'; txt = 'Есть неопубликованные изменения — пользователи пока видят прежнюю версию'; }
    else if (adChartMeta?.published) { cls = 'pub'; txt = 'Опубликовано'; }
    else if (adChartMeta?.hasDraft) { txt = 'Черновик не опубликован'; }
    else txt = 'Живой чарт из источников — правь порядок и публикуй';
    el.className = 'adstatus ' + cls;
    el.innerHTML = `<span class="dotst"></span>${esc(txt)}`;
    const pend = $('adPending');
    if (pend?.id) pend.hidden = !(adChartMeta?.hasDraft || adChartDirty);
  }
  function chartRowHtml(it, i, n) {
    return `<div class="adchrow" data-i="${i}">
      <img class="adcov" src="${esc(it.cover || '')}" alt="" onerror="this.style.visibility='hidden'">
      <div class="adfields">
        <input class="glass-input adT" value="${esc(it.title || '')}" maxlength="80" placeholder="Название">
        <input class="glass-input adA" value="${esc(it.artist || '')}" maxlength="60" placeholder="Исполнитель">
      </div>
      <div class="adbtns">
        <button class="adbtn" data-op="top" ${i === 0 ? 'disabled' : ''} aria-label="Поставить первым">⤒</button>
        <button class="adbtn" data-op="up" ${i === 0 ? 'disabled' : ''} aria-label="Вверх">↑</button>
        <button class="adbtn" data-op="down" ${i === n - 1 ? 'disabled' : ''} aria-label="Вниз">↓</button>
        <button class="adbtn ${it.hidden ? 'off' : ''}" data-op="hide" aria-label="Скрыть">${it.hidden ? '◌' : '👁'}</button>
        <button class="adbtn danger" data-op="del" aria-label="Удалить">✕</button>
      </div>
    </div>`;
  }
  function renderAdCharts() {
    const box = $('adChartList');
    if (!adChartItems) { box.innerHTML = '<p class="tartist" style="margin:0;padding:6px 0">Загрузка…</p>'; return; }
    if (!adChartItems.length) { box.innerHTML = '<p class="tartist" style="margin:0;padding:6px 0">Пусто — опубликуется живой чарт</p>'; return; }
    box.innerHTML = adChartItems.map((it, i) => chartRowHtml(it, i, adChartItems.length)).join('');
    box.querySelectorAll('.adchrow').forEach(row => {
      const i = +row.dataset.i;
      row.querySelector('.adT').oninput = (e) => { adChartItems[i].title = e.target.value; adChartDirty = true; };
      row.querySelector('.adA').oninput = (e) => { adChartItems[i].artist = e.target.value; adChartDirty = true; };
      row.querySelectorAll('.adbtn').forEach(b => b.onclick = () => {
        const op = b.dataset.op;
        if (op === 'top' && i > 0) { const [it] = adChartItems.splice(i, 1); adChartItems.unshift(it); }
        if (op === 'up' && i > 0) { [adChartItems[i - 1], adChartItems[i]] = [adChartItems[i], adChartItems[i - 1]]; }
        if (op === 'down' && i < adChartItems.length - 1) { [adChartItems[i + 1], adChartItems[i]] = [adChartItems[i], adChartItems[i + 1]]; }
        if (op === 'hide') adChartItems[i].hidden = !adChartItems[i].hidden;
        if (op === 'del') adChartItems.splice(i, 1);
        adChartDirty = true; haptic('light'); renderAdCharts(); updateAdChartStatus();
      });
    });
  }
  async function loadAdCharts() {
    adChartItems = null; renderAdCharts();
    try {
      const d = await api(`/admin/charts?tab=${adChartTab}`);
      adChartItems = d.items || [];
      adChartMeta = { published: !!d.published, hasDraft: !!d.hasDraft };
    } catch (e) { toast(e.message || 'Ошибка чартов'); adChartItems = []; adChartMeta = null; }
    adChartDirty = false;
    renderAdCharts(); updateAdChartStatus();
  }
  function bindAdminCharts() {
    $('adChartTabs').querySelectorAll('.chipbtn').forEach(b => b.onclick = () => {
      $('adChartTabs').querySelectorAll('.chipbtn').forEach(x => x.classList.remove('active'));
      b.classList.add('active'); adChartTab = b.dataset.ctab; loadAdCharts(); haptic('light');
    });
    $('adChartReload').onclick = () => { loadAdCharts(); haptic('light'); };
    $('adChartPublish').onclick = async () => {
      if (!adChartItems) return;
      const btn = $('adChartPublish'); btn.disabled = true; btn.textContent = 'Публикую…';
      try {
        await api('/admin/charts', { method: 'POST', body: { tab: adChartTab, items: adChartItems, publish: true } });
        toast('Чарт опубликован'); haptic('success');
        await loadAdCharts();
      } catch (e) { toast(e.message || 'Не опубликовалось'); }
      btn.disabled = false; btn.textContent = 'Опубликовать';
    };
    // добавление трека из библиотеки: поиск → «＋» → в черновик чарта
    const addBox = $('adChartAddRes');
    $('adChartAddQ').oninput = (e) => {
      const q = e.target.value.trim();
      clearTimeout(adChartSearchT);
      if (q.length < 2) { addBox.innerHTML = ''; return; }
      adChartSearchT = setTimeout(async () => {
        try {
          const d = await api('/search?q=' + encodeURIComponent(q));
          addBox.innerHTML = (d.items || []).slice(0, 5).map((t, j) => `<div class="adaddrow" data-j="${j}"><img src="${esc(t.cover || '')}" onerror="this.style.visibility='hidden'"><div class="t"><b>${esc(t.title)}</b><i>${esc(t.artist)}</i></div><button class="adbtn" aria-label="Добавить">＋</button></div>`).join('') || '<p class="bs" style="margin:4px 0;color:var(--ink3)">Ничего не нашлось</p>';
          addBox.querySelectorAll('.adaddrow').forEach(r => {
            r.querySelector('.adbtn').onclick = () => {
              const t = d.items[+r.dataset.j];
              adChartItems.push({ id: t.id, title: t.title || '', artist: t.artist || '', cover: t.cover || '', dur: t.dur || 0, hidden: false });
              adChartDirty = true; haptic('success'); renderAdCharts(); updateAdChartStatus(); toast('Добавлено в чарт');
            };
          });
        } catch (err) { addBox.innerHTML = `<p class="bs" style="margin:4px 0;color:var(--ink3)">${esc(err.message || 'Поиск не ответил')}</p>`; }
      }, 450);
    };
    // предпросмотр: как чарт увидит обычный пользователь
    $('adChartPreview').onclick = () => {
      const items = (adChartItems || []).filter(x => !x.hidden);
      const d = document.createElement('div');
      d.className = 'sheet-backdrop';
      d.innerHTML = `<div class="sheet glass"><h3 class="sheet-title">Предпросмотр — так увидят пользователи</h3><div style="max-height:52vh;overflow:auto">${items.map((t, i) => `<div class="adprevrow"><span class="num">${String(i + 1).padStart(2, '0')}</span><img src="${esc(t.cover || '')}" onerror="this.style.visibility='hidden'"><div class="t" style="min-width:0"><b style="display:block;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.title)}</b><i style="font-style:normal;font-size:12px;color:var(--ink3)">${esc(t.artist)}</i></div></div>`).join('') || '<p class="bs">Пусто</p>'}</div><button class="btn-ghost" style="width:100%;margin-top:12px" id="adPrevClose">Закрыть</button></div>`;
      document.body.appendChild(d); requestAnimationFrame(() => d.classList.add('open'));
      d.querySelector('#adPrevClose').onclick = () => d.remove();
      d.onclick = (e) => { if (e.target === d) d.remove(); };
      haptic('light');
    };
    $('adChartRevert').onclick = async () => {
      if (!confirm('Вернуть живой чарт (убрать редакторскую версию)?')) return;
      try { await api(`/admin/charts?tab=${adChartTab}`, { method: 'DELETE' }); toast('Живой чарт возвращён'); loadAdCharts(); } catch (e) { toast(e.message || 'Ошибка'); }
    };
  }
  function renderAdWalls() {
    const box = $('adWalls');
    if (!adWallsArr) { box.innerHTML = '<p class="tartist" style="margin:0">Загрузка…</p>'; return; }
    box.innerHTML = adWallsArr.map((w0, i) => `<div class="adwall ${w0.def ? 'def' : ''}" data-i="${i}">
      <img src="${esc(w0.src || '')}" alt="" onerror="this.style.opacity=.2">
      <div class="adwallbtns">
        <button class="adbtn ${w0.def ? 'def' : ''}" data-op="def" aria-label="По умолчанию">${w0.def ? '★' : '☆'}</button>
        <button class="adbtn" data-op="up" ${i === 0 ? 'disabled' : ''} aria-label="Вверх">↑</button>
        <button class="adbtn" data-op="down" ${i === adWallsArr.length - 1 ? 'disabled' : ''} aria-label="Вниз">↓</button>
        <button class="adbtn danger" data-op="del" aria-label="Удалить">✕</button>
      </div>
      <input class="glass-input adW" value="${esc(w0.name || '')}" maxlength="24" placeholder="Название">
    </div>`).join('');
    box.querySelectorAll('.adwall').forEach(el => {
      const i = +el.dataset.i;
      el.querySelector('.adW').oninput = (e) => { adWallsArr[i].name = e.target.value; adWallsDirty = true; };
      el.querySelectorAll('.adbtn').forEach(b => b.onclick = () => {
        const op = b.dataset.op;
        if (op === 'def') { adWallsArr.forEach(w0 => w0.def = false); adWallsArr[i].def = true; }
        if (op === 'up' && i > 0) { [adWallsArr[i - 1], adWallsArr[i]] = [adWallsArr[i], adWallsArr[i - 1]]; }
        if (op === 'down' && i < adWallsArr.length - 1) { [adWallsArr[i + 1], adWallsArr[i]] = [adWallsArr[i], adWallsArr[i + 1]]; }
        if (op === 'del') { if (!confirm('Удалить обои «' + (adWallsArr[i].name || '') + '»?')) return; adWallsArr.splice(i, 1); }
        adWallsDirty = true; haptic('light'); renderAdWalls();
      });
    });
  }
  async function loadAdWalls() {
    try { const d = await api('/admin/uiwalls'); adWallsArr = d.walls || []; } catch (e) { adWallsArr = []; }
    renderAdWalls();
  }
  function bindAdminWalls() {
    $('adWallAdd').onclick = () => $('adWallFile').click();
    $('adWallFile').onchange = async (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      if (!/^image\//.test(f.type)) { toast('Это не фото'); return; }
      try {
        const bmp = await createImageBitmap(f);
        const MAX = 900; const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
        const c = document.createElement('canvas');
        c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        const dataUrl = c.toDataURL('image/jpeg', 0.72);
        if (dataUrl.length > 420000) { toast('Фото слишком тяжёлое, возьми поменьше'); return; }
        adWallsArr.push({ id: 'w' + Date.now().toString(36), name: 'Обои', src: dataUrl, def: !adWallsArr.length });
        adWallsDirty = true; renderAdWalls(); toast('Добавлено — не забудь «Опубликовать»');
      } catch { toast('Не удалось прочитать фото'); }
      e.target.value = '';
    };
    $('adWallResetDef').onclick = () => { adWallsArr?.forEach(w0 => w0.def = false); adWallsDirty = true; renderAdWalls(); };
    $('adWallPublish').onclick = async () => {
      if (!adWallsArr) return;
      const btn = $('adWallPublish'); btn.disabled = true;
      try {
        await api('/admin/uiwalls', { method: 'POST', body: { walls: adWallsArr } });
        S._uiWalls = null; toast('Обои опубликованы'); haptic('success');
      } catch (e) { toast(e.message || 'Ошибка публикации'); }
      btn.disabled = false;
    };
  }
  async function loadAdLog() {
    const box = $('adModLog');
    try {
      const d = await api('/admin/modlog');
      box.innerHTML = (d.log || []).map(x => `<div style="padding:7px 0;border-bottom:1px solid rgba(255,255,255,.05)"><span style="font-size:11.5px;color:var(--ink3);font-variant-numeric:tabular-nums">${new Date(x.t).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span> <span style="font-size:13px">${esc(x.text)}</span></div>`).join('') || '<p class="tartist" style="margin:0">Пока пусто</p>';
    } catch { box.innerHTML = '<p class="tartist" style="margin:0">Нет доступа</p>'; }
  }

  // §5: меню модерации — карточка открывает ТОЛЬКО свой раздел, «Назад» возвращает к меню
  const AD_SECTIONS = [
    ['overview', 'Обзор', 'Статистика, рассылка, модераторы', '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M4 13h6V4H4v9zm0 7h6v-4H4v4zm10 0h6V11h-6v9zm0-16v4h6V4h-6z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>'],
    ['charts', 'Чарты', 'Порядок, добавление, публикация', '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M5 20V10m7 10V4m7 16v-7" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>'],
    ['tracks', 'Треки', 'Поиск, правки метаданных', '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M9 18V6l10-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm10-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0z" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>'],
    ['cards', 'Плашки', 'Обложка «Удиви меня», фоны плашек', '<svg viewBox="0 0 24 24" width="20" height="20"><rect x="4" y="4" width="16" height="16" rx="4" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>'],
    ['walls', 'Обои', 'Стандартные фоны, по умолчанию', '<svg viewBox="0 0 24 24" width="20" height="20"><rect x="3.5" y="4.5" width="17" height="15" rx="3" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="m6 16 4.5-5 3.5 4 2-2.3L19 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>'],
    ['blocks', 'Главная страница', 'Блоки, названия, порядок', '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M4 6h16M4 12h10M4 18h13" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>'],
    ['bottom', 'Нижняя панель', 'Кнопки внизу приложения', '<svg viewBox="0 0 24 24" width="20" height="20"><rect x="3" y="15" width="18" height="6" rx="3" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="8" cy="18" r="1.4" fill="currentColor"/><circle cx="12" cy="18" r="1.4" fill="currentColor"/><circle cx="16" cy="18" r="1.4" fill="currentColor"/></svg>'],
    ['users', 'Пользователи', 'Поиск, Pro', '<svg viewBox="0 0 24 24" width="20" height="20"><circle cx="9" cy="8.5" r="3.4" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M3.5 19.5c.7-3.2 3-5 5.5-5s4.8 1.8 5.5 5M16 5.6a3.4 3.4 0 0 1 0 5.8M17.8 14.9c1.6.8 2.9 2.4 3.3 4.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>'],
    ['log', 'Журнал', 'Кто и что публиковал', '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M7 4h10a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 17 20H7a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 7 4zM9.5 8.5h5m-5 3.5h5m-5 3.5h3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>'],
  ];
  let adSecOpen = null;
  function renderAdNav() {
    const box = $('adNav');
    if (!box?.id) return;
    box.innerHTML = AD_SECTIONS.map(([key, t, d, ic]) => `<button class="adnavc glass" data-sec="${key}"><span class="nico">${ic}</span><span style="min-width:0"><b>${t}</b><span>${d}</span></span><span class="adarrow">›</span></button>`).join('');
    box.querySelectorAll('.adnavc').forEach(b => b.onclick = () => { haptic('light'); openAdSection(b.dataset.sec); });
  }
  async function openAdSection(key) {
    const meta = AD_SECTIONS.find(x => x[0] === key);
    if (!meta) return;
    adSecOpen = key;
    $('adNav').hidden = true;
    $('adPending').hidden = true;
    document.querySelectorAll('#adminScroll .adsec').forEach(el => el.hidden = el.id !== 'sec' + key[0].toUpperCase() + key.slice(1)); if (key === 'cards') bindAdminCards();
    const sub = document.querySelector('#scrAdmin .subtitle');
    if (sub) sub.textContent = meta[1];
    const loaders = {
      overview: loadAdOverview,
      charts: loadAdCharts,
      tracks: () => { $('adTrQ').value = ''; renderAdTracks([]); setTimeout(() => $('adTrQ').focus(), 60); },
      walls: loadAdWalls,
      blocks: loadAdBlocks,
      bottom: loadAdBottom,
      users: () => loadAdminUsers(''),
      log: loadAdLog,
    };
    try { await (loaders[key] || (() => {}))(); } catch (e) { toast(e.message || 'Ошибка загрузки'); }
    $('adminScroll').scrollTop = 0;
  }
  function closeAdSection() {
    adSecOpen = null;
    $('adNav').hidden = false;
    document.querySelectorAll('#adminScroll .adsec').forEach(el => el.hidden = true);
    const sub = document.querySelector('#scrAdmin .subtitle');
    if (sub) sub.textContent = 'Модерация';
    const sc = $('scrAdmin'); if (sc) sc.scrollTop = 0;
  }
  async function loadAdOverview() {
    try {
      const [ov, mods] = await Promise.all([api('/admin/overview'), api('/admin/mods')]);
      $('adUsers').textContent = ov.users ?? 0;
      $('adNew').textContent = ov.newToday ?? 0;
      $('adPro').textContent = ov.pro ?? 0;
      $('adPlays').textContent = ov.plays ?? 0;
      $('adHours').textContent = ov.hours ?? 0;
      $('adSearches').textContent = ov.searchesToday ?? 0;
      $('adErrors').textContent = ov.errors ? `ошибок: ${ov.errors}` : '';
      // bars
      const bars = $('adBars'); bars.innerHTML = '';
      const days = ov.plays7 || [];
      const max = Math.max(1, ...days.map(x => x.n));
      days.forEach(x => {
        const el = document.createElement('div');
        el.className = 'abar';
        el.innerHTML = `<i style="height:${Math.round(x.n / max * 84)}%"></i><span>${x.d.slice(8)}</span>`;
        bars.appendChild(el);
      });
      if (!days.length) bars.innerHTML = '<p class="tartist" style="margin:0">Данных пока нет</p>';
      // top tracks
      const tl = $('adTop'); tl.innerHTML = '';
      (ov.top || []).forEach((t, i) => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:10px;align-items:center;padding:7px 0';
        row.innerHTML = `<span style="font-family:Unbounded;font-size:12px;opacity:.5;width:20px">${String(i + 1).padStart(2, '0')}</span>
          <div class="tinfo"><p class="ttitle" style="font-size:13.5px">${esc(t.title || '—')}</p><p class="tartist" style="font-size:12px">${esc(t.artist || '')}</p></div>
          <span class="tdur">${t.plays} ▶</span>`;
        tl.appendChild(row);
      });
      if (!(ov.top || []).length) tl.innerHTML = '<p class="tartist" style="margin:0">Пока пусто</p>';
      renderMods(mods.mods);
    } catch (e) { toast(e.message || 'Нет доступа'); }
  }
  // ── §5: раздел «Треки» — поиск по библиотеке, правки метаданных ──
  let adTrOver = {}, adTrNoCov = false, adTrT = 0, adTrLast = [];
  async function loadAdTrackOver() { try { adTrOver = (await api('/admin/trackover')).over || {}; } catch { adTrOver = {}; } return adTrOver; }
  function adTrRowHtml(t, i) {
    const o = adTrOver[t.id];
    return `<div class="adtrrow" data-i="${i}">
      <img class="adcov" src="${esc(t.cover || '')}" alt="" onerror="this.style.visibility='hidden'">
      <div class="adfields"><b class="adt">${esc(t.title || '—')}${o ? ' <span class="adtrbadge">правка</span>' : ''}</b><i class="ada">${esc(t.artist || '')}</i></div>
      <button class="adbtn" data-edit="${i}" aria-label="Редактировать">✎</button>
    </div>`;
  }
  function renderAdTracks(items) {
    const box = $('adTrList');
    if (!box?.id) return;
    const list = adTrNoCov ? items.filter(t => !t.cover) : items;
    adTrLast = list;
    box.innerHTML = list.length ? list.map(adTrRowHtml).join('') : '<p class="tartist" style="margin:0;padding:6px 0">Ничего не нашлось</p>';
    box.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openAdTrackEdit(list[+b.dataset.edit]));
    box.querySelectorAll('.adtrrow').forEach(r => r.onclick = (e) => { if (e.target.closest('button')) return; openAdTrackEdit(list[+r.dataset.i]); });
  }
  function bindAdminTracks() {
    $('adTrNoCov').onclick = () => { adTrNoCov = !adTrNoCov; $('adTrNoCov').classList.toggle('active', adTrNoCov); renderAdTracks(adTrLast); };
    $('adTrQ').addEventListener('input', (e) => {
      const q = e.target.value.trim();
      clearTimeout(adTrT);
      if (q.length < 2) { renderAdTracks([]); return; }
      adTrT = setTimeout(async () => {
        const box = $('adTrList'); box.innerHTML = '<p class="tartist" style="margin:0;padding:6px 0">Ищу…</p>';
        try {
          const d = await api('/search?q=' + encodeURIComponent(q));
          await loadAdTrackOver();
          renderAdTracks(d.items || []);
        } catch (err) { box.innerHTML = `<p class="tartist" style="margin:0;padding:6px 0">${esc(err.message || 'Поиск не ответил')}</p>`; }
      }, 450);
    });
  }
  function openAdTrackEdit(t) {
    if (!t) return;
    const o = adTrOver[t.id] || {};
    const d = document.createElement('div');
    d.className = 'sheet-backdrop';
    d.innerHTML = `<div class="sheet glass">
      <h3 class="sheet-title">Правка трека</h3>
      <div class="adedit"><img id="adTrPrev" src="${esc(o.cover || t.cover || '')}" alt="" onerror="this.style.visibility='hidden'"></div>
      <label class="rowlbl">Название</label><input id="adTrT" class="glass-input" maxlength="120" value="${esc(o.title || t.title || '')}">
      <label class="rowlbl">Исполнитель</label><input id="adTrA" class="glass-input" maxlength="90" value="${esc(o.artist || t.artist || '')}">
      <label class="rowlbl">Обложка (ссылка)</label><input id="adTrC" class="glass-input" maxlength="600" placeholder="https://…" value="${esc(o.cover || '')}">
      <p class="bs" id="adTrAudio" style="margin:6px 0;color:var(--ink3)">Проверяю звук…</p>
      <button class="btn-ghost" id="adTrToChart" style="width:100%;margin-top:6px">Добавить в чарт «${adChartTab === 'ru' ? 'Россия' : adChartTab === 'world' ? 'Мир' : 'Новинки'}»</button>
      <button class="btn-primary" id="adTrSave" style="width:100%;margin-top:8px">Сохранить</button>
      ${o ? '<button class="btn-ghost" id="adTrReset" style="width:100%;margin-top:8px">Сбросить правки</button>' : ''}
      <button class="btn-ghost" id="adTrCancel" style="width:100%;margin-top:8px">Отмена</button>
    </div>`;
    document.body.appendChild(d); requestAnimationFrame(() => d.classList.add('open'));
    const close = () => d.remove();
    d.querySelector('#adTrCancel').onclick = close;
    d.onclick = (e) => { if (e.target === d) close(); };
    const coverInp = d.querySelector('#adTrC');
    coverInp.onchange = () => { const im = d.querySelector('#adTrPrev'); im.style.visibility = ''; im.src = coverInp.value.trim(); };
    // §5: проверка аудио — что реально отдаст источник
    (async () => {
      try {
        const r = await api('/track?id=' + encodeURIComponent(t.id));
        const tr = r.track || {};
        const stream = r.stream || '';
        let st = tr.unavailable ? 'Недоступен: источник не отдаёт трек' : (tr.preview30 ? 'Фрагмент 30 с' : 'Полный трек');
        if (tr.dur) st += ` · ${Math.floor(tr.dur / 60)}:${String(tr.dur % 60).padStart(2, '0')}`;
        if (stream && !tr.unavailable) {
          try { const head = await fetch(stream, { headers: { Range: 'bytes=0-0' } }); st += head.ok ? ' · источник отвечает' : ` · источник: HTTP ${head.status}`; } catch { st += ' · источник не ответил'; }
        }
        d.querySelector('#adTrAudio').textContent = st;
        d.querySelector('#adTrAudio').style.color = tr.unavailable ? '#e74c3c' : 'var(--ink3)';
      } catch (e) { d.querySelector('#adTrAudio').textContent = 'Проверка не удалась: ' + (e.message || 'ошибка'); }
    })();
    d.querySelector('#adTrToChart').onclick = () => {
      adChartItems = adChartItems || [];
      adChartItems.push({ id: t.id, title: d.querySelector('#adTrT').value.trim() || t.title || '', artist: d.querySelector('#adTrA').value.trim() || t.artist || '', cover: coverInp.value.trim() || t.cover || '', dur: t.dur || 0, hidden: false });
      adChartDirty = true; haptic('success'); toast('Добавлено в черновик чарта «' + adChartTab.toUpperCase() + '» — не забудь «Опубликовать»');
      close();
    };
    d.querySelector('#adTrSave').onclick = async () => {
      const body = { id: t.id, title: d.querySelector('#adTrT').value.trim(), artist: d.querySelector('#adTrA').value.trim(), cover: coverInp.value.trim() };
      if (!body.title && !body.artist && !body.cover) { toast('Пустая правка'); return; }
      const btn = d.querySelector('#adTrSave'); btn.disabled = true; btn.textContent = 'Сохраняю…';
      try {
        const r = await api('/admin/trackover', { method: 'POST', body });
        adTrOver = r.over || adTrOver;
        toast('Сохранено — видно всем'); haptic('success'); close();
        renderAdTracks(adTrLast);
      } catch (e) { btn.disabled = false; btn.textContent = 'Сохранить'; toast(e.message || 'Не сохранилось'); }
    };
    const rst = d.querySelector('#adTrReset');
    if (rst) rst.onclick = async () => {
      try { const r = await api('/admin/trackover?id=' + encodeURIComponent(t.id), { method: 'DELETE' }); adTrOver = r.over || {}; toast('Правки сброшены'); close(); renderAdTracks(adTrLast); }
      catch (e) { toast(e.message || 'Ошибка'); }
    };
  }
  // ── §5: раздел «Нижняя панель» ──
  async function loadAdBottom() {
    let cur = [];
    try { cur = (await api('/admin/uiblocks')).bottom || []; } catch { cur = []; }
    const vis = (id) => !(cur.find(x => x.id === id)?.hidden);
    $('adBtHome').checked = vis('home');
    $('adBtMini').checked = vis('mini');
    $('adBtProf').checked = vis('profile');
  }
  function bindAdminBottom() {
    $('adBtPublish').onclick = async () => {
      const btn = $('adBtPublish'); btn.disabled = true; btn.textContent = 'Публикую…';
      const bottom = [
        { id: 'home', hidden: !$('adBtHome').checked },
        { id: 'mini', hidden: !$('adBtMini').checked },
        { id: 'profile', hidden: !$('adBtProf').checked },
      ].filter(x => x.hidden); // скрытые храню явно, видимые по умолчанию
      try {
        await api('/admin/uiblocks', { method: 'POST', body: { bottom, publish: true } });
        _uiBlocksCache = { d: null, bottom: null, at: 0 };
        toast('Нижняя панель опубликована'); haptic('success');
        applyBottomConfig(bottom);
      } catch (e) { toast(e.message || 'Ошибка публикации'); }
      btn.disabled = false; btn.textContent = 'Опубликовать';
    };
  }
  function applyBottomConfig(list) {
    const hide = { home: false, mini: false, profile: false };
    (list || []).forEach(x => { if (x?.id in hide) hide[x.id] = !!x.hidden; });
    const btn = (id) => document.querySelector(`#island .tabbtn[data-tab="${id}"]`);
    const h = btn('home'), p = btn('profile'), m = $('islandMini');
    if (h) h.hidden = hide.home;
    if (p) p.hidden = hide.profile;
    if (m) m.hidden = hide.mini;
  }
  let adBound = false;
  async function openAdmin() {
    openSub('scrAdmin');
    renderAdNav();
    closeAdSection();
    if (!adBound) { adBound = true; bindAdminCharts(); bindAdminWalls(); bindAdminBlocks(); bindAdminTracks(); bindAdminBottom(); bindAdminCards(); }
    loadAdOverview().catch(() => {});
  }
  // ── админ: блоки интерфейса ──
  function renderAdBlocks(items) {
    const w = $('adBlocksList'); if (!w) return;
    w.innerHTML = '';
    const LABELS = { hero: 'Подборка (Мой поток)', mood: 'Пульс настроения', tiles: 'Плитки функций', day: 'Трек дня', recent: 'Продолжить слушать', continue: 'Карточка «Пусто»' };
    (items || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0)).forEach((it, idx) => {
      const row = document.createElement('div');
      row.className = 'adchrow' + (it.hidden ? ' off' : '');
      row.dataset.id = it.id;
      const needSub = it.id === 'hero' || it.id === 'mood';
      row.innerHTML = `<div class="adfields">
          <div class="adfields-col"><label>Название</label><input class="glass-input abname" maxlength="60" placeholder="Как на макете" value="${esc(it.name || '')}"></div>
          ${needSub ? '<div class="adfields-col"><label>Подзаголовок</label><input class="glass-input absub" maxlength="80" placeholder="Как на макете" value="' + esc(it.sub || '') + '"></div>' : ''}
        </div>
        <div class="adbtns">
          <button class="adbtn" data-a="up" ${idx === 0 ? 'disabled' : ''}>↑</button>
          <button class="adbtn" data-a="down">↓</button>
          <button class="adbtn ${it.hidden ? 'off' : ''}" data-a="hide">👁</button>
        </div>`;
      w.appendChild(row);
    });
    if (!(items || []).length) w.innerHTML = '<p class="tartist" style="margin:0">Пока пусто</p>';
  }
  function readAdBlocks() {
    const w = $('adBlocksList'); if (!w) return [];
    return [...w.querySelectorAll('.adchrow')].map((row, i) => ({
      id: row.dataset.id,
      name: row.querySelector('.abname')?.value.trim() || '',
      sub: row.querySelector('.absub')?.value.trim() || '',
      hidden: row.querySelector('[data-a="hide"]')?.classList.contains('off') || false,
      order: i,
    }));
  }
  async function loadAdBlocks() {
    try {
      const d = await api('/admin/uiblocks');
      renderAdBlocks(d.items);
      const pub = $('adBlocksPublish');
      if (pub) pub.textContent = d.published ? 'Опубликовать' : 'Опубликовать (есть черновик)';
    } catch (e) { toast(e.message || 'Блоки: нет доступа'); }
  }
  
/* ── v80: модерация плашек (обложка героя, фоны плашек) ── */
function bindAdminCards() {
  const url = document.getElementById('adHeroCoverUrl');
  if (!url || url.dataset.bound) return;
  url.dataset.bound = '1';
  const load = async () => { try { const d = await api('/admin/cards'); if (d && d.ok) { url.value = d.heroCover || ''; const bg = document.getElementById('adCardBgUrl'); if (bg) bg.value = d.cardBg || ''; const pv = document.getElementById('adHeroCoverPrev'); if (pv && d.heroCover) { pv.src = d.heroCover; pv.hidden = false; } } } catch {} };
  const save = (patch, msg) => api('/admin/cards', { method: 'POST', body: patch }).then((d) => { if (d?.ok) { toast(msg); haptic('success'); window.__mirasCards = { ...window.__mirasCards, ...d.data }; window.__applyHeroCover && window.__applyHeroCover(); window.__applyCardBg && window.__applyCardBg(); } else toast(d?.error?.msg || 'Ошибка'); }).catch(() => toast('Сеть недоступна'));
  document.getElementById('adHeroCoverSave').onclick = () => save({ heroCover: url.value.trim() || null }, 'Обложка сохранена');
  document.getElementById('adHeroCoverDel').onclick = () => { url.value = ''; save({ heroCover: null }, 'Обложка удалена'); const pv = document.getElementById('adHeroCoverPrev'); if (pv) pv.hidden = true; };
  document.getElementById('adHeroCoverFile').onclick = () => { const i = document.getElementById('adHeroCoverF'); i.onchange = async () => { const f = i.files?.[0]; if (!f) return; const bmp = await createImageBitmap(f); const k = Math.min(1, 640 / Math.max(bmp.width, bmp.height)); const c = document.createElement('canvas'); c.width = bmp.width * k | 0; c.height = bmp.height * k | 0; c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); const durl = c.toDataURL('image/jpeg', .8); save({ heroCover: durl }, 'Обложка сохранена'); url.value = '(загружено из файла)'; const pv = document.getElementById('adHeroCoverPrev'); pv.src = durl; pv.hidden = false; }; i.click(); };
  const bgUrl = document.getElementById('adCardBgUrl');
  document.getElementById('adCardBgSave').onclick = () => save({ cardBg: bgUrl.value.trim() || null }, 'Фон плашек сохранён');
  document.getElementById('adCardBgDel').onclick = () => { bgUrl.value = ''; save({ cardBg: null }, 'Фон плашек удалён'); };
  document.getElementById('adCardBgFile').onclick = () => { const i = document.getElementById('adCardBgF'); i.onchange = async () => { const f = i.files?.[0]; if (!f) return; const bmp = await createImageBitmap(f); const k = Math.min(1, 960 / Math.max(bmp.width, bmp.height)); const c = document.createElement('canvas'); c.width = bmp.width * k | 0; c.height = bmp.height * k | 0; c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); save({ cardBg: c.toDataURL('image/jpeg', .8) }, 'Фон плашек сохранён'); }; i.click(); };
  load();
}
function bindAdminBlocks() {
    const w = $('adBlocksList'); if (!w || w.dataset.bound) return;
    w.dataset.bound = '1';
    w.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      const row = b.closest('.adchrow');
      if (b.dataset.a === 'up' && row.previousElementSibling) w.insertBefore(row, row.previousElementSibling);
      if (b.dataset.a === 'down' && row.nextElementSibling) w.insertBefore(row.nextElementSibling, row);
      if (b.dataset.a === 'hide') b.classList.toggle('off');
    });
    const rel = $('adBlocksReload'); if (rel) rel.onclick = () => { loadAdBlocks(); haptic('light'); };
    const pub = $('adBlocksPublish');
    if (pub) pub.onclick = async () => {
      const items = readAdBlocks();
      pub.disabled = true; pub.textContent = 'Публикую…';
      try {
        await api('/admin/uiblocks', { method: 'POST', body: { items, publish: true } });
        toast('Блоки опубликованы'); haptic('success'); loadAdBlocks();
      } catch (e) { toast(e.message || 'Не опубликовалось'); }
      pub.disabled = false; pub.textContent = 'Опубликовать';
    };
    const rev = $('adBlocksRevert');
    if (rev) rev.onclick = async () => {
      try {
        await api('/admin/uiblocks', { method: 'DELETE' });
        toast('Черновик сброшен, показан живой вариант'); loadAdBlocks();
      } catch (e) { toast(e.message || 'Ошибка'); }
    };
  }
  async function loadAdminUsers(q) {
    const list = $('adUsersList');
    try {
      const d = await api(`/admin/users?q=${encodeURIComponent(q)}`);
      list.innerHTML = '';
      (d.users || []).forEach(u => {
        const el = document.createElement('div');
        el.className = 'auser glass';
        const uid0 = u.id || u.uid || '';
        const nick = u.nickname || u.nick || u.tg_name || uid0;
        const untilMs = typeof u.pro_until === 'number' ? u.pro_until * 1000 : Date.parse(u.pro_until || '');
        const until = untilMs && untilMs > Date.now() ? new Date(untilMs).toLocaleDateString('ru-RU') : '';
        const createdMs = typeof u.created === 'number' ? u.created * 1000 : Date.parse(u.created || '');
        const createdStr = createdMs ? new Date(createdMs).toLocaleDateString('ru-RU') : '';
        el.innerHTML = `<div class="au-top"><b>${esc(nick)}</b>
            <span class="pbadge ${u.pro ? '' : 'off'}">${u.pro ? 'PRO' : 'FREE'}</span>
            <span class="auid">${uid0}</span>
            ${until ? `<span class="aupt">до ${until}</span>` : ''}</div>
          <div class="au-stats"><span>▶ ${u.plays || 0}</span><span>поиск ${u.searches || 0}/день</span><span>♥ ${u.favs || 0}</span>${createdStr ? `<span>с ${createdStr}</span>` : ''}</div>
          <div class="au-act">
            <button class="chipbtn" data-a="p30">Pro 30д</button>
            <button class="chipbtn" data-a="p365">Pro 365д</button>
            ${u.pro ? '<button class="chipbtn" data-a="revoke">Снять Pro</button>' : ''}
            <button class="chipbtn" data-a="msg">Написать</button>
          </div>`;
        el.querySelectorAll('[data-a]').forEach(b => {
          b.onclick = safe(async (e) => {
            e.stopPropagation();
            const a = b.dataset.a;
            if (a === 'p30' || a === 'p365') {
              await api('/admin/pro', { method: 'POST', body: { uid: u.id, days: a === 'p30' ? 30 : 365 } });
              toast(`Pro выдан ${nick} на ${a === 'p30' ? 30 : 365} дней`);
              b.textContent = '✓';
              setTimeout(() => loadAdminUsers($('adSearch').value.trim()), 600);
            } else if (a === 'revoke') {
              await api('/admin/pro', { method: 'POST', body: { uid: u.id, revoke: true } });
              toast('Pro снят');
              loadAdminUsers($('adSearch').value.trim());
            } else if (a === 'msg') {
              adBcTarget = { uid: u.id, nick };
              $('adBcText').value = '';
              $('adBcText').placeholder = `Личное сообщение для ${nick} (uid ${u.id})…`;
              $('adBcSend').textContent = 'Отправить лично';
              $('adBcText').focus();
              toast('Напиши и жми «Отправить лично»');
            }
            haptic('medium');
          });
        });
        list.appendChild(el);
      });
      if (!(d.users || []).length) list.innerHTML = '<p class="hint">Никого не нашлось</p>';
    } catch (e) { list.innerHTML = `<p class="hint">${esc(e.message)}</p>`; }
  }
  // ── boot ──
  let _bootTries = 0;
  async function killSW() {
    try {
      if (!navigator.serviceWorker?.getRegistrations) return;
      const rs = await Promise.race([
        navigator.serviceWorker.getRegistrations(),
        new Promise(res => setTimeout(() => res(null), 400)),
      ]);
      if (rs) await Promise.all(rs.map(r => r.unregister().catch(() => {})));
    } catch {}
  }
  async function boot() {
    if (!_bootTries) await killSW();
    try {
      if (!tg?.initData) {
        // веб-версия: гостевая сессия (тот же проект, тот же функционал)
        S.webMode = true;
        document.body.classList.add('webmode');
        const g = await api('/guest-start', { method: 'POST', body: { s: guestSess } });
        guestSess = g.sess;
        localStorage.setItem('m_gsess', guestSess);
        const otg = document.getElementById('openTg');
        if (otg) otg.hidden = false;
      }
      tg?.ready?.(); tg?.expand?.();
      try { tg.disableVerticalSwipes?.(); } catch {}
      try { tg.requestFullscreen?.(); } catch {}
      try { tg.setHeaderColor('#000000'); tg.setBackgroundColor('#000000'); } catch {}
      const [me, st] = await Promise.all([api('/me'), api('/settings')]);
      S.user = me.user; S.user.hasAvatar = !!me.has_avatar; S.user.hasTgPhoto = !!me.has_tg_photo;
      S.pro = me.pro; S.owner = me.owner; S.mod = !!me.mod;
      try { window.dispatchEvent(new CustomEvent('mirai-me')); } catch {}
      S.freeLimit = me.free_limit; S.used = me.used_searches; S.offLimit = me.offline_limit || OFFLINE_LIMIT_FREE;
      S.settings = st.settings || {};
      // миграция: точный старый дефолт стекла → новый стандарт (референс панели 4:03)
      const _og = S.settings.glass || {};
      if (_og.a === 13 && _og.b === 22 && _og.h === 14 && _og.fx === 34 && _og.edge === 40 && !_og.__keep) { S.settings.glass = { a: 8, b: 6, s: 150, h: 21, fx: 44, edge: 48 }; saveSettingsDebounced(); }
      if (S.settings.wallDim === 42 || S.settings.wallDim === undefined) { S.settings.wallDim = 16; }
      if (S.settings.effect) { delete S.settings.effect; delete S.settings.effParams; saveSettingsDebounced(); } // fx-фоны по умолчанию выключены (галерея удалена)
      detectTier();
      applySettings();
      renderProfile();
      bindAdmin();
      showMain();
      const sp = (tg.initDataUnsafe?.start_param) || '';
      if (sp.startsWith('track_')) setTimeout(() => openTrackById(sp.slice(6)), 350);
      else if (sp.startsWith('lt')) setTimeout(async () => {
        try {
          const d = await api(`/linktok?tok=${encodeURIComponent(sp.slice(2))}`);
          if (d && d.url) { openLink(); $('linkInput').value = d.url; setTimeout(() => linkSearch(), 350); }
        } catch {}
      }, 500);
      tg.BackButton?.onClick(() => { if (S.trackOpen) closeTrack(); else if (S.sub) closeSub(); });
      const l = $('loader'); l.classList.add('hide'); setTimeout(() => l.remove(), 400);
    } catch (e) {
      const netFail = /network|failed|fetch|сеть|timeout|socket|load|abort/i.test(((e.message || '') + ' ' + (e.name || '')).toLowerCase());
      if (_bootTries < 3 && netFail) { _bootTries++; setTimeout(() => boot(), 1400 * _bootTries); return; }
      $('loader')?.remove();
      document.body.innerHTML = `<div style="height:100vh;display:grid;place-items:center;color:#fff;font-family:sans-serif;text-align:center;padding:24px"><div style="max-width:420px"><p style="margin:0 0 8px">Не удалось открыть Miras</p><p style="margin:0 0 6px;color:#8a8a92;font-size:12px">Причина: ${esc((e && e.message) || 'неизвестно')} · попытка ${_bootTries}</p><p id="bootAuto" style="margin:0 0 18px;color:#8a8a92;font-size:12px">Пробую сам каждые 4 секунды…</p><div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><button onclick="location.reload()" style="background:#fff;color:#0a0a0c;border:0;border-radius:999px;padding:12px 26px;font-weight:600;font-size:14px">Повторить</button><a href="https://mirai-ach.pages.dev" target="_blank" rel="noopener" style="background:rgba(255,255,255,.12);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:999px;padding:12px 26px;font-weight:600;font-size:14px;text-decoration:none">Открыть в браузере</a></div></div></div>`;
      logErr('boot: ' + (e.message || e));
      // самовосстановление: сеть может ожить — пробуем молча и перезагружаемся при успехе
      if (_bootTries >= 3 && !window.__bootAuto) {
        window.__bootAuto = setInterval(() => {
          fetch('/api/ping?r=' + Date.now(), { cache: 'no-store' }).then(r => { if (r.ok) { clearInterval(window.__bootAuto); location.reload(); } }).catch(() => {});
        }, 4000);
      }
    }
  }
  function showMain() {
    $('screenHome').hidden = false; $('screenProfile').hidden = true;
    startTypewriter();
    bindHome();
    buildProfileControls();
    renderProfile();
    loadHomeData();
    loadOfflineIndex();
    uiBlocks().then((bl) => { applyBlocks(bl.d || bl); applyBottomConfig(bl.bottom || []); }).catch(() => {});
  }

  // ── track row rendering ──
  const MARK_SVG = '<svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="46" fill="none" stroke="#fff" stroke-width="10" opacity=".3"/><circle cx="60" cy="60" r="9" fill="#fff"/></svg>';

  function previewBadge(t) {
    return (t && t.preview) ? '<span class="pvbadge">Превью 30с</span>' : '';
  }
  function coverEl(t, cls = 'tcover') {
    const d = document.createElement('div');
    d.className = t.cover ? `${cls} cv` : `${cls} ph`;
    d.style.cssText = 'width:52px;height:52px;border-radius:11px;flex:none;object-fit:cover;overflow:hidden;background:linear-gradient(140deg,#1a1a1e,#0a0a0c);display:' + (t.cover ? '' : 'grid') + ';place-items:center;position:relative';
    if (t.cover) {
      const img = new Image(52, 52);
      img.decoding = 'async'; img.referrerPolicy = 'no-referrer'; img.alt = '';
      img.className = 'cv-fade';
      img.onload = () => img.classList.add('in');
      img.onerror = () => { img.remove(); d.classList.add('ph'); d.classList.remove('cv'); d.innerHTML = MARK_SVG; d.firstElementChild.style.cssText = 'width:26px;height:26px;opacity:.5'; };
      img.onerror = () => { try { const im2 = new Image(); im2.onload = () => { img.src = im2.src; img.classList.add('in'); }; im2.onerror = () => { // не удаляем img: позже может прийти локальная per-user обложка
        img.hidden = true; d.classList.add('ph'); d.classList.remove('cv'); if (!d.querySelector('svg')) d.insertAdjacentHTML('afterbegin', MARK_SVG), d.firstElementChild.style.cssText = 'width:26px;height:26px;opacity:.5'; }; im2.src = `/api/cover/${encodeURIComponent(t.id)}?s=112`; } catch { img.hidden = true; } };
      img.dataset.for = t.id; // гонка: поздний ответ чужого трека не перерисует обложку
      img.src = coverUrl(t, 112); img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;opacity:0;transition:opacity .4s var(--ease-out)';
      d.appendChild(img);
      applyLocalCover(img, t.id, () => img.classList.add('in')); // per-user обложка поверх сетевой
    } else {
      d.innerHTML = MARK_SVG; d.firstElementChild.style.cssText = 'width:26px;height:26px;opacity:.5'; d.style.background = 'linear-gradient(140deg,#1a1a1e,#0a0a0c) url(/brand/herocover.jpg) center/cover';
      // нет сетевой обложки — но локальная per-user может быть
      const li = document.createElement('img'); li.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block'; li.alt = ''; li.hidden = true;
      li.dataset.for = t.id;
      applyLocalCover(li, t.id, () => { d.classList.remove('ph'); d.classList.add('cv'); d.innerHTML = ''; d.appendChild(li); li.hidden = false; });
    }
    return d;
  }
  function trackRow(t, i, opts = {}) {
    const el = document.createElement('div');
    el.className = 'trow glass trow-enter';
    el.style.animationDelay = `${Math.min(i * 40, 300)}ms`;
    el.style.contain = 'layout paint style';
    el.appendChild(coverEl(t));
    const info = document.createElement('div'); info.className = 'tinfo';
    info.innerHTML = `<p class="ttitle">${esc(t.title)}</p><p class="tartist">${esc(t.artist)}</p>`;
    if (opts.chartIdx != null) {
      const rank = document.createElement('span'); rank.className = 'crank';
      rank.textContent = String(opts.chartIdx + 1);
      el.insertBefore(rank, el.firstChild);
      const cm = t.chartMeta || {};
      if (cm.delta && cm.delta !== 'same') {
        const b = document.createElement('span'); b.className = 'cdelta ' + cm.delta;
        b.textContent = cm.delta === 'new' ? 'NEW' : cm.delta === 'up' ? '↑' + (cm.move || '') : '↓' + (cm.move || '');
        el.appendChild(b);
      }
    }
    el.appendChild(info);
    if (t.unavailable) { el.classList.add('unavail'); const b = document.createElement('span'); b.className = 'badge30'; b.textContent = 'недоступен'; el.appendChild(b); }
    else if (t.preview30) { const b = document.createElement('span'); b.className = 'badge30'; b.textContent = '30 сек'; el.appendChild(b); }
    const dur = document.createElement('span'); dur.className = 'tdur'; dur.textContent = t.dur ? fmt(t.dur) : ''; el.appendChild(dur);
    if (opts.plid) {
      const m = document.createElement('button'); m.className = 'pillclear'; m.textContent = '−'; m.setAttribute('aria-label', 'Убрать из плейлиста');
      m.onclick = async (e) => {
        e.stopPropagation();
        try {
          await api('/pl', { method: 'POST', body: { op: 'remove', plid: opts.plid, track: t } });
          el.style.transition = 'opacity .25s, transform .25s'; el.style.opacity = '0'; el.style.transform = 'translateX(-14px)';
          setTimeout(() => el.remove(), 240);
          haptic('light');
          toast('Убрано из плейлиста');
        } catch (err) { toast(err.message); }
      };
      el.appendChild(m);
    } else if (opts.menu !== false) {
      const m = document.createElement('button'); m.className = 'pillclear'; m.textContent = '⋯'; m.setAttribute('aria-label', 'Меню');
      m.onclick = (e) => { e.stopPropagation(); trackMenu(t); };
      el.appendChild(m);
    }
    el.addEventListener('pointerdown', () => { try { warmTrack(t, true); } catch {} }, { passive: true });
    el.onclick = () => {
      if (t.unavailable) { haptic('light'); toast('Полная версия этого трека недоступна'); return; }
      playFromList(t);
    };
    return el;
  }
  function renderList(el, items, opts) { el.innerHTML = ''; items.forEach((t, i) => el.appendChild(trackRow(t, i, opts))); try { if (!opts || opts.menu !== false) { warmTrack(items[0], true); (window.requestIdleCallback || ((f) => setTimeout(f, 80)))(() => { warmTrack(items[1]); warmTrack(items[2]); });
    // ⚡ прогрев хвоста очереди (3..6): resolve+edge-чанк заранее — свитч на любой трек <1с (не hijack'ает буфер топ-1)
    (window.requestIdleCallback || ((f) => setTimeout(f, 80)))(() => { items.slice(3, 7).forEach((t, i) => setTimeout(() => warmTrack(t), 400 + i * 600)); });
  } } catch {} }

  // ── stream prefetch: pointerdown warms /api/track (target: start <=600ms) ──
  S._warm = S._warm || new Map();
  // ⚡ прогрузка старта в S.audio: пока ничего не играет, начало стрима кладём в буфер —
  // к тапу звук за ~0.1-0.3с. prime (топ выдачи/pointerdown) перегружает буфер,
  // даже если там лежит прогрев трендов или прошлого поиска.
  function primePreload(t, d) {
    if (!d || !d.stream) return;
    if (S.playing || !S.audio.paused) return;
    if (S.state !== 'idle' && S.state !== 'error') return;
    try { S._preId = t.id; S._preUrl = d.stream; S.audio.src = d.stream; S.audio.preload = 'auto'; S.audio.load(); } catch {}
  }
  function warmTrack(t, prime) {
    if (!t || t.unavailable) return;
    // ⚡ stream-url уже в ответе поиска (топ-3): прогрузка сразу, без roundtrip /track.
    // Параллельно fire-and-forget /track: серверная HEAD-проба для вердикта недоступности + scWarm resolve.
    if (t.stream) {
      const d = { track: t, stream: t.stream };
      const ex0 = S._warm.get(t.id);
      if (ex0) { ex0.d = d; ex0.stamp = Date.now(); if (prime) ex0.prime = true; }
      else { if (S._warm.size > 6) S._warm.delete(S._warm.keys().next().value); S._warm.set(t.id, { stamp: Date.now(), d, prime: !!prime }); }
      if (prime || !S._preId) primePreload(t, d);
      if (!d.track._probed) { d.track._probed = true; api(`/track?id=${encodeURIComponent(t.id)}`).catch(() => {}); }
      return;
    }
    const ex = S._warm.get(t.id);
    if (ex) { if (prime) { ex.prime = true; primePreload(t, ex.d); } return; } // уже греется: приоритет + немедленная прогрузка готового
    if (S._warm.size > 6) S._warm.delete(S._warm.keys().next().value);
    const stamp = Date.now();
    S._warm.set(t.id, { stamp, d: null, prime: !!prime });
    api(`/track?id=${encodeURIComponent(t.id)}`).then(d => {
      const w = S._warm.get(t.id);
      if (w && w.stamp === stamp) w.d = d && d.stream ? d : null;
      if (w && !w.d) S._warm.delete(t.id);
      setTimeout(() => { const w2 = S._warm.get(t.id); if (w2 && w2.stamp === stamp) S._warm.delete(t.id); }, 180000);
      if (w && w.d && (w.prime || (!S._preId && S.audio.readyState < 3))) primePreload(t, w.d);
    }).catch(() => S._warm.delete(t.id));
  }
  function takeWarm(id) {
    const w = S._warm?.get(id);
    return w && w.d ? (S._warm.delete(id), w.d) : null;
  }

  // action-меню трека: своё окно в жидком стекле, только 3 действия, статус — текстом внутри окна
  function trackMenu(t) {
    haptic('light');
    S._actTrack = t;
    $('actTitle').textContent = t.title || 'Трек';
    $('actSub').textContent = t.artist || '';
    const faved = !!S._favSet?.has?.(t.id);
    syncActLoop(); syncActFav(t, faved);
    const st = $('actStatus'); st.hidden = true;
    $('actSend').classList.remove('busy'); $('actSendLbl').textContent = 'Трек в чат';
    const sh = $('actSheet');
    sh.hidden = false;
    requestAnimationFrame(() => sh.classList.add('open'));
  }
  function closeActSheet() { const sh = $('actSheet'); sh.classList.remove('open'); setTimeout(() => { sh.hidden = true; }, 260); }
  function syncActLoop() {
    const lbl = { off: 'Зациклить', all: 'Повтор очереди', one: 'Повтор трека' }[S.repeat] || 'Зациклить';
    $('actLoopLbl').textContent = lbl;
    $('actLoop').classList.toggle('active', S.repeat !== 'off');
  }
  function syncActFav(t, faved) {
    $('actFav').classList.toggle('active', !!faved);
    $('actFavLbl').textContent = faved ? 'В избранном' : 'В избранное';
    if (t && S.cur?.id === t.id) { $('pFav').classList.toggle('faved', !!faved); const f2 = $('pFav2'); if (f2.id) f2.classList.toggle('faved', !!faved); }
  }
  function actStatus(msg, err) {
    const st = $('actStatus');
    st.textContent = msg;
    st.style.color = err ? '#ff8a8a' : '';
    st.hidden = false;
    st.classList.remove('pop'); void st.offsetWidth; st.classList.add('pop');
  }
  function shareTrack(t) {
    const url = `https://t.me/${'MirassApp_bot'}?startapp=track_${encodeURIComponent(t.id.replace(/^../, ''))}`;
    try { tg?.openTelegramLink?.(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(`🎧 ${t.title} — ${t.artist}`)}`); } catch { toast('Не вышло, открой чат сам'); }
  }
  async function toggleFav(t, silent) {
    try {
      const r = await api('/favorites', { method: 'POST', body: { track: t } });
      if (r.fav) { S._favSet = S._favSet || new Set(); S._favSet.add(t.id); } else { S._favSet?.delete?.(t.id); }
      if (S.cur?.id === t.id) { $('pFav').classList.toggle('faved', r.fav); const f2 = $('pFav2'); if (f2.id) f2.classList.toggle('faved', r.fav); }
      if (!silent) syncActFav(t, r.fav);
      haptic('medium');
      refreshFavCount(); setTimeout(() => { try { refreshHomeHistory(); } catch {} }, 400);
      return r.fav;
    } catch (e) { if (!silent) actStatus('Не вышло: ' + (e.message || 'ошибка'), true); return null; }
  }
  async function refreshFavCount() {
    try { const d = await api('/favorites'); S.favCount = d.items?.length || 0; const el = soft('favCount'); if (el) el.textContent = S.favCount; } catch {}
  }

  // ── home data ──
  function bindHome() {
    $('searchGo').onclick = safe(() => { renderSuggest(); runSearch(); });
    $('searchInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runSearch(); $('searchInput').blur(); } });
    document.querySelectorAll('[data-go]').forEach(c => c.onclick = safe(() => bentoGo(c.dataset.go)));
    // avatar удалён из 1-в-1 шапки референса
  }
  async function loadHomeData() {
    try {
      const ch = await api('/charts?tab=tiktok');
      const top = ch.items.slice(0, 3);
      [['fan1', top[0]]].forEach(([id, t]) => {
        const img = soft(id); if (!img) return;
        if (t?.cover) { img.src = t.cover; img.hidden = false; img.style.background = 'none'; }
        else { img.hidden = true; }
        img.onerror = () => { img.hidden = true; };
      });
      window._chartsTiktok = ch.items;
      S.offLimit = S.offLimit || 15;
      const os = soft('offSub'); if (os) os.textContent = `${S.offline.length} из ${S.offLimit}`;
      updateOffRing();
      refreshFavCount();
    } catch {}
    await refreshHomeHistory();
  }
  // свежие данные «Продолжить слушать» — вызывается при возврате на главную и после закрытия плеера
  async function refreshHomeHistory() {
    try {
      const h = await api('/history?kind=play');
      {
        // сетка 2×2 «Мой плейлист»: история → добор из чарта TikTok
        const seen = new Set(), g = [];
        let fv = []; try { fv = (await api('/favorites')).items || []; } catch {}
        for (const t of [...fv, ...(h.items || []), ...(window._chartsTiktok || [])]) { if (!t || !t.id || seen.has(t.id) || !t.cover) continue; seen.add(t.id); g.push(t); if (g.length >= 4) break; }
        const wrap = $('recentWrap'), box = $('recentList');
        wrap.hidden = !g.length;
        box.innerHTML = '';
        g.forEach((t) => box.appendChild(pcardEl(t)));
        try { warmTrack(g[0], true); } catch {}
      }
      if (h.items?.length) {
        const last = h.items[0];
        $('lcImg').src = last.cover || (window.__mirasCards && window.__mirasCards.heroCover) || '/brand/herocover.jpg'; $('lcImg').hidden = false;
        $('lcTitle').textContent = last.title; $('lcArtist').textContent = last.artist;
        $('cardContinue').dataset.track = last.id;
        S.lastTrack = last;
        const cc = $('cardContinue'); if (cc && cc.id) cc.hidden = true; // строка уже показывает трек — карточка дублирует
        warmTrack(last); // поток прогрет заранее — «Продолжить» стартует мгновенно
        S.lastPos = await api(`/progress-get?id=${encodeURIComponent(last.id)}`).catch(() => ({ sec: 0 }));
      } else {
        const cc = $('cardContinue');
        if (cc && cc.id) { cc.hidden = false; cc.classList.add('dim'); }
        $('lcTitle').textContent = 'Пока пусто'; $('lcArtist').textContent = 'Слушай что-нибудь';
        S.lastTrack = null;
      }
    } catch {}
  }
  function updateOffRing() {
    const C = 151, n = S.offline.length, lim = S.offLimit;
    const off = C * (1 - Math.min(1, n / lim));
    const ring = soft('offRing'); if (ring) ring.style.strokeDashoffset = off;
  }

  // ── bento routing ──
  function bentoGo(key) {
    haptic('light');
    switch (key) {
      case 'charts': openSub('scrCharts'); loadCharts($('scrCharts').querySelector('.tablink.active')?.dataset.chart || 'ru'); break;
      case 'link': openLink(); break;
      case 'mood': openSub('scrMood'); break;
      case 'tiktok': openSub('scrCharts'); loadCharts('tiktok'); break;
      case 'continue': if (S.lastTrack) { warmTrack(S.lastTrack); openTrackById(S.lastTrack.id); } else toast('Слушай что-нибудь, и тут появится трек'); break;
      case 'surprise': surprise(); break;
      case 'music': openMusic(); break;
      case 'favs': openFavorites(); break;
      case 'mystats': case 'history': openHistoryList(); break;
      case 'pls': openPlaylists(); break;
      case 'offline': openSub('scrOffline'); renderOffline(); break;
      case 'admin': openAdmin(); break;
    }
  }
  // «Удиви меня» 70/30 (спека): 70% знакомое (история+избранное), 30% новинки (реальный чарт 'new')
  async function surprise() {
    toast('Собираю 70/30…');
    try {
      const [ch, fv, hs, nw] = await Promise.all([
        api('/charts?tab=world').catch(() => ({})),
        api('/favorites').catch(() => ({})),
        api('/history?kind=play').catch(() => ({})),
        api('/charts?tab=new').catch(() => ({}))
      ]);
      const fam = [...(hs.items || []), ...(fv.items || []), ...(ch.items || [])];
      const fresh = (nw.items || []);
      let pool = fam, tag = 'знакомое';
      const r = Math.random();
      if (fresh.length && (r >= 0.7 || !fam.length)) { pool = fresh; tag = 'новизна'; }
      let pick = null;
      const recent = S._surpRecent || (S._surpRecent = []);
      const poolFresh = pool.filter(t => !recent.includes(t.id));
      const src = poolFresh.length ? poolFresh : pool;
      pick = src[Math.floor(Math.random() * src.length)];
      if (pick) { recent.push(pick.id); if (recent.length > 5) recent.shift(); }
      if (!pick) { toast('Пул пуст, зайди позже'); return; }
      toast(tag === 'новизна' ? '30% — держи новинку' : '70% — то, что тебе близко');
      openTrack(pick, false);
    } catch (e) { toast(e.message); }
  }
  // ── плейлисты: Избранное системный + пользовательские, лимиты щедрые ──
  async function plList() {
    const d = await api('/pl');
    S.pls = d.lists || [];
    S.plCovers = d.covers || {};
    return d;
  }
  function plCoversHtml(l, covers) {
    const arr = (covers && covers[l.id]) || [];
    return `<div class="plmini">${arr.length ? arr.map(c => `<img src="${esc(c)}" referrerpolicy="no-referrer" loading="lazy" onerror="this.style.visibility='hidden'">`).join('') : `<svg viewBox="0 0 24 24" width="26" height="26"><path d="M9 18V6l10-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm10-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0z" stroke="rgba(255,255,255,.55)" stroke-width="1.5" fill="none"/></svg>`}</div>`;
  }
  async function openPlaylists() {
    try {
      const d = await plList();
      openSub('scrResults');
      $('resultsTitle').textContent = 'Плейлисты';
      const list = $('resultsList'), hint = $('resultsHint');
      hint.hidden = true;
      const cards = [];
      for (const l of S.pls) {
        const heart = l.id === 'fav';
        cards.push(`<div class="plcard glass${heart ? ' fav' : ''}" data-pl="${l.id}">
          ${plCoversHtml(l, S.plCovers)}
          <div class="plinfo"><p class="ttitle">${heart ? '♥ ' : ''}${esc(l.name)}</p><p class="tartist">${l.n || 0} трек${(l.n || 0) % 10 === 1 && (l.n || 0) % 100 !== 11 ? '' : 'а'}</p></div>
          <button class="pillclear plplay" data-play="${l.id}" aria-label="Слушать всё">▶</button>
        </div>`);
      }
      cards.push(`<div class="plcard glass new" id="plNewCard"><div class="plmini plnewic">＋</div><div class="plinfo"><p class="ttitle">Создать плейлист</p><p class="tartist">до 30 плейлистов</p></div></div>`);
      list.innerHTML = `<div class="plgrid">${cards.join('')}</div>`;
      list.querySelectorAll('.plcard:not(.new)').forEach(card => {
        card.onclick = (e) => {
          if (e.target.closest('.plplay')) return;
          openPlDetail(card.dataset.pl);
        };
      });
      list.querySelectorAll('.plplay').forEach(b => b.onclick = (e) => { e.stopPropagation(); playPlAll(b.dataset.play); });
      const nc = $('plNewCard');
      if (nc) nc.onclick = () => openPlNew();
    } catch (e) { toast(e.message); }
  }
  async function openPlDetail(pid) {
    try {
      const l = S.pls.find(x => x.id === pid);
      if (!l) return;
      // треки плейлиста
      const items = await plGetItems(pid);
      openSub('scrResults');
      const durSum = items.reduce((a, t) => a + (t.dur || 0), 0);
      $('resultsTitle').textContent = `${l.sys ? '♥ ' : ''}${l.name}`;
      const list = $('resultsList'), hint = $('resultsHint');
      if (!items.length) {
        list.innerHTML = SEARCH_WAIT('Пусто. Добавляй треки кнопкой «В плейлист» на экране трека');
        hint.hidden = true;
        S.queue = [];
      } else {
        S.queue = items;
        renderList(list, items, { plid: pid });
      }
      // шапка
      const head = document.createElement('div');
      head.className = 'plhead glass';
      head.innerHTML = `${plCoversHtml(l, S.plCovers)}
        <div class="plheadinfo"><b>${items.length} трек${items.length % 10 === 1 && items.length % 100 !== 11 ? '' : 'ов'}</b><span>${fmt(durSum)}</span></div>
        <div class="plheadbtns">
          <button class="pillclear" id="plPlayAll" aria-label="Слушать всё">▶</button>
          ${l.sys ? '' : '<button class="pillclear" id="plRename" aria-label="Переименовать">✎</button><button class="pillclear" id="plDelete" aria-label="Удалить">🗑</button>'}
        </div>`;
      list.prepend(head);
      $('plPlayAll').onclick = () => playPlAll(pid);
      const rr = $('plRename'); if (rr) rr.onclick = () => openPlNew(l);
      const dd = $('plDelete'); if (dd) dd.onclick = async () => {
        haptic('medium');
        if (!confirm(`Удалить «${l.name}»?`)) return;
        const d = await api('/pl', { method: 'POST', body: { op: 'delete', plid: pid } });
        S.pls = d.lists || S.pls;
        toast('Плейлист удалён');
        openPlaylists();
      };
    } catch (e) { toast(e.message); }
  }
  async function plGetItems(pid) {
    // треки лежат в том же KV-доке; отдаём через GET pl?items=1
    try { const d = await api(`/pl?items=${encodeURIComponent(pid)}`); return d.items || []; } catch { return []; }
  }
  async function playPlAll(pid) {
    const items = await plGetItems(pid);
    if (!items.length) { toast('Плейлист пуст'); return; }
    S.queue = items.slice();
    S.qIndex = 0;
    haptic('medium');
    openTrack(items[0], false);
  }
  async function openPlNew(l) {
    const sh = $('plNewSheet');
    $('plNewInput').value = l ? l.name : '';
    $('plNewTitle').textContent = l ? 'Переименовать плейлист' : 'Новый плейлист';
    sh.hidden = false;
    requestAnimationFrame(() => sh.classList.add('open'));
    setTimeout(() => $('plNewInput').focus(), 120);
    S._plRename = l ? l.id : null;
  }
  function closePlNew() { const sh = $('plNewSheet'); sh.classList.remove('open'); setTimeout(() => { sh.hidden = true; }, 240); }
  async function savePlNew() {
    const name = $('plNewInput').value.trim();
    if (name.length < 1 || name.length > 40) { toast('Название: 1-40 символов'); return; }
    if (S._plRename) {
      const d = await api('/pl', { method: 'POST', body: { op: 'rename', plid: S._plRename, name } });
      S.pls = d.lists;
      toast('Переименовано');
    } else {
      const d = await api('/pl', { method: 'POST', body: { op: 'create', name } });
      S.pls = d.lists;
      toast('Плейлист создан');
    }
    closePlNew();
  }
  async function openPlPick(track) {
    await plList();
    const sh = $('plPickSheet');
    const rows = S.pls.map(l => {
      // membership: проверяем по обложкам нельзя; запрашиваем только для подсветки — упрощённо по количеству не смотрим
      return `<button class="plpickrow" data-pl="${l.id}"><span>${l.id === 'fav' ? '♥' : '≡'} ${esc(l.name)}</span><span class="plpickcnt">${l.n || 0}</span></button>`;
    }).join('');
    $('plPickBody').innerHTML = rows + `<button class="plpickrow new" id="plPickNew"><span>＋ Новый плейлист</span></button>`;
    sh.hidden = false;
    requestAnimationFrame(() => sh.classList.add('open'));
    S._plPickTrack = track;
    $('plPickBody').querySelectorAll('.plpickrow').forEach(b => {
      b.onclick = async () => {
        if (b.id === 'plPickNew') { closePlPick(); await openPlNew(); S._plAddAfterCreate = track; return; }
        const t = S._plPickTrack;
        const d = await api('/pl', { method: 'POST', body: { op: 'add', plid: b.dataset.pl, track: t } });
        closePlPick();
        haptic('success');
        toast(d.added === false ? 'Уже в этом плейлисте' : `Добавлено: ${S.pls.find(x => x.id === b.dataset.pl)?.name || ''}`);
        // летающая обложка к плитке (transform only)
        try { flyCover(track); } catch {}
      };
    });
  }
  function closePlPick() { const sh = $('plPickSheet'); sh.classList.remove('open'); setTimeout(() => { sh.hidden = true; }, 240); }
  function flyCover(t) {
    if (!t?.cover) return;
    const img = document.createElement('img');
    img.src = t.cover;
    img.className = 'flycover';
    img.referrerPolicy = 'no-referrer';
    document.body.appendChild(img);
    setTimeout(() => img.classList.add('go'), 30);
    setTimeout(() => img.remove(), 900);
  }
  // обработчики кнопок плейлистов
  $('plNewSave').onclick = safe(async () => {
    await savePlNew();
    if (S._plAddAfterCreate && S.pls.length) {
      const last = S.pls[S.pls.length - 1];
      try { await api('/pl', { method: 'POST', body: { op: 'add', plid: last.id, track: S._plAddAfterCreate } }); toast(`Добавлено: ${last.name}`); } catch {}
      S._plAddAfterCreate = null;
    }
  });
  $('plNewCancel').onclick = () => closePlNew();
  $('plPickClose').onclick = () => closePlPick();
  $('chipPl').onclick = () => { if (S.cur) openPlPick(S.cur); };

  async function openHistoryList() {
    try {
      const d = await api('/history?kind=play');
      openSub('scrResults'); $('resultsTitle').textContent = 'История';
      S.queue = d.items || [];
      renderList($('resultsList'), d.items || []);
    } catch (e) { toast(e.message); }
  }
  function pcardEl(t, opts) {
    const c = document.createElement('div'); c.className = 'pcard';
    const im = new Image(); im.alt = ''; im.decoding = 'async'; im.loading = 'lazy'; im.referrerPolicy = 'no-referrer';
    im.onerror = () => { im.onerror = null; im.src = `/api/cover/${encodeURIComponent(t.id)}?s=300`; };
    im.src = coverUrl(t, 300);
    const m = document.createElement('div'); m.className = 'pmeta';
    m.innerHTML = `<b>${esc(t.title)}</b><i>${esc(t.artist)}</i>`;
    c.append(im, m);
    if (opts && opts.onRemove) {
      const x = document.createElement('button'); x.className = 'pcx'; x.setAttribute('aria-label', 'Убрать'); x.textContent = '×';
      x.onclick = (e) => { e.stopPropagation(); opts.onRemove(t, c); };
      c.appendChild(x);
    }
    c.addEventListener('pointerdown', () => { try { warmTrack(t, true); } catch {} }, { passive: true });
    c.onclick = () => { if (opts && opts.onPlay) opts.onPlay(t); else { haptic('light'); playFromList(t); } };
    return c;
  }
  // «Мой плейлист»: лайкнутые треки = плейлист; ещё добавлять можно кнопкой ♥ / «В плейлист»
  async function openFavorites() {
    try {
      openSub('scrResults');
      $('resultsTitle').textContent = 'Мой плейлист';
      const list = $('resultsList'), hint = $('resultsHint');
      hint.hidden = true;
      list.innerHTML = '<div class="mpempty">Загружаю…</div>';
      const d = await api('/favorites');
      const items = (d.items || []).filter(t => t && t.id);
      S._favSet = new Set(items.map(t => t.id));
      if (!items.length) {
        list.innerHTML = '<div class="mpempty"><b>Тут пока пусто</b><span>Жми ♥ на треке или «В плейлист», и он появится здесь</span></div>';
        S.queue = []; return;
      }
      S.queue = items.slice();
      list.innerHTML = '';
      const head = document.createElement('div'); head.className = 'mphead';
      const n = items.length;
      head.innerHTML = `<div class="mpcnt"><b>${n} ${n % 10 === 1 && n % 100 !== 11 ? 'трек' : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'трека' : 'треков')}</b></div><button class="btn-white mpplay"><svg viewBox="0 0 24 24" width="14" height="14"><path d="M9 6.5v11l9.5-5.5z" fill="#0a0a0c"/></svg>Слушать</button><button class="mpshuf" aria-label="Перемешать">⇄</button>`;
      list.appendChild(head);
      const grid = document.createElement('div'); grid.className = 'pgrid mpgrid';
      const onRemove = async (t, el) => {
        haptic('light');
        try { await api('/favorites', { method: 'POST', body: { track: t } }); } catch (e) { toast(e.message); return; }
        el.remove(); S.queue = S.queue.filter(x => x.id !== t.id); S._favSet.delete(t.id);
        refreshFavCount(); refreshHomeHistory();
      };
      items.forEach(t => grid.appendChild(pcardEl(t, { onRemove })));
      list.appendChild(grid);
      head.querySelector('.mpplay').onclick = () => { S.queue = items.slice(); S.qIndex = 0; haptic('medium'); openTrack(items[0], false); };
      head.querySelector('.mpshuf').onclick = () => { const q = items.slice().sort(() => Math.random() - .5); S.queue = q; S.qIndex = 0; haptic('medium'); openTrack(q[0], false); };
      try { warmTrack(items[0], true); } catch {}
    } catch (e) { toast(e.message); }
  }

  // ── charts ──
  document.querySelectorAll('[data-chart]').forEach(b => b.onclick = safe(() => {
    document.querySelectorAll('[data-chart]').forEach(x => x.classList.toggle('active', x === b));
    loadCharts(b.dataset.chart); haptic('light');
  }));
  const MIRAS_PICKS = [
    { title: 'Выбор Мирас · сборник 1', url: 'https://youtu.be/fRkrIhJU1bw' },
    { title: 'Выбор Мирас · сборник 2', url: 'https://youtu.be/-aTkKH9jvU0' },
    { title: 'Выбор Мирас · сборник 3', url: 'https://youtu.be/XeGt5osm868' },
    { title: 'Выбор Мирас · сборник 4', url: 'https://youtu.be/SzMtktSUGCQ' },
    { title: 'Выбор Мирас · сборник 5', url: 'https://youtu.be/eyn7hzKl-QE' }
  ];
  function picksRow() {
    const wrap = document.createElement('div');
    wrap.className = 'picksrow';
    const h = document.createElement('p'); h.className = 'picksh'; h.textContent = 'Выбор Мирас';
    wrap.appendChild(h);
    const sub = document.createElement('p'); sub.className = 'pickssub';
    sub.textContent = '5 сборников; трек-лист внутри сборников опознавать по одному — пока честно даём ссылки';
    wrap.appendChild(sub);
    const sc = document.createElement('div'); sc.className = 'picksscroll';
    MIRAS_PICKS.forEach((p2, i) => {
      const b = document.createElement('button'); b.className = 'pickcard glass';
      b.innerHTML = `<span class="picknum">${String(i + 1).padStart(2, '0')}</span><span class="pickt">${esc(p2.title.replace('Выбор Мирас · ', ''))}</span>`;
      b.onclick = () => { try { tg?.openLink?.(p2.url) || tg?.openURL?.(p2.url); } catch { toast('Скопируй ссылку: ' + p2.url); } };
      sc.appendChild(b);
    });
    wrap.appendChild(sc);
    return wrap;
  }
  // ── чарты: строка в стиле референса ──
  function chartRow(t, i) {
    const el = document.createElement('div');
    el.className = 'crow';
    el.style.animationDelay = `${Math.min(i * 40, 280)}ms`;
    const rank = document.createElement('span');
    rank.className = 'crank'; rank.textContent = String(i + 1).padStart(2, '0');
    el.appendChild(rank);
    el.appendChild(coverEl(t));
    const info = document.createElement('div'); info.className = 'tinfo';
    info.innerHTML = `<p class="ttitle">${esc(t.title)}</p><p class="tartist">${esc(t.artist)}</p>`;
    el.appendChild(info);
    const cm = t.chartMeta || {};
    const trend = document.createElement('span'); trend.className = 'cdelta';
    if (cm.delta === 'new') trend.textContent = 'новое';
    else if (cm.delta === 'up' || cm.delta === 'down') trend.textContent = (cm.delta === 'up' ? '↑ ' : '↓ ') + (cm.move || '');
    else if (cm.delta === 'same') trend.textContent = '';
    el.appendChild(trend);
    const dl = document.createElement('button'); dl.className = 'cdl'; dl.setAttribute('aria-label', 'Скачать');
    dl.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 4v11m0 0 4-4m-4 4-4-4M5 20h14" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    dl.onclick = (e) => { e.stopPropagation(); haptic('light'); saveOffline(t); };
    el.appendChild(dl);
    el.onclick = () => { warmTrack(t); openTrackById(t.id); };
    return el;
  }
  async function loadCharts(tab, cc) {
    const list = $('chartsList');
    list.innerHTML = '<div class="skel"></div>'.repeat(4);
    $('countryRow').hidden = tab !== 'country';
    $('chartsSrc').textContent = '';
    try {
      const d = await api(`/charts?tab=${tab}${tab === 'country' && cc ? `&country=${cc}` : ''}`);
      S.queue = d.items;
      // «На вершине» — топ-3 карточки (desktop-макет)
      const topBox = soft('chartTop');
      const wideTop = window.innerWidth >= 1024;
      if (topBox) {
        if (!wideTop) { topBox.innerHTML = ''; topBox.hidden = true; }
        else {
        topBox.innerHTML = '';
        (d.items || []).slice(0, 3).forEach((t, i) => {
          const c = document.createElement('button');
          c.className = 'topcard glass';
          const cm = t.chartMeta || {};
          c.innerHTML = `<span class="tc-rank">${String(i + 1).padStart(2, '0')}</span>
            ${cm.delta && cm.delta !== 'same' ? `<span class="cdelta ${cm.delta}">${cm.delta === 'new' ? 'NEW' : cm.delta === 'up' ? '↑' + (cm.move || '') : '↓' + (cm.move || '')}</span>` : ''}
            <img src="${esc(t.cover || coverUrl(t, 160))}" alt="" onerror="this.style.display='none'">
            <p class="ttitle">${esc(t.title)}</p><p class="tartist">${esc(t.artist)}</p>
            <span class="tcplay"><svg viewBox="0 0 24 24" width="16" height="16"><path d="M9 6.5v11l9.5-5.5z" fill="#0a0a0c"/></svg></span>`;
          c.onclick = () => { try { warmTrack(t); openTrackById(t.id); } catch {} };
          topBox.appendChild(c);
        });
        topBox.hidden = !(d.items || []).length;
        }
      }
      const srcEl = $('chartsSrc');
      const bits = [window.innerWidth >= 1024 ? (d.src || '') : ''];
      if (d.meta?.viral) bits.push('публичного TikTok-чарта нет — реальные тренды Мирас');
      if (d.meta?.slotText) bits.push('снапшот ' + d.meta.slotText);
      if (d.meta?.degraded) bits.push('внешний чарт временно недоступен, показан резервный');
      srcEl.textContent = bits.filter(Boolean).join(' · ');
      // renderList без индексов не даёт позицию — рисуем вручную
      list.innerHTML = '';
      if (tab === 'tiktok') list.appendChild(picksRow());
      d.items.slice(0, 30).forEach((t, i) => list.appendChild(chartRow(t, i)));
      // windowed append (up to 100)
      let shown = 30;
      list.onscroll = null;
      const view = list.parentElement;
      view.onscroll = safe(() => {
        if (shown >= d.items.length) return;
        if (view.scrollTop + view.clientHeight > view.scrollHeight - 400) {
          d.items.slice(0, shown + 24).forEach((t, i) => list.appendChild(chartRow(t, i)));
          shown += 24;
        }
      });
    } catch { list.innerHTML = '<p class="hint">Не загрузилось, попробуй ещё раз</p>'; }
  }
  document.querySelectorAll('[data-cc]').forEach(b => b.onclick = safe(() => {
    document.querySelectorAll('[data-cc]').forEach(x => x.classList.toggle('active', x === b));
    loadCharts('country', b.dataset.cc); haptic('light');
  }));

  // ── search ──
  // ── мгновенный старт: сигнатура жеста + метрики + страж переподбора потока ──
  const UNLOCK_WAV = 'data:audio/wav;base64,UklGRqxYAQBXQVZFZm10IBAAAAABAAEAIlYAAESsAAACABAAZGF0YYhYAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
  const BOT_LINK = 'https://t.me/MirassApp_bot';
  let searchCtl = null;
  function coverUrl(t, size) {
    if (!t || !t.id) return '';
    return `/api/cover/${encodeURIComponent(t.id)}?s=${size || 320}`;
  }
  function setCoverImg(img, t, size) {
    if (!img) return;
    const direct = t && t.cover;
    const forId = (t && t.id) || '';
    img.dataset.for = forId; // §2.3: поздний ответ чужого трека не перерисует обложку
    let directFailed = false;
    img.onload = null;
    img.onerror = null;
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.onload = () => {
      if (img.dataset.for !== forId) return; // уже показываем другой трек
      img.hidden = false;
      const ph = document.querySelector('.tcoverbox .ph-fill');
      if (ph) ph.style.display = 'none';
    };
    img.onerror = () => {
      if (img.dataset.for !== forId) return; // уже показываем другой трек
      // 1-й раз: быстрая резервная попытка напрямую от источника (без прокси)
      if (!directFailed && direct) { directFailed = true; img.src = direct; return; }
      // 2-й раз и далее: оставляем нейтральный заполнитель вместо битой обложки
      img.onerror = null;
      img.hidden = true;
      const ph = document.querySelector('.tcoverbox .ph-fill');
      if (ph) ph.style.display = 'grid';
    };
    img.src = coverUrl(t, size);
  }
  // неверная раскладка: русский↔английский
  function layoutFix(s) {
    const en = "qwertyuiopasdfghjkl'zxcvbnm,./QWERTYUIOPASDFGHJKL:ZXCVBNM<>?";
    const ru = 'йцукенгшщзхъфывапролджэячсмитьбю.ЙЦУКЕНГШЩЗХЪФЫВАПРОЛДЖЭЯЧСМИТЬБЮ,';
    let ruN = 0, enN = 0;
    for (const c of s) { if (/[а-яё]/i.test(c)) ruN++; else if (/[a-z]/i.test(c)) enN++; }
    const m = {};
    if (ruN > enN) { for (let i = 0; i < ru.length; i++) if (en[i]) m[ru[i]] = en[i]; }
    else { for (let i = 0; i < en.length; i++) if (ru[i]) m[en[i]] = ru[i]; }
    return s.split('').map(c => m[c] || c).join('');
  }
  function searchHistory() { try { return JSON.parse(localStorage.getItem('mSrh') || '[]'); } catch { return []; } }
  function pushSearchHistory(q) {
    try { const h = searchHistory().filter(x => x !== q); h.unshift(q); localStorage.setItem('mSrh', JSON.stringify(h.slice(0, 10))); } catch {}
  }
  function renderSuggest() {
    const box = $('suggestRow'), inp = $('searchInput');
    if (!box || !inp) return;
    const h = searchHistory().slice(0, 6);
    if (!h.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.innerHTML = `<div class="sughead"><span>Недавние запросы</span><button class="sugclear" id="sugClear">Очистить</button></div>`
      + h.map(x => `<div class="sugrow"><button class="sugitem" data-q="${esc(x)}"><svg viewBox="0 0 24 24" width="14" height="14"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="m20 20-3.5-3.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg><span>${esc(x)}</span></button><button class="sugdel" data-q="${esc(x)}" aria-label="Удалить"><svg viewBox="0 0 24 24" width="13" height="13"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button></div>`).join('');
    box.hidden = false;
    box.querySelector('#sugClear').onclick = (e) => { e.stopPropagation(); try { localStorage.removeItem('mSrh'); } catch {} renderSuggest(); haptic('light'); };
    box.querySelectorAll('.sugitem').forEach(b => b.onclick = (e) => { e.stopPropagation(); inp.value = b.dataset.q; inp.focus(); haptic('light'); }); // подставили — юзер правит или жмёт «Найти»
    box.querySelectorAll('.sugdel').forEach(b => b.onclick = (e) => {
      e.stopPropagation();
      try { localStorage.setItem('mSrh', JSON.stringify(searchHistory().filter(x => x !== b.dataset.q))); } catch {}
      renderSuggest(); haptic('light');
    });
  }
  function closeSuggest() { const box = $('suggestRow'); if (box) box.hidden = true; }
  // открытие по фокусу/вводу, закрытие по Escape, клику вне и уходу со страницы
  document.addEventListener('focusin', (e) => {
    if (e.target && e.target.id === 'searchInput') { renderSuggest(); }
    else if (!$('suggestRow')?.contains(e.target)) closeSuggest();
  });
  document.addEventListener('click', (e) => {
    if (!$('searchWrap')?.contains(e.target)) closeSuggest();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSuggest(); });
  const _openSub0 = openSub;
  openSub = function (id) { closeSuggest(); return _openSub0(id); };
  // капля-персонаж удалена: в поиске — логотип Miras + аккуратная лупа
  const SEARCH_ANIM = (q) => `<div class="searchwait"><img class="swgif" src="anim/search.gif" alt="Ищу музыку" width="240" height="240"><p>Ищу «${esc(q)}»…</p></div>`;
    const SEARCH_WAIT = (label) => `<div class="searchwait"><img class="swlogo" src="/brand/logo_w56.png" alt="Miras" width="56" height="56"><span class="swlupa"><svg viewBox="0 0 24 24" width="18" height="18"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="m20 20-3.5-3.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span><p>${label}</p></div>`;
  const searchCache = new Map(); // FIX RC-5: q → {ts,d} TTL 60с — повторные запросы <100мс без сети
  let searchSeq = 0; // FIX RC-5: stale-guard — поздний ответ старого запроса не перезаписывает новый
  function renderSearchResult(d, qRaw) {
    const list = $('resultsList'), hint = $('resultsHint');
    if (d.limit_reached) { closeSub(true); $('limitSheet').hidden = false; return; }
    S.used = d.quota?.used ?? S.used;
    S.queue = d.items || [];
    if (!S.queue.length) {
      const q2 = layoutFix(qRaw);
      let altItems = [];
      if (q2 !== qRaw) {
        try { const c2 = searchCache.get(q2); if (c2 && Date.now() - c2.ts < 60000) altItems = c2.d.items || []; } catch {}
      }
      if (altItems.length) {
        $('resultsTitle').textContent = `Возможно, вы искали: «${q2}»`;
        S.queue = altItems;
        renderList(list, altItems);
      } else {
        $('resultsTitle').textContent = 'Ничего не нашлось';
        list.innerHTML = SEARCH_WAIT('Попробуй артиста, кусочек припева или другими словами');
      }
    } else {
      try { warmTrack(S.queue[0]); } catch {} // первый результат греем сразу: старт почти мгновенный
      $('resultsTitle').textContent = 'Нашлось';
      renderList(list, S.queue);
    }
  }
  async function runSearch() {
    const qRaw = $('searchInput').value.trim();
    if (!qRaw) { toast('Напиши что искать'); return; }
    const rid = ++searchSeq;
    searchCtl?.abort(); searchCtl = new AbortController();
    const cached = searchCache.get(qRaw);
    if (cached && Date.now() - cached.ts < 60000) {
      openSub('scrResults');
      renderSearchResult(cached.d, qRaw); // FIX RC-5: repeat → мгновенно из кеша
      return;
    }
    haptic('medium');
    pushSearchHistory(qRaw);
    const go = $('searchGo');
    $('goIc').hidden = true; const sp = document.createElement('div'); sp.className = 'spinner'; sp.id = 'goSpin'; go.appendChild(sp);
    openSub('scrResults');
    $('resultsTitle').textContent = 'Ищу трек…';
    const list = $('resultsList'), hint = $('resultsHint');
    list.innerHTML = SEARCH_ANIM(qRaw);
    hint.hidden = true;
    try {
      // FIX RC-5: жёсткий 5с таймаут + аборт при новом запросе (AbortSignal.any есть в WebView 116+)
      const sig = typeof AbortSignal.any === 'function' ? AbortSignal.any([searchCtl.signal, AbortSignal.timeout(5000)]) : searchCtl.signal;
      const d = await api(`/search?q=${encodeURIComponent(qRaw)}`, { signal: sig });
      if (rid !== searchSeq) return; // stale — юзер уже задал новый запрос
      renderSearchResult(d, qRaw);
      if (d.items?.length && !d.limit_reached) searchCache.set(qRaw, { ts: Date.now(), d });
    } catch (e) {
      if (e.name === 'AbortError' || e.name === 'TimeoutError') {
        if (rid === searchSeq) { $('resultsTitle').textContent = e.name === 'TimeoutError' ? 'Поиск не ответил за 5с' : 'Не вышло';
          list.innerHTML = ''; hint.hidden = false; hint.textContent = e.name === 'TimeoutError' ? 'Проверь сеть и попробуй ещё раз' : e.message; }
        return;
      }
      $('resultsTitle').textContent = 'Не вышло';
      list.innerHTML = ''; hint.hidden = false; hint.textContent = e.message;
    } finally {
      $('goSpin')?.remove(); $('goIc').hidden = false;
    }
  }

  // ── link: трек из видео (TikTok / YouTube / Instagram / X) ──
  let linkCtl = null;
  function openLink() {
    const sh = $('linkSheet');
    $('linkTitle').textContent = 'Вставь ссылку на видео';
    $('linkHint').textContent = 'TikTok, YouTube, Instagram, X — включу этот трек';
    $('linkInput').value = '';
    $('linkRes').innerHTML = '';
    $('linkErr').hidden = true;
    const btn = $('linkGo');
    btn.disabled = false; $('linkGoTxt').textContent = 'Найти трек';
    sh.hidden = false;
    requestAnimationFrame(() => sh.classList.add('open'));
    setTimeout(() => $('linkInput').focus(), 300);
    $('linkCancel').onclick = () => { sh.classList.remove('open'); setTimeout(() => sh.hidden = true, 220); };
    $('linkPaste').onclick = async () => {
      try { const t = await navigator.clipboard.readText(); if (t) { $('linkInput').value = t.trim(); haptic('light'); $('linkHint').textContent = 'Ссылку вставила, жми «Найти трек»'; $('linkGoTxt').textContent = 'Найти трек'; } }
      catch { $('linkHint').textContent = 'Буфер закрыт — вставь ссылку вручную'; }
    };
    $('linkGo').onclick = safe(linkSearch);
    $('linkInput').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); linkSearch(); } };
  }
  // клиентский резолв TikTok: телефон юзера с резидентным IP — серверный egress закрыт антиботом
  async function clientResolve(u) {
    const cands = [];
    try {
      const r = await fetch(`https://www.tikwm.com/api/?url=${encodeURIComponent(u)}&hd=0`, { signal: AbortSignal.timeout(12000) });
      if (r.ok) { const j = await r.json(); if (j.code === 0 && j.data) { const m = (j.data.music_info || {}).title || j.data.title || j.data.desc; if (m) cands.push(m); } }
    } catch {}
    try {
      const r = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(u)}`, { signal: AbortSignal.timeout(9000) });
      if (r.ok) { const j = await r.json(); if (j.title) cands.push(j.title); }
    } catch {}
    for (const c of cands) {
      const s = String(c).replace(/^original sound\s*-\s*/i, '').trim();
      if (s && s.length >= 3) return s.slice(0, 120);
    }
    return null;
  }
  async function linkSearch() {
    const u = $('linkInput').value.trim();
    if (!/^https?:\/\//i.test(u)) { $('linkErr').textContent = 'Это не ссылка — вставь адрес видео'; $('linkErr').hidden = false; return; }
    const btn = $('linkGo');
    btn.disabled = true; btn.classList.add('busy'); $('linkGoTxt').textContent = 'Читаю ссылку…';
    $('linkErr').hidden = true; $('linkRes').innerHTML = '';
    linkCtl?.abort(); linkCtl = new AbortController();
    try {
      let d = await api('/link', { method: 'POST', body: { url: u }, signal: linkCtl.signal });
      if (d.needClient) {
        $('linkGoTxt').textContent = 'Слушаю видео…';
        const q = await clientResolve(u);
        if (!q) { $('linkErr').textContent = 'В этом видео не нашлась музыка — попробуй другую ссылку'; $('linkErr').hidden = false; btn.disabled = false; btn.classList.remove('busy'); $('linkGoTxt').textContent = 'Найти трек'; return; }
        d = await api('/link', { method: 'POST', body: { url: u, q }, signal: linkCtl.signal });
      }
      if (d.limit_reached) { $('linkSheet').classList.remove('open'); setTimeout(() => $('linkSheet').hidden = true, 200); $('limitSheet').hidden = false; return; }
      S.used = d.quota?.used ?? S.used;
      const items = d.items || [];
      if (!items.length) {
        $('linkErr').textContent = 'В этом видео не нашлась музыка — попробуй другую ссылку';
        $('linkErr').hidden = false;
        btn.disabled = false; btn.classList.remove('busy'); $('linkGoTxt').textContent = 'Найти трек';
        return;
      }
      btn.disabled = false; btn.classList.remove('busy'); $('linkGoTxt').textContent = 'Найти трек';
      renderLinkResult(items, d.video);
    } catch (e) {
      if (e.name === 'AbortError') return;
      $('linkErr').textContent = e.message || 'Не вышло, попробуй другую ссылку';
      $('linkErr').hidden = false;
      btn.disabled = false; btn.classList.remove('busy'); $('linkGoTxt').textContent = 'Найти трек';
    }
  }
  function renderLinkResult(items, video) {
    const w = $('linkRes');
    const top = items[0];
    S.queue = items; S.qIndex = 0;
    w.innerHTML = `
      <div class="linkcard glass">
        ${top.cover ? `<img src="${esc(top.cover)}" alt="" loading="lazy">` : ''}
        <div class="lcinfo"><p class="ttitle">${esc(top.title)}</p><p class="tartist">${esc(top.artist)}</p>
        <p class="lcsrc">Из видео${video && video.author ? ' · ' + esc(video.author) : ''}</p></div>
        <button class="btn-primary lcplay" id="linkPlay">Слушать</button>
      </div>
      ${items.length > 1 ? '<p class="lcalt">Похоже, что это</p>' : ''}
      <div class="list" id="linkAlt" style="padding:0"></div>`;
    const closeSheet = () => { const sh = $('linkSheet'); sh.classList.remove('open'); setTimeout(() => sh.hidden = true, 220); };
    $('linkPlay').onclick = safe(() => { closeSheet(); playFromList(top); });
    const alt = $('linkAlt');
    if (alt && items.length > 1) {
      renderList(alt, items.slice(1, 5), { menu: false });
      [...alt.children].forEach((row, i) => row.onclick = () => { const t = items[1 + i]; if (t) { closeSheet(); playFromList(t); } });
    }
    haptic('medium');
  }

  // ── mood pad ──
  (function moodPad() {
    const zone = $('padZone'), orb = $('padOrb');
    let drag = false;
    const setPos = (x, y) => {
      S.moodPos = [Math.max(.06, Math.min(.94, x)), Math.max(.06, Math.min(.94, y))];
      orb.style.left = S.moodPos[0] * 100 + '%';
      orb.style.top = S.moodPos[1] * 100 + '%';
    };
    const fromEvent = (e) => {
      const r = zone.getBoundingClientRect();
      setPos((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    };
    zone.addEventListener('pointerdown', (e) => { drag = true; zone.setPointerCapture(e.pointerId); fromEvent(e); orb.style.transition = 'none'; });
    zone.addEventListener('pointermove', (e) => { if (drag) fromEvent(e); });
    zone.addEventListener('pointerup', () => { drag = false; orb.style.transition = 'transform .25s ease'; haptic('light'); });
    $('moodGo').onclick = safe(async () => {
      const [x, y] = S.moodPos;
      const key = (x < .5 ? 'calm' : 'dark') + '-' + (y < .5 ? 'slow' : 'fast');
      toast('Собираю волну…');
      try {
        const d = await api(`/mood?mood=${key}`);
        S.queue = d.items || [];
        if (!S.queue.length) { toast('Волну не собрал — попробуй другое настроение'); return; }
        openSub('scrResults');
        $('resultsTitle').textContent = 'Твоя волна';
        renderList($('resultsList'), S.queue);
      } catch (e) { toast(e.message); }
    });
  })();

  // ── audio graph (ONE context, ONE element) ──
  function ensureAudio() {
    if (S.ctx) return S.audioOk;
    try {
      window.__miraiCtxCount = (window.__miraiCtxCount || 0) + 1;
      S.ctx = new (window.AudioContext || window.webkitAudioContext)();
      S.gain = S.ctx.createGain();
      S.analyser = S.ctx.createAnalyser();
      S.analyser.fftSize = 256; S.analyser.smoothingTimeConstant = .78;
      S.comp = S.ctx.createDynamicsCompressor();
      S.bassNode = S.ctx.createBiquadFilter(); S.bassNode.type = 'lowshelf'; S.bassNode.frequency.value = 80;
      let head = null;
      try {
        head = S.ctx.createMediaElementSource(S.audio);
        S.audioOk = true;
      } catch { S.audioOk = false; }
      // 10-band chain
      let prev = head;
      for (const [k, f, type] of EQ_BANDS) {
        const bi = S.ctx.createBiquadFilter(); bi.type = type; bi.frequency.value = f; bi.Q.value = 1;
        if (prev) prev.connect(bi);
        S.eqNodes[k] = bi; prev = bi;
      }
      if (prev) prev.connect(S.bassNode);
      S.bassNode.connect(S.comp);
      S.comp.connect(S.gain);
      // mono splitter (post-gain path toggled)
      S.gain.connect(S.analyser);
      S.analyser.connect(S.ctx.destination);
      applyEq(); applyBass(); applyLoudnorm(); applyVolume();
    } catch (e) { logErr('audio: ' + e.message); S.audioOk = false; }
    return S.audioOk;
  }
  function applyEq() {
    const eq = S.settings.eq || EQ_PRESETS.flat;
    for (const [k] of EQ_BANDS) if (S.eqNodes[k]) S.eqNodes[k].gain.value = eq[k] || 0;
  }
  function applyBass() { if (S.bassNode) S.bassNode.gain.value = S.settings.bassBoost || 0; }
  function applyLoudnorm() { if (S.comp) { const on = !!S.settings.loudnorm; S.comp.threshold.value = on ? -24 : 0; S.comp.ratio.value = on ? 6 : 1; } }
  function applyMono() { if (!S.gain || !S.ctx) return; S.gain.disconnect(); S.gain.connect(S.analyser); if (S.settings.mono) { const sp = S.ctx.createChannelSplitter(2), mg = S.ctx.createGain(), mg2 = S.ctx.createGain(), mr = S.ctx.createChannelMerger(2); S.gain.connect(sp); sp.connect(mg, 0); sp.connect(mg2, 1); mg.gain.value = .5; mg2.gain.value = .5; mg.connect(mr, 0, 0); mg2.connect(mr, 0, 1); mr.connect(S.analyser); } else S.gain.connect(S.analyser); }
  function applyVolume() { S.audio.volume = S.settings.volume ?? .8; }
  function applySpeed() { try { S.audio.playbackRate = S.settings.speed || 1; S.audio.preservesPitch = true; } catch {} }

  // ── track resolution + playback ──
  async function openTrackById(id, cinema) {
    const w = takeWarm(id);
    if (w) { await openTrack(w.track, false, w.stream, cinema !== false); return; }
    try {
      const d = await api(`/track?id=${encodeURIComponent(id)}`);
      if (d && d.unavailable) { toast('Полная версия этого трека недоступна'); return; }
      await openTrack(d.track, false, d.stream, cinema !== false);
    } catch (e) { toast(e.message); }
  }
  function playFromList(t) {
    const i = S.queue.findIndex(x => x.id === t.id);
    S.qIndex = i >= 0 ? i : (S.queue.push(t), S.queue.length - 1);
    haptic('medium');
    openTrack(t, false);
  }
  async function openTrack(t, fromRun, streamUrl, cinema) {
    if (!t) return;
    if (t.unavailable) { toast('Полная версия этого трека недоступна'); return; }
    // кинематографичный вход: обложка всплывает из глубины, заголовок и кнопки выезжают каскадом
    const trkEl = $('track');
    trkEl.classList.remove('cinema');
    if (cinema !== false) { void trkEl.offsetWidth; trkEl.classList.add('cinema'); clearTimeout(S._cinT); S._cinT = setTimeout(() => trkEl.classList.remove('cinema'), 1900); }
    const rid = ++S.reqId; // invalidate in-flight stream/lyrics of the previous track
    // FIX RC-1: фиксируем «нужен ли старт» ДО присвоения S.cur. Старый гейт (!S.playing || S.cur !== t)
    // всегда был false при свитче во время игры (S.cur уже перезаписан) → startRun не звался
    // и старое аудио продолжало играть под новым UI (ghost audio).
    const needRestart = !S.playing || S.cur?.id !== t.id;
    S.cur = t;
    $('tTitle').textContent = t.title || '—';
    $('tArtist').textContent = (t.artist || '—') + (t.preview ? ' · превью 30 с' : '');
    $('tMeta').textContent = [t.genre, t.dur ? fmt(t.dur) : '', t.preview30 ? 'фрагмент 30 с' : 'полный трек'].filter(Boolean).join(' · ');
    const img = $('tCover'), ph = document.querySelector('.tcoverbox .ph-fill');
    initDial();
    try { $('tBlurImg').src = t.cover ? coverUrl(t, 320) : ''; } catch {}
    paintDeck();
    paintHalo('#8e8e96'); // нейтральный ореол до прихода палитры обложки
    // честная история загрузки: сначала нейтральное место, только после load — реальная обложка
    img.hidden = true;
    if (ph) ph.style.display = 'grid';
    setCoverImg(img, t, 640);
    $('pFav').classList.remove('faved');
    $('pFav2') && $('pFav2').classList.remove('faved');
    paintMini(t);
    // per-user обложка: локальная поверх сетевой (плеер + фон-блюр)
    applyLocalCover(img, t.id || '', () => { try { $('tBlurImg').src = img.src; } catch {} });
    $('lTitle').textContent = t.title || '—';
    $('lArtist').textContent = t.artist || '—';
    const lc = $('lCover');
    if (lc) { if (t.cover) { lc.onerror = () => { lc.hidden = true; }; lc.src = t.cover; lc.hidden = false; } else lc.hidden = true; }
    $('track').hidden = false; $('track').classList.add('open');
    S.trackOpen = true;
    // шторка/медиасессия: метаданные текущего трека сразу (а не чужой трек из прошлой сессии)
    try {
      if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({ title: t.title || 'Miras', artist: t.artist || '', album: 'Miras', artwork: t.cover ? [{ src: t.cover, sizes: '480x480', type: 'image/jpeg' }] : [] });
        navigator.mediaSession.playbackState = 'paused';
      }
    } catch {}
    const tN = $('tNotice'); if (tN) tN.hidden = true;
    // островок остаётся видимым поверх плеера (как на макете)
    $('trackSnap').scrollTop = 0;
    requestAnimationFrame(() => { measureBar(); paintProgress(true); });
    tg?.BackButton?.show(); tg?.BackButton?.onClick(closeTrack);
    // все кнопки плеера видны сразу, без кнопки «Запустить»
    $('tControls').classList.add('show');
    syncTransport();
    syncPlayIcon(!S.audio.paused && S.playing && S.cur === t);
    $('tPeek').hidden = true;
    loadLyrics(t);
    $('tBloom').style.background = 'transparent';
    paintHalo('#8e8e96'); // фон = обои юзера или чёрный; обложка ничего не перекрашивает
    startProgLoop();
    // resume position hint: параллельно, старт трека не ждёт его дольше 300мс
    const posP = api(`/progress-get?id=${encodeURIComponent(t.id)}`).catch(() => ({ sec: 0 }));
    if (needRestart) await startRun(posP);
  }
  function hardResetAudio() {
    try { S.audio.pause(); } catch {}
    try { S.audio.removeAttribute('src'); S.audio.load(); } catch {}
    clearTimeout(S.stallTimer);
  }
  function syncPlayIcon(playing) {
    const btn = $('pPlay');
    const was = btn.classList.contains('playing');
    btn.classList.toggle('playing', !!playing);
    // зеркала: страница текста + мини-плеер островка
    const p2 = $('pPlay2'); if (p2.id) p2.classList.toggle('playing', !!playing);
    const mp = $('miniPlay'); if (mp.id) mp.classList.toggle('playing', !!playing);
    const trk = document.getElementById('track');
    if (trk) trk.classList.toggle('paused', !playing);
    if (was !== !!playing) { // мягкая пружина при смене состояния
      btn.classList.remove('morph'); void btn.offsetWidth; btn.classList.add('morph');
    }
  }
  function page2Visible() {
    const p2 = $('tpage2'), r = $('trackSnap').getBoundingClientRect();
    return Math.min(1, Math.max(0, (r.right - p2.getBoundingClientRect().left) / r.width)) > .5;
  }
  // §1.2: состояние загрузки на кнопке play — спиннер вместо иконки
  function setPlayLoading(on) {
    const ids = ['pPlay', 'pPlay2'];
    for (const id of ids) { const b = $(id); if (b?.id) b.classList.toggle('loading', !!on); }
    const mp = $('miniPlay'); if (mp?.id) mp.classList.toggle('loading', !!on);
    if (on) {
      $('pPlay')?.classList.remove('playing');
      $('pPlay2')?.classList.remove('playing');
      $('miniPlay')?.classList.remove('playing');
    }
  }
  function armPlayWatchdog(t, rid) {
    clearTimeout(S._playWd);
    S._playWd = setTimeout(() => {
      if (S.state !== 'loading' || S.cur?.id !== t.id || rid !== S.reqId) return;
      setState('error'); setPlayLoading(false); syncPlayIcon(false); S.playing = false;
      tNote('Источник не отвечает за 12 с — нажми ▶ чтобы повторить');
      try { logErr('play watchdog 12s: ' + t.id); } catch {}
    }, 12000);
  }
  async function startRun(posP) {
    const rid = ++S.reqId;
    const t0 = S.cur; if (!t0) return;
    S._startAt = performance.now();
    setPlayLoading(true); // §1.2: честный индикатор загрузки вместо ложной pause
    S.retried = false; S.endFired = false; S._unlocking = false;
    S._alt = 0;
    S._tm = { tap: S._tmTap || performance.now(), handler: performance.now(), id: t0.id };
    ensureAudio();
    try { if (S.ctx?.state === 'suspended') S.ctx.resume().catch(() => {}); } catch {} // без await — жест не теряем
    setState('loading');
    armPlayWatchdog(S.cur, S.reqId);
    syncPlayIcon(false); // §1.2: pause-глиф НЕ рисуем до фактического звука; его включит audio 'playing'
    // ⚡ быстрый путь: начало этого трека уже прогружено в S.audio после поиска —
    // пропускаем hardReset/unlock/fetch, звук стартует из готового буфера.
    // Если preload ещё в полёте (readyState<2) — НЕ сбрасываем его: тот же запрос
    // догрузится, двойной fetch и потеря буфера не возникают.
    const wd0 = S._warm && S._warm.get(t0.id);
    // токен в url живёт 6ч — сравнивать точный url нельзя: каждый /track минтит новый s=.
    // Достаточно совпадения id прогруженного трека и готового буфера.
    const preSame = !!(wd0 && wd0.d && S._preId === t0.id && S._preUrl && !S.audio.error && S.audio.paused && (S.audio.src || '').includes('id='));
    const fastStart = !!(preSame && S.audio.readyState >= 2);
    const fastPending = !!(preSame && !fastStart);
    let url = null;
    if (fastStart || fastPending) {
      S.cur = wd0.d.track || t0;
      url = S._preUrl; // элемент уже несёт этот src
      S._tm.srcSet = performance.now();
    } else {
      hardResetAudio();
      // сохраняем user-gesture: синхронный play() до любых await
      if (!S._unlocked) {
        S._unlocking = true; // стаб разблокировки: его ended не считается концом трека
        try { S.audio.src = UNLOCK_WAV; const p0 = S.audio.play(); S._unlocked = true; if (p0?.catch) p0.catch(() => {}); } catch {}
      }
      // stream url: offline cache first
      const cached = await cacheMatch(t0.id);
      if (cached) { url = await blobUrlFor(t0.id); }
      else {
        const w = takeWarm(t0.id);
        if (w) { S.cur = w.track; url = w.stream; }
      }
    }
    if (!fastStart && !url) {
      S.trackCtl?.abort(); S.trackCtl = new AbortController();
      const qk = S.settings.quality && S.settings.quality !== 'high' ? `&q=${encodeURIComponent(S.settings.quality)}` : '';
      let d = await api(`/track?id=${encodeURIComponent(t0.id)}${qk}`, { signal: S.trackCtl.signal }).catch(() => null);
      if (rid !== S.reqId) return;
      if (!d || (!d.stream && !d.unavailable)) { // один быстрый повтор резолва
        await new Promise(r => setTimeout(r, 400)); if (rid !== S.reqId) return;
        d = await api(`/track?id=${encodeURIComponent(t0.id)}${qk}&r=${Date.now() % 1e6}`, { signal: S.trackCtl.signal }).catch(() => null);
        if (rid !== S.reqId) return;
      } // superseded by a newer play request
      if (!d || !d.stream) { if (d && d.unavailable) { tNote('Полная версия этого трека недоступна'); setState('idle'); setPlayLoading(false); } else { tNote('Трек не нашёлся, попробуй другой'); setState('error'); setPlayLoading(false); } return; }
      S.cur = d.track; url = d.stream;
      if (d.track.preview !== undefined) { $('tArtist').textContent = (d.track.artist || '—') + (d.track.preview ? ' · превью 30 с' : ''); $('tMeta').textContent = [d.track.genre, d.track.dur ? fmt(d.track.dur) : '', d.track.preview ? 'фрагмент 30 с' : 'полный трек'].filter(Boolean).join(' · '); }
    }
    if (rid !== S.reqId) return;
    S.curStreamUrl = url;
    S._unlocking = false; // дальше идёт настоящий источник
    S._preId = null; S._preUrl = null; // прогрузка потрачена — дальше обычный поток
    if (!fastStart && !fastPending) S.audio.src = url;
    S._tm.srcSet = S._tm.srcSet || performance.now();
    if (posP) {
      const pos = await Promise.race([posP, new Promise(r => setTimeout(() => r({ sec: 0 }), 300))]);
      if (rid !== S.reqId) return;
      S.resumeSec = pos.sec || 0;
    }
    if (S.resumeSec > 5 && S.resumeSec < (t0.dur || 1e9) - 10) { try { S.audio.currentTime = S.resumeSec; } catch {} }
    applyVolume(); applySpeed();
    setState('buffering');
    S._tm.playCalled = performance.now();
    clearTimeout(S._wdT);
    const wdTick = () => { // единый страж старта: буферизация ждётся, media-ошибка → чейн ретраев
      if (rid !== S.reqId) return;
      if (S.audio.currentTime > 0.05 || S.state === 'error' || S.state === 'paused') return;
      // качается: ждём, но не дольше 4.5с без единого сэмпла — иначе зависший прокси висел вечно
      const stuck = performance.now() - (S._tm.playCalled || 0) > 4500 && S.audio.readyState < 3;
      if (!S.audio.error && !stuck) { S._wdT = setTimeout(wdTick, 1000); return; }
      const alt = (S._alt || 0) + 1; S._alt = alt;
      const sep = url.includes('?') ? '&' : '?';
      if (alt === 1) {
        // канал №2: для Audius — через прокси (если прямой redirect не пошёл), для SC — альтернативная рендиция
        const patch = t0.id.startsWith('au_') ? `${sep}px=1&r=${rid}` : `${sep}alt=1&r=${rid}`;
        S.audio.src = `${url}${patch}`;
        S._tm.playCalled = performance.now();
        S.audio.play().catch(() => {});
        S._wdT = setTimeout(wdTick, 1000);
        return;
      }
      if (alt === 2) {
        // канал №3: свежий resolve (метка unavailable / новый стрим)
        api(`/track?id=${encodeURIComponent(t0.id)}&r=${Date.now() % 1e6}`).then((d) => {
          if (rid !== S.reqId) return;
          if (d && d.unavailable) { tNote('Полная версия этого трека недоступна'); setState('idle'); setPlayLoading(false); syncPlayIcon(false); S.playing = false; paintProgress(true); return; }
          if (d && d.stream) { url = d.stream; S.curStreamUrl = url; }
          hardResetAudio();
          if (t0.id.startsWith('sc_')) url += (url.includes('?') ? '&' : '?') + 'alt=2'; // сервер: пропустить SC, взять запасной источник
          S.audio.src = url;
          S._tm.playCalled = performance.now();
          S.audio.play().catch(() => {});
          S._wdT = setTimeout(wdTick, 1600);
        }).catch(() => { S._wdT = setTimeout(wdTick, 1600); });
        return;
      }
      if (S._arFor !== t0.id) { S._arFor = t0.id; S._arN = 0; }
      if ((S._arN || 0) < 1 && S.cur?.id === t0.id) { S._arN = 1; try { startRun(); } catch {} return; } // тихий авто-повтор
      tNote('Не удалось начать воспроизведение — нажми ▶ ещё раз');
      setState('error'); setPlayLoading(false); syncPlayIcon(false); S.playing = false;
      S._tm.fail = true; sendTiming();
    };
    S._wdT = setTimeout(wdTick, 1600);
    try { await S.audio.play(); } catch (e) {
      if (rid !== S.reqId) return;
      if (S.audio.error) { // media-ошибка (мёртвый src): НЕ ставим paused — это убивало wdTick-чейн и заметку
        setState('buffering');
        clearTimeout(S._wdT);
        S._wdT = setTimeout(wdTick, 700);
        return;
      }
      setState('paused'); syncPlayIcon(false); return;
    }
    if (rid !== S.reqId) return;
    // звук может резолвнуться без реального старта — pause-глиф включит 'playing'; здесь только буферизация
    S.playing = true;
    try { window.dispatchEvent(new CustomEvent('mirai-play-state', { detail: { playing: true } })); window.__lyrRafOn && window.__lyrRafOn(); } catch {}
    S.listenAcc = 0;
    if (S.audio.currentTime > 0.05) { setState('playing'); } else { setState('buffering'); }
    api('/play', { method: 'POST', body: { track: t0, listenSec: 0 } }).catch(() => {});
    // ⚡ прогрев next-2 очереди во время игры: к тапу «дальше» resolve+edge-чанк уже горячие
    try { (window.requestIdleCallback || ((f) => setTimeout(f, 80)))(() => { const i = S.queue.findIndex(x => x.id === t0.id); [1, 2].forEach(k => { const nx = S.queue[i + k]; if (nx && !S._warm.has(nx.id)) setTimeout(() => warmTrack(nx), k * 1500); }); }); } catch {}
    startProgTimer();
    // entrance animation
    const box = $('tCoverBox');
    box.style.transition = 'none'; box.style.transform = 'scale(1.04)';
    requestAnimationFrame(() => { box.style.transition = 'transform .7s cubic-bezier(.22,1,.36,1)'; box.style.transform = 'scale(1)'; });
    $('tBloom').style.opacity = '.5';
    setTimeout(() => { $('tBloom').style.opacity = '0'; }, 700);
    $('tControls').classList.add('show');
    mediaSession(t0);
    startProgLoop();
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: t0.title, artist: t0.artist, album: 'Miras', artwork: t0.cover ? [{ src: t0.cover, sizes: '480x480', type: 'image/jpeg' }] : [] });
    }
    // stalled watchdog: 12s without progress → retry or skip
    clearTimeout(S.stallTimer);
    S.stallTimer = setTimeout(async () => {
      if (rid !== S.reqId || !S.playing) return;
      if (S.audio.paused) return;
      const t = S.audio.currentTime;
      await new Promise(r => setTimeout(r, 3000));
      if (rid !== S.reqId || !S.playing || S.audio.currentTime !== t) return;
      // воспроизведение застряло на одном месте: перезагружаем стрим в альтернативном канале
      const u0 = S.curStreamUrl || '';
      if (!u0) return;
      const sep = u0.includes('?') ? '&' : '?';
      S.audio.src = (S.cur?.id || '').startsWith('au_') ? `${u0}${sep}px=1&r=${rid}` : `${u0}${sep}alt=1&r=${rid}`;
      S.audio.play().catch(() => {});
    }, 12000);
  }
  // preload next queue item when current passes 70%
  S._nextWarmed = null;
  function warmNextOnce() {
    if (!S.playing || !S.queue.length) return;
    const nxt = S.queue[S.qIndex + 1] || (S.repeat === 'all' ? S.queue[0] : null);
    if (!nxt || S._nextWarmed === nxt.id) return;
    const dur = S.audio.duration || 0, pos = S.audio.currentTime || 0;
    if (dur && pos >= dur * 0.7) { S._nextWarmed = nxt.id; warmTrack(nxt); }
  }
  function closeTrack() {
    $('track').classList.remove('open');
    S.trackOpen = false;
    stopProgLoop();
    setTimeout(() => { $('track').hidden = true; }, 260);
    tg?.BackButton?.hide();
    barShow();
    saveProgress();
    refreshHomeHistory();
  }
  document.querySelectorAll('[data-trackback]').forEach(b => b.onclick = () => { haptic('light'); closeTrack(); });

  // transport
  $('pPlay').onclick = safe(async () => {
    haptic('medium');
    if (!S.cur) return;
    if (!S.playing && S.state !== 'paused') {
      // §1.3: повторное нажатие во время загрузки того же трека не создаёт дубли-запросы
      if (S.state === 'loading' && S.cur && performance.now() - (S._startAt || 0) < 4000) return;
      startRun(); return;
    }
    if (S.audio.paused) {
      ensureAudio();
      S._tm = { tap: performance.now(), handler: performance.now(), id: S.cur?.id || '', resume: 1 };
      // §1.2: мгновенный флип только когда звук уже забуферизован (resume < 100мс); иначе честный спиннер
      if (S.audio.readyState >= 3 && S.audio.currentTime > 0.05) syncPlayIcon(true);
      else { syncPlayIcon(false); setPlayLoading(true); }
      try { if (S.ctx?.state === 'suspended') S.ctx.resume().catch(() => {}); } catch {}
      setState('buffering');
      try { await S.audio.play(); } catch { syncPlayIcon(false); setPlayLoading(false); startRun(); return; }
      S.playing = true; try { window.dispatchEvent(new CustomEvent('mirai-play-state', { detail: { playing: true } })); window.__lyrRafOn && window.__lyrRafOn(); } catch {} if (S.audio.currentTime > 0.05) setState('playing');
      clearTimeout(S._wdT);
      S._wdT = setTimeout(() => { if (S.audio.currentTime <= 0.05 && S.state !== 'error' && S.trackOpen) { setPlayLoading(false); syncPlayIcon(false); setState('paused'); } }, 2500);
      if (S.audio.currentTime > 0.05) setPlayLoading(false);
        startProgTimer();
    } else {
      S.audio.pause(); S.playing = false; try { window.dispatchEvent(new CustomEvent('mirai-play-state', { detail: { playing: false } })); } catch {} setState('paused');
      syncPlayIcon(false); saveProgress(); clearInterval(S.progTimer);
    }
  });
  $('pPrev').onclick = safe(() => step(-1));
  $('pNext').onclick = safe(() => step(1));
  function syncTransport() {
    const sh = $('chipShuffle'), rp = $('pRepeat');
    if (!sh || !rp) return;
    sh.classList.toggle('on', !!S.shuffle);
    rp.classList.toggle('on', S.repeat !== 'off');
    rp.dataset.mode = S.repeat;
    const one = rp.querySelector('.rep1');
    if (one) one.hidden = S.repeat !== 'one';
    // зеркала: главные кнопки транспорта + страница текста
    const psh = $('pShuffle'); if (psh.id) psh.classList.toggle('on', !!S.shuffle);
    const psh2 = $('pShuffle2'); if (psh2.id) psh2.classList.toggle('on', !!S.shuffle);
    const prp2 = $('pRepeat2'); if (prp2.id) { prp2.classList.toggle('on', S.repeat !== 'off'); prp2.dataset.mode = S.repeat; }
    try { localStorage.setItem('mirai_transport', JSON.stringify({ shuffle: !!S.shuffle, repeat: S.repeat })); } catch {}
  }
  (function restoreTransport() { try { const v = JSON.parse(localStorage.getItem('mirai_transport') || '{}'); S.shuffle = !!v.shuffle; S.repeat = v.repeat === 'one' ? 'one' : v.repeat === 'all' ? 'all' : 'off'; } catch {} })();
  $('pRepeat').onclick = () => { S.repeat = S.repeat === 'off' ? 'all' : S.repeat === 'all' ? 'one' : 'off'; syncTransport(); syncActLoop(); haptic('light'); };
  $('pFav').onclick = () => { if (S.cur) { toggleFav(S.cur); favBurst(); } };
  function favBurst() { const b = $('pFav'); b.classList.remove('burst'); void b.offsetWidth; b.classList.add('burst'); }
  $('pDL').onclick = safe(async () => {
    const t = S.cur; if (!t) return;
    const b = $('pDL');
    haptic('light');
    b.classList.add('busy');
    toast('Отправляем в чат…');
    try {
      await api('/sendtrack', { method: 'POST', body: { id: t.id } });
      b.classList.remove('busy');
      toast('Трек отправлен в чат'); haptic('success');
      const open = document.createElement('button');
      open.textContent = 'Открыть чат';
      open.className = 'toastbtn';
      open.onclick = () => { tg?.openTelegramLink?.(BOT_LINK); };
      $('toast').appendChild(open);
      setTimeout(() => open.remove(), 2400);
    } catch (e) {
      b.classList.remove('busy');
      toast(e.message || 'Не вышло отправить');
    }
  });
  $('chipShuffle').onclick = () => { S.shuffle = !S.shuffle; if (S.shuffle && S.queue.length > 1) { for (let i = S.queue.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [S.queue[i], S.queue[j]] = [S.queue[j], S.queue[i]]; } } $('chipShuffle').classList.toggle('on', S.shuffle); haptic('light'); };
  $('chipOffline').onclick = () => { if (S.cur) saveOffline(S.cur); };
  $('tMenu').onclick = () => { if (S.cur) trackMenu(S.cur); };

  // табы на странице плеера: Текст / Похожие / Об альбоме — только реальные данные
  document.querySelectorAll('[data-ttab]').forEach(b => b.onclick = safe(() => {
    const kind = b.dataset.ttab;
    document.querySelectorAll('[data-ttab]').forEach(x => x.classList.toggle('active', x === b));
    haptic('light');
    if (kind === 'text') { const pk = $('tPeek'); pk.hidden = false; }
    if (kind === 'similar') {
      openSub('scrResults'); $('resultsTitle').textContent = 'Похожие';
      const list = $('resultsList'), hint = $('resultsHint');
      list.innerHTML = '<div class="skel"></div>'.repeat(3); hint.hidden = true;
      api('/charts?tab=world').then(d => {
        list.innerHTML = '';
        (d.items || []).forEach((t, i) => list.appendChild(trackRow(t, i, { menu: false })));
        if (!(d.items || []).length) { hint.hidden = false; hint.textContent = 'Пока не нашлось похожих'; }
      }).catch(() => { list.innerHTML = '<p class="hint">Не загрузилось, попробуй ещё раз</p>'; });
    }
    if (kind === 'about') {
      const t = S.cur; if (!t) return;
      $('aboutTitle').textContent = 'О треке';
      const rows = [['Исполнитель', t.artist], ['Жанр', t.genre], ['Длительность', t.dur ? fmt(t.dur) : ''], ['Версия', (t.full === false && t.preview30) ? 'фрагмент 30 с' : 'полный трек']].filter(r => r[1]);
      $('aboutBody').innerHTML = rows.map(r => `<div class="arow"><span>${esc(r[0])}</span><b>${esc(String(r[1]))}</b></div>`).join('');
      const sh = $('aboutSheet'); sh.hidden = false; requestAnimationFrame(() => sh.classList.add('open'));
    }
  }));
  $('aboutClose').onclick = () => { const sh = $('aboutSheet'); sh.classList.remove('open'); setTimeout(() => { sh.hidden = true; }, 220); };
  // Очередь — реальный текущий список
  $('chipQueue').onclick = () => {
    openSub('scrResults'); $('resultsTitle').textContent = 'Очередь';
    const list = $('resultsList'), hint = $('resultsHint');
    hint.hidden = true; list.innerHTML = '';
    const q = S.queue || [];
    q.forEach((t, i) => list.appendChild(trackRow(t, i, { menu: false })));
    if (!q.length) { hint.hidden = false; hint.textContent = 'Очередь пуста'; }
  };

  // ── нижний островок: вкладки уже в .tabbtn; мини-плеер ──
  function paintMini(t) {
    if (!t) return;
    try { window.MirasBar && window.MirasBar.player(); } catch {}
    const _mt = document.getElementById('miniTitle'), _ma = document.getElementById('miniArtist');
    if (_mt) { _mt.style.transition = 'none'; _mt.style.opacity = '0'; _mt.style.transform = 'translateY(3px)'; void _mt.offsetWidth; _mt.style.transition = 'opacity .22s, transform .22s'; _mt.style.opacity = '1'; _mt.style.transform = 'none'; }
    if (_ma) { _ma.style.transition = 'none'; _ma.style.opacity = '0'; _ma.style.transform = 'translateY(3px)'; void _ma.offsetWidth; _ma.style.transition = 'opacity .22s, transform .22s'; _ma.style.opacity = '1'; _ma.style.transform = 'none'; }
    $('miniTitle').textContent = t.title || 'Miras';
    $('miniArtist').textContent = t.artist || '';
    const mi = $('miniImg');
    if (mi) {
      const tid = t.id || '';
      if (t.cover) {
        mi.dataset.for = tid; mi.hidden = false;
        mi.onerror = () => {
          if (mi.dataset.for !== tid) return;
          if (!mi.dataset.retry) { mi.dataset.retry = '1'; mi.src = `/api/cover/${encodeURIComponent(tid)}?s=96`; }
          else { mi.onerror = null; mi.hidden = true; }
        };
        mi.src = coverUrl(t, 96);
      }
      else { mi.onerror = null; mi.removeAttribute('src'); mi.hidden = true; }
      // per-user обложка (локальная) имеет приоритет
      applyLocalCover(mi, tid, () => { mi.hidden = false; });
    }
    $('islandMini').dataset.has = '1';
  }
  $('islandMini').onclick = () => { if (S.cur && !S.trackOpen) { haptic('light'); openTrack(S.cur, false); } };
  $('miniPlay').onclick = (e) => { e.stopPropagation(); if (!S.cur) { surprise(); return; } $('pPlay').click(); };

  // зеркала транспорта на странице текста и в островке
  $('pShuffle').onclick = () => $('chipShuffle').click();
  [['pPlay2', 'pPlay'], ['pPrev2', 'pPrev'], ['pNext2', 'pNext'], ['pRepeat2', 'pRepeat'], ['pShuffle2', 'pShuffle']].forEach(([a, b]) => {
    const A = $(a), B = $(b);
    if (A && B) A.onclick = (e) => { e.preventDefault(); B.click(); };
  });
  $('pFav2').onclick = () => { if (S.cur) { toggleFav(S.cur); const b = $('pFav2'); b.classList.remove('burst'); void b.offsetWidth; b.classList.add('burst'); } };

  // ── режимы страницы текста: Строки / Созвездия / Рукопись / Пластинка ──
  const LMODES = ['lines', 'const', 'script', 'vinyl'];
  function setLMode(m, save) {
    if (!LMODES.includes(m)) m = 'lines';
    S._lmode = m;
    const page = $('tpage2');
    if (!page.id) return;
    page.dataset.mode = m;
    document.getElementById('track')?.classList.add('page2on');
    [...$('lyrTabs').children].forEach(b => b.classList.toggle('active', b.dataset.lmode === m));
    const scr = $('lyrScroll');
    scr.classList.toggle('script', m === 'script');
    const vwrap = $('vinylWrap');
    if (vwrap) vwrap.hidden = m !== 'vinyl';
    const csvg = $('constSvg');
    if (csvg) csvg.style.display = m === 'const' ? '' : 'none';
    // созвездия рисуются по позициям слов — это lyrDraw-режим движка
    if (m === 'const') { if ((S.settings.lyrDraw || 'verse') !== 'constellations') { S.settings.lyrDraw = 'constellations'; applyLyrStyle(); } }
    else if (S.settings.lyrDraw === 'constellations') { S.settings.lyrDraw = 'verse'; applyLyrStyle(); }
    const vi = $('vinylImg');
    if (vi && S.cur?.cover) { vi.src = coverUrl(S.cur, 320); vi.hidden = false; }
    if (save) { try { localStorage.setItem('miras_ltab', m); } catch {} }
  }
  [...$('lyrTabs').children].forEach(b => b.onclick = () => { haptic('light'); setLMode(b.dataset.lmode, true); });
  (function restoreLMode() { let m = 'lines'; try { m = localStorage.getItem('miras_ltab') || 'lines'; } catch {} setLMode(m, false); })();

  // «Слушать» на баннере чартов → список «Выбор Miras»
  $('bannerGo').onclick = () => { document.querySelector('#chartTabs [data-chart="tiktok"]')?.click(); haptic('light'); };
  $('bannerArrow').onclick = () => { document.querySelector('#chartTabs [data-chart="tiktok"]')?.click(); haptic('light'); };
  $('chartsAll').onclick = () => { document.querySelector('#chartTabs [data-chart="ru"]')?.click(); haptic('light'); };

  // четвёртое действие в меню трека — в плейлист
  $('actPl').onclick = safe(() => { const t = S._actTrack; if (!t) return; closeActSheet(); openPlPick(t); });
  $('actCover').onclick = safe(() => { const t = S._actTrack; if (!t) return; closeActSheet(); pickCover(t); });
  // ── action sheet: 3 действия, всё обратной связи — текст внутри окна ──
  $('actClose').onclick = closeActSheet;
  $('actSheet').addEventListener('click', (e) => { if (e.target === $('actSheet')) closeActSheet(); });
  $('actLoop').onclick = safe(async () => {
    S.repeat = S.repeat === 'off' ? 'all' : S.repeat === 'all' ? 'one' : 'off';
    syncTransport(); syncActLoop(); haptic('light');
  });
  $('actFav').onclick = safe(async () => {
    const t = S._actTrack || S.cur;
    if (!t) return;
    const b = $('actFav'); b.classList.add('pulse');
    setTimeout(() => b.classList.remove('pulse'), 480);
    const r = await toggleFav(t, true);
    if (r !== null) syncActFav(t, r);
  });
  $('actSend').onclick = safe(async () => {
    const t = S._actTrack || S.cur;
    if (!t || $('actSend').classList.contains('busy')) return;
    const b = $('actSend');
    b.classList.add('busy');
    const lbl = $('actSendLbl'); const old0 = lbl.textContent;
    lbl.textContent = 'Отправляю…';
    actStatus('Собираю полный трек и кидаю в чат…');
    try {
      await api('/sendtrack', { method: 'POST', body: { id: t.id } });
      actStatus('Готово, трек уже в чате 🖤');
      lbl.textContent = 'В чате';
      haptic('medium');
      setTimeout(() => { lbl.textContent = old0; }, 2000);
    } catch (e) {
      actStatus(e.message || 'Не получилось отправить', true);
      lbl.textContent = old0;
    }
    b.classList.remove('busy');
  });

  function onEnded() {
    if (S._unlocking || S.state !== 'playing') return; // ended от стаба разблокировки / вне воспроизведения — не конец трека
    S.endFired = true;
    if (S.repeat === 'one') { S.audio.currentTime = 0; S.audio.play().catch(() => {}); return; }
    saveProgress();
    const hasMore = S.repeat === 'all' || S.qIndex < S.queue.length - 1;
    if (hasMore) { step(1); return; }
    if (S.settings.autoplay !== false && S.queue.length && S.cur) { // autoplay similar
      api('/play', { method: 'POST', body: { track: S.cur, autoplay: true } }).catch(() => {});
    }
    S.playing = false; try { window.dispatchEvent(new CustomEvent('mirai-play-state', { detail: { playing: false } })); } catch {} setState('idle'); setPlayLoading(false);
    syncPlayIcon(false); clearInterval(S.progTimer);
    paintProgress(true);
  }
  S.audio.addEventListener('ended', onEnded);
  S.audio.addEventListener('timeupdate', () => { try { warmNextOnce(); } catch {} });
  S.audio.addEventListener('canplay', () => { if (S._tm && !S._tm.canplay) S._tm.canplay = performance.now(); });
  S.audio.addEventListener('playing', () => {
    if (S._tm && !S._tm.playing) { S._tm.playing = performance.now(); sendTiming(); }
    clearTimeout(S._wdT); // звук реально пошёл — страж не нужен
    if (S.playing) setState('playing');
    S._arN = 0; setPlayLoading(false); syncPlayIcon(true); // звук реально пошёл — только теперь pause
  });
  function sendTiming() {
    if (!S._tm || S._tm._sent) return;
    S._tm._sent = true;
    const m = {};
    for (const k of ['tap', 'handler', 'srcSet', 'playCalled', 'canplay', 'playing']) m[k] = S._tm[k] ? Math.round(S._tm[k] - S._tm.tap) : -1;
    m.total = m.playing >= 0 ? m.playing : -1;
    m.fail = !!S._tm.fail;
    api('/timing', { method: 'POST', body: { m, id: S._tm.id, alt: S._alt || 0, mode: S._tmMode || 'cold' } }).catch(() => {});
  }
  S.audio.addEventListener('waiting', () => { if (S.playing) setState('buffering'); });
  S.audio.addEventListener('playing', () => { if (S.playing) setState('playing'); });
  S.audio.addEventListener('loadedmetadata', () => paintProgress(true));
  S.audio.addEventListener('seeked', () => paintProgress(true));
  S.audio.addEventListener('timeupdate', () => {
    if (!S.audio.duration) return;
    const dd = audioDur();
    // ended fallback: near end by the LOCKED denominator and ended didn't fire
    if (!S.endFired && dd && dd - S.audio.currentTime <= 0.35 && S.audio.readyState >= 2 && !S._scrub) { onEnded(); return; }
    const xf = S.settings.crossfade || 0;
    if (xf > 0 && S.audio.duration && S.audio.duration - S.audio.currentTime < xf) {
      const k = Math.max(0, (S.audio.duration - S.audio.currentTime) / xf);
      if (S.gain) S.gain.gain.value = (S.settings.volume ?? .8) * k;
    } else if (S.gain) S.gain.gain.value = 1;
    S.listenAcc += 0.25;
    qaOverlay();
  });

  // ── progress: rAF-синк с зафиксированной длительностью (fMP4: duration растёт по мере буферизации) ──
  function audioDur() {
    const a = S.audio;
    const ad = a.duration && isFinite(a.duration) ? a.duration : 0;
    const td = S.cur ? (S.cur.dur || 0) : 0;
    if (ad > 0) {
      if (!td) return ad;
      if (Math.abs(ad - td) < 2) return ad;      // совпали — верим плееру
      if (ad >= td - 2) return ad;               // метаданные чуть врут
      return td;                                 // fMP4 доворачивается — берём полный размер
    }
    return td || ad;
  }
  // ── G4: аналоговый dial v2 (реф 415: 60 делений, дуга прогресса, чипы-иконки на дуге, светящаяся стрелка с противовесом) ──
  function initDial() {
    const svg = soft('tDial'); if (!svg || svg.dataset.init) return; svg.dataset.init = '1';
    const NS = 'http://www.w3.org/2000/svg';
    const ticks = $('dialTicks'), icons = $('dialIcons');
    const CX = 150, CY = 150, R = 104, RI = 120;
    const pt = (deg, r) => [CX + r * Math.sin(deg * Math.PI / 180), CY - r * Math.cos(deg * Math.PI / 180)];
    window._dialPt = pt;
    window._dialArcD = (a0, a1) => {
      const [x0, y0] = pt(a0, R), [x1, y1] = pt(a1, R);
      const large = (a1 - a0) > 180 ? 1 : 0;
      return `M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${R} ${R} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
    };
    for (let i = 0; i <= 60; i++) {
      const deg = -120 + i * 4, major = i % 5 === 0;
      const [x1, y1] = pt(deg, R), [x2, y2] = pt(deg, R + (major ? 12 : 6));
      const l = document.createElementNS(NS, 'line');
      l.setAttribute('x1', x1.toFixed(1)); l.setAttribute('y1', y1.toFixed(1));
      l.setAttribute('x2', x2.toFixed(1)); l.setAttribute('y2', y2.toFixed(1));
      l.setAttribute('class', 'tick' + (major ? ' major' : ''));
      ticks.appendChild(l);
    }
    const iconIds = ['i-heart', 'i-mood', 'i-shuffle', 'i-repeat', 'i-clock'];
    iconIds.forEach((id, i) => {
      const deg = -90 + i * 45;
      const [x, y] = pt(deg, RI);
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('class', 'dicon'); g.dataset.icon = id;
      g.innerHTML = `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="14" fill="rgba(7,20,51,.85)" stroke="rgba(255,255,255,.14)" stroke-width="1"/><svg x="${(x - 8).toFixed(1)}" y="${(y - 8).toFixed(1)}" width="16" height="16" viewBox="0 0 24 24" style="color:rgba(255,255,255,.62)"><use href="/icons.svg#${id}"/></svg>`;
      icons.appendChild(g);
    });
  }
  function updateDial(p, t, dur) {
    const hand = soft('dialHand'), dialSvg = soft('tDial'); if (!hand || !dialSvg || !dialSvg.dataset.init) return;
    if (!isFinite(p) || !isFinite(t) || !isFinite(dur)) return; // NaN-диал: рисуем только с числами
    const pc = Math.max(0, Math.min(1, p));
    const deg = -120 + pc * 240;
    hand.setAttribute('transform', `rotate(${deg.toFixed(2)} 150 150)`);
    const arc = $('dialArc');
    if (arc) arc.setAttribute('d', pc > 0.002 ? window._dialArcD(-120, deg) : '');
    $('dialCur').textContent = fmt(Math.min(t ?? 0, dur ?? 0));
    $('dialLeft').textContent = '−' + fmt(Math.max(0, (dur ?? 0) - (t ?? 0)));
  }
  function dialSeek(ev) {
    const svg = soft('tDial'); if (!svg) return; const r = svg.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + (150 / 168) * r.height;
    let ang = Math.atan2(ev.clientX - cx, cy - ev.clientY) * 180 / Math.PI;
    ang = Math.max(-120, Math.min(120, ang));
    const p = (ang + 120) / 240, dur = audioDur();
    if (dur) { S.audio.currentTime = p * dur; haptic('light'); paintSeekUI(p, dur, p * dur); }
  }
  // ── G4: halo (M4) + deck (M3) + blur-bg (M5) ──
  function paintDeck() {
    const L = soft('tDeckL'), R = soft('tDeckR'); if (!L || !R) return;
    const q = S.queue || [], i = S.qIndex ?? 0;
    const prev = i > 0 ? q[i - 1] : null, next = i < q.length - 1 ? q[i + 1] : null;
    const paint = (btn, tr) => {
      if (!tr) { btn.hidden = true; return; }
      btn.hidden = false;
      const cov = tr.cover || ''; btn.style.backgroundImage = cov ? `url("${cov}")` : 'none';
      btn.onclick = () => { if (typeof openTrackById === 'function') openTrackById(tr.id); else openTrack(tr); };
    };
    paint(L, prev); paint(R, next);
  }
  function paintHalo(color) {
    const h = soft('tHalo'); if (!h || !color) return;
    h.style.background = `radial-gradient(circle at 50% 45%, ${color}66, ${color}33 45%, transparent 70%)`;
  }
  function paintProgress(force) {
    if (S._scrub && !force) { tickLrc(S.audio.currentTime || 0); return; } // FIX RC-2: во время драга позицию рисует scrubPaint — rAF не перебивает превью реальной позицией
    const dur = audioDur();
    const t = S.audio.currentTime || 0;
    const p = dur ? Math.max(0, Math.min(1, t / dur)) : 0;
    window.__pDur = dur; window.__pT = t; // qa hook
    if (!window.__miraiAudio) { try { window.__miraiAudio = S.audio; } catch {} }
    if (force || S._lastP !== p) {
      S._lastP = p;
      paintSeekUI(p, dur, t);
    }
    tickLrc(t);
  }
  // единый отрисовщик позиции: fill через scaleX, кружок через translateX — только композитные свойства
  function paintSeekUI(p, dur, t) {
    const fill = $('pProgFill'), dot = $('pProgDot');
    if (fill) fill.style.transform = `scaleX(${p})`;
    if (dot) dot.style.transform = `translateX(${p * (S._barW || 1)}px) translateY(-50%) scale(var(--knobS,1))`;
    $('pCur').textContent = fmt(Math.min(t ?? 0, dur ?? 0));
    $('pDur').textContent = fmt(dur ?? 0);
    // зеркала на странице текста
    const lF = $('lProgFill'), lD = $('lProgDot');
    if (lF) lF.style.transform = `scaleX(${p})`;
    if (lD) lD.style.transform = `translateX(${p * (S._lbarW || 1)}px) translateY(-50%)`;
    const lc = $('lCur'), ld = $('lDur');
    if (lc) lc.textContent = fmt(Math.min(t ?? 0, dur ?? 0));
    if (ld) ld.textContent = fmt(dur ?? 0);
    updateDial(p, t, dur);
  }
  function measureBar() {
    const r = prog.getBoundingClientRect();
    S._barW = Math.max(1, r.width);
    const lb = document.getElementById('lProgBar');
    S._lbarW = lb ? Math.max(1, lb.getBoundingClientRect().width) : S._barW;
  }
  function startProgLoop() {
    if (S._progRaf) return;
    const loop = () => {
      if (!S.trackOpen) { S._progRaf = 0; return; }
      paintProgress();
      S._progRaf = requestAnimationFrame(loop);
    };
    S._progRaf = requestAnimationFrame(loop);
  }
  function stopProgLoop() { if (S._progRaf) { cancelAnimationFrame(S._progRaf); S._progRaf = 0; } }

  // ── scrub: тап по полоске → плавный переход; перетаскивание за кружок → точная перемотка ──
  const prog = $('progBar');
  const scrub = { on: false, fromKnob: false, last: 0 };
  const scrubPos = (ev) => {
    const r = prog.getBoundingClientRect();
    return Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width)));
  };
  const scrubPaint = (p, preview) => {
    const dur = audioDur();
    const bub = $('pScrub');
    if (!bub.hidden) { bub.textContent = fmt(p * (dur || 0)); bub.style.left = (p * S._barW) + 'px'; }
    $('pProgFill').style.transform = `scaleX(${p})`;
    $('pProgDot').style.transform = `translateX(${p * (S._barW || 1)}px) translateY(-50%) scale(var(--knobS,1))`;
    updateDial(p, preview ? p * dur : (S.audio.currentTime || 0), dur); // FIX RC-3: t не существовало в скоупе
    prog.classList.toggle('scrubbing', !!preview);
    if (dur) $('pDur').textContent = fmt(dur);
    return dur;
  };
  // dial seek
  const dialEl = soft('tDial');
  if (dialEl) {
    let dialScrub = false;
    dialEl.addEventListener('pointerdown', (e) => { dialScrub = true; dialEl.setPointerCapture?.(e.pointerId); dialSeek(e); });
    dialEl.addEventListener('pointermove', (e) => { if (dialScrub) dialSeek(e); });
    dialEl.addEventListener('pointerup', () => { dialScrub = false; });
    dialEl.addEventListener('pointercancel', () => { dialScrub = false; });
  }
  prog.addEventListener('pointerdown', (e) => {
    if (!S.cur || !audioDur()) return;
    measureBar();
    scrub.on = true;
    scrub.fromKnob = false;
    S._scrub = true; // FIX RC-2: оживляем мёртвый guard (ended-fallback не сработает посреди драга)
    try { prog.setPointerCapture(e.pointerId); } catch {}
    const p = scrubPos(e);
    const knobX = (S._lastP ?? 0) * (S._barW || 1);
    const x = p * (S._barW || 1);
    // тянуть именно от кружка: старт у ручки не прыгает, а ждёт движения пальца
    if (Math.abs(x - knobX) <= 30) scrub.fromKnob = true;
    $('pScrub').hidden = false;
    if (!scrub.fromKnob) {
      // тап в место: сразу перематываем, кружок доезжает плавно
      const dur = audioDur();
      prog.classList.add('slide');
      try { S.audio.currentTime = p * dur; } catch {}
      setTimeout(() => prog.classList.remove('slide'), 420);
    }
    scrubPaint(p, true);
    haptic('light');
    e.preventDefault();
  });
  prog.addEventListener('pointermove', (e) => {
    if (!scrub.on) return;
    const p = scrubPos(e);
    scrubPaint(p, true); // FIX RC-2: превью на 60fps; currentTime коммитим ОДИН раз на pointerup —
                         // seek каждые 160мс во время драга сбрасывал buffer-pipeline и заикался в WebView
  });
  const scrubEnd = (e) => {
    if (!scrub.on) return;
    scrub.on = false;
    S._scrub = false;
    $('pScrub').hidden = true;
    prog.classList.remove('scrubbing');
    const dur = audioDur();
    if (dur && e && e.clientX != null) { try { S.audio.currentTime = scrubPos(e) * dur; } catch {} }
    paintProgress(true);
    saveProgress();
    haptic('medium');
  };
  prog.addEventListener('pointerup', scrubEnd);
  prog.addEventListener('pointercancel', () => { scrub.on = false; S._scrub = false; $('pScrub').hidden = true; prog.classList.remove('scrubbing'); paintProgress(true); });
  window.addEventListener('resize', () => { measureBar(); paintProgress(true); }, { passive: true });
  document.addEventListener('DOMContentLoaded', measureBar);
  setTimeout(measureBar, 400);
  function step(dir) {
    if (!S.queue.length) return;
    const i = (S.qIndex + dir + S.queue.length) % S.queue.length;
    S.qIndex = i;
    const t = S.queue[i];
    const j = S.queue.findIndex(x => x.id === t.id);
    S.qIndex = j >= 0 ? j : i;
    playFromList(t);
  }
  function prefetchNextLyrics() {
    try {
      if (!S.queue || !S.queue.length || !S.cur) return;
      const i = S.queue.findIndex((x) => x.id === S.cur.id);
      const nx = S.queue[(i + 1) % S.queue.length];
      if (nx && nx.id && !S._lrcPrefetched?.has?.(nx.id)) {
        (S._lrcPrefetched = S._lrcPrefetched || new Set()).add(nx.id);
        api(`/lyrics?id=${encodeURIComponent(nx.id)}&title=${encodeURIComponent(nx.title || '')}&artist=${encodeURIComponent(nx.artist || '')}&dur=${nx.dur || 0}`).catch(() => {});
      }
    } catch {}
  }
  function prefetchNextLyrics() {
    try {
      if (!S.queue || !S.queue.length || !S.cur) return;
      const i = S.queue.findIndex((x) => x.id === S.cur.id);
      const nx = S.queue[(i + 1) % S.queue.length];
      if (nx && nx.id && !S._lrcPrefetched?.has?.(nx.id)) {
        (S._lrcPrefetched = S._lrcPrefetched || new Set()).add(nx.id);
        api(`/lyrics?id=${encodeURIComponent(nx.id)}&title=${encodeURIComponent(nx.title || '')}&artist=${encodeURIComponent(nx.artist || '')}&dur=${nx.dur || 0}`).catch(() => {});
      }
    } catch {}
  }
  function startProgTimer() {
    clearInterval(S.progTimer);
    S.progTimer = setInterval(() => {
      if (!S.cur || S.audio.paused) return;
      api('/progress', { method: 'POST', body: { id: S.cur.id, sec: Math.round(S.audio.currentTime || 0), listen: 15 } }).catch(() => {});
      try { warmNextOnce(); } catch {}
    }, 5000);
  }
  function saveProgress() { if (S.cur) api('/progress', { method: 'POST', body: { id: S.cur.id, sec: Math.round(S.audio.currentTime || 0), listen: Math.round(S.listenAcc) } }).catch(() => {}); S.listenAcc = 0; }
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveProgress(); });
  function mediaSession(t) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler('play', () => { if (S.cur) { if (S.state === 'paused') $('pPlay').click(); else startRun(); } });
      navigator.mediaSession.setActionHandler('pause', () => { if (!S.audio.paused) $('pPlay').click(); });
      navigator.mediaSession.setActionHandler('previoustrack', () => step(-1));
      navigator.mediaSession.setActionHandler('nexttrack', () => step(1));
    } catch {}
  }

  // ── palette from cover ──
  // non-CORS cover hosts (archive.org /services/img etc.) never taint-allow canvas:
  // use a deterministic palette from the track id instead of a failing crossOrigin load

  // ── lyrics: pipeline alive for the WHOLE track; never 'none' from the start ──
  function lyricsIntro() {
    $('lyrIntro').hidden = false;
    $('lyrNone').hidden = true;
    $('lyrScroll').innerHTML = '';
    document.getElementById('lyrNudge')?.remove();
  }
  // FIX RC-4: калибровка лирики per-track (−0.5s/−0.1/+0.1/+0.5s), живёт в localStorage по id трека
  function renderLyrNudge() {
    let bar = document.getElementById('lyrNudge');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'lyrNudge';
      bar.style.cssText = 'position:absolute;top:6px;right:8px;z-index:5;display:flex;align-items:center;gap:4px;padding:3px 6px;border-radius:10px;background:rgba(10,10,16,.55);backdrop-filter:blur(6px);font:11px/1 var(--font-sans,Inter);color:#cfd0da;pointer-events:auto';
      document.getElementById('fxLyr')?.appendChild(bar);
    }
    const cur = S._lyrOffTrack || 0;
    const btn = (label, d, big) => `<button type="button" data-lyrstep="${d}" style="min-width:${big ? 30 : 24}px;height:22px;border:1px solid rgba(255,255,255,.16);border-radius:7px;background:rgba(255,255,255,.07);color:#e8e9f2;font:600 ${big ? 11 : 12}px/1 inherit;padding:0 5px;cursor:pointer">${label}</button>`;
    bar.innerHTML = `<span style="opacity:.7;margin-right:2px" id="lyrOffLbl">${cur === 0 ? 'синх' : (cur > 0 ? '+' : '') + cur.toFixed(1).replace('.0', '') + 's'}</span>` + btn('−.5', -0.5, 1) + btn('−.1', -0.1) + btn('+.1', 0.1) + btn('+.5', 0.5, 1);
    bar.querySelectorAll('[data-lyrstep]').forEach(b => b.onclick = (e) => {
      e.stopPropagation();
      S._lyrOffTrack = Math.round(((S._lyrOffTrack || 0) + parseFloat(b.dataset.lyrstep)) * 10) / 10;
      try { localStorage.setItem('miras_lyroff_' + (S.cur?.id || ''), String(S._lyrOffTrack)); } catch {}
      if (S._lyrOffTrack === 0) { try { localStorage.removeItem('miras_lyroff_' + (S.cur?.id || '')); } catch {} }
      haptic('light');
      renderLyrNudge();
      tickLrc(S.audio.currentTime || 0); // мгновенный ресинк
    });
  }
  // watchdog: интро никогда не может висеть вечно (спека: ни одного битого экрана)
  function armLyrWatchdog() {
    clearTimeout(S._lyrWd);
    S._lyrWd = setTimeout(() => {
      if (!$('lyrIntro').hidden) { $('lyrIntro').hidden = true; $('lyrNone').hidden = false; $('tPeek').hidden = false; $('tPeekLine').textContent = 'Слова не подгрузились, можно повторить'; }
    }, 10000);
  }
  async function loadLyrics(t, force) {
    S.lrc = null; S.curLrcIdx = -1;
    S._lyrOffTrack = (() => { try { return +localStorage.getItem('miras_lyroff_' + t.id) || 0; } catch { return 0; } })(); // FIX RC-4: per-track offset из калибровки
    lyricsIntro();
    armLyrWatchdog();
    $('lyrRing').style.strokeDashoffset = 144.5;
    $('tPeekLine').textContent = 'Текст подгрузится';
    try {
      const lk = 'mlyr:' + t.id;
      let d = null;
      if (!force) { try { d = JSON.parse(localStorage.getItem(lk) || 'null'); } catch {} }
      if (!d) {
      d = await api(`/lyrics?id=${encodeURIComponent(t.id)}&title=${encodeURIComponent(t.title)}&artist=${encodeURIComponent(t.artist)}&dur=${t.durFull || t.dur || 0}${force ? '&force=1' : ''}`, { signal: AbortSignal.timeout(9000) });
      if (d && (d.status === 'synced' || d.status === 'approx' || d.status === 'plain')) { try { localStorage.setItem(lk, JSON.stringify(d)); } catch { try { Object.keys(localStorage).filter(k => k.startsWith('mlyr:')).slice(0, 30).forEach(k => localStorage.removeItem(k)); } catch {} } }
      }
      if (S.cur?.id !== t.id) return; // stale — другой трек уже открыт (reqId принадлежит стрим-сессии и не должен резать лирику)
      clearTimeout(S._lyrWd);
      S.lrc = d;
      if (d.status === 'synced') {
        renderSynced(d.lines);
        $('tPeek').hidden = false;
        $('tPeekLine').textContent = d.lines[Math.min(1, d.lines.length - 1)]?.[1] || 'Текст нашёлся';
      } else if (d.status === 'approx') {
        renderSynced(d.lines, true);
        $('tPeek').hidden = false; $('tPeekLine').textContent = 'Текст может быть неточным';
      } else if (d.status === 'plain') {
        // реальный текст без таймкодов: раскладываем по длине строк на время трека (без ИИ)
        const raw = String(d.text || '').split('\n').map(s => s.trim()).filter(Boolean).slice(0, 90);
        const durS = Math.round(S.audio.duration || (S.cur && S.cur.dur) || 0) || 0;
        if (raw.length >= 4 && durS >= 30) {
          const weights = raw.map(l => Math.max(2, l.length));
          const total = weights.reduce((a, b) => a + b, 0);
          let acc = 0;
          const lines = raw.map((l, i) => { const tt = Math.round(durS * acc / total); acc += weights[i]; return [tt, l]; });
          renderSynced(lines, true);
          $('tPeek').hidden = false; $('tPeekLine').textContent = 'Текст может быть неточным';
        } else {
          $('lyrIntro').hidden = true;
          $('lyrNone').hidden = false;
          $('tPeek').hidden = false; $('tPeekLine').textContent = 'Слов не нашли, но музыка играет';
        }
      } else {
        $('lyrIntro').hidden = true;
        $('lyrNone').hidden = false;
        $('tPeek').hidden = false; $('tPeekLine').textContent = 'Слов не нашли, но музыка играет';
      }
    } catch {
      clearTimeout(S._lyrWd);
      if (S.cur?.id === t.id) {
        $('lyrIntro').hidden = true;
        $('lyrNone').hidden = false;
      }
    }
  }
  // караоке-окно: маленький фрагмент текста, активная строка по центру, слова подсвечиваются по ходу песни
  function renderSynced(lines, approx) {
    const w = $('lyrScroll');
    $('lyrIntro').hidden = true; $('lyrNone').hidden = true;
    const tx = 'line-fade';
    document.querySelector('.fxlyr').dataset.tx = tx;
    if (approx) w.dataset.approx = '1'; else delete w.dataset.approx;
    S._lrcMeta = lines.map(([t, line], i) => {
      const next = lines[i + 1] ? lines[i + 1][0] : t + 6;
      const words = String(line).split(/\s+/).filter(Boolean);
      const total = words.reduce((a, x) => a + x.length + 1, 0) || 1;
      let acc = 0;
      const ws = words.map(x => { const at = acc / total; acc += x.length + 1; return at; });
      return { t, dur: Math.max(1.2, next - t), ws };
    });
    w.innerHTML = lines.map(([, line], i) =>
      `<p class="lyr-line" data-i="${i}">${String(line).split(/\s+/).filter(Boolean).map(x => `<span class="lword">${esc(x)}</span>`).join(' ')}</p>`
    ).join('');
    S._lrcEls = [...w.querySelectorAll('.lyr-line')];
    S._lrcEls.forEach((el, i) => el.onclick = () => {
      const m = S._lrcMeta[i];
      if (m && audioDur()) S.audio.currentTime = Math.max(0, m.t - .15 + (S.settings.lyrOffset || 0) + (S._lyrOffTrack || 0));
      haptic('light');
    });
    if (!approx) renderLyrNudge(); // FIX RC-4: калибровка только для честных таймкодов
    S.curLrcIdx = -1;
    w.style.transform = 'translateY(0)';
  }
  // плавная синхронизация лирики: rAF пока играет (timeupdate даёт лишь ~4Гц → строки «отстают»)
  (function lyrRaf() {
    let on = false;
    const loop = () => {
      if (!on) return;
      try { if (S.playing && S.lrc) tickLrc(S.audio.currentTime || 0); } catch {}
      requestAnimationFrame(loop);
    };
    document.addEventListener('visibilitychange', () => { if (!document.hidden && S.playing && !on) { on = true; requestAnimationFrame(loop); } });
    window.addEventListener('mirai-play-state', (e) => {
      const p = !!(e.detail && e.detail.playing);
      if (p && !on && !document.hidden) { on = true; requestAnimationFrame(loop); }
      if (!p) on = false;
    });
    window.__lyrRafOn = () => { on = true; requestAnimationFrame(loop); };
  })();
  function tickLrc(cur) {
    if (!S.lrc || !S._lrcMeta || (S.lrc.status !== 'synced' && S.lrc.status !== 'approx')) return;
    const off = (S.settings.lyrOffset || 0) + (S._lyrOffTrack || 0); // FIX RC-4: глобальная + per-track калибровка
    const meta = S._lrcMeta, els = S._lrcEls || [];
    if (!els.length) return;
    const c = cur - off;
    // FIX RC-4: бинарный поиск последней строки с t <= c — активация РОВНО по метке
    // (старый `c >= t - .25` рисовал все строки на 250мс раньше)
    let lo = 0, hi = meta.length - 1, idx = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (meta[mid].t <= c) { idx = mid; lo = mid + 1; } else hi = mid - 1; }
    // intro ring: fills as currentTime approaches the first line
    if (idx < 0) {
      const first = meta[0].t - off;
      if (first > 0 && !$('lyrIntro').hidden) {
        const pre = Math.max(0, Math.min(1, cur / Math.max(1, first)));
        $('lyrRing').style.strokeDashoffset = 144.5 * (1 - pre * .9);
      }
    }
    $('lyrIntro').hidden = true;
    // до первой строки: строки прячем под анимацию «ищу слова» — иначе они заезжают на кольцо
    const wIntro = $('lyrScroll');
    if (wIntro) { wIntro.style.opacity = ''; wIntro.style.pointerEvents = ''; }
    if (idx >= 0) $('lyrNone').hidden = true;
    if (idx !== S.curLrcIdx) {
      S.curLrcIdx = idx;
      els.forEach((el, i) => {
        el.classList.toggle('active', i === idx);
        el.classList.toggle('past', idx >= 0 && i < idx);
        el.querySelectorAll('.lword').forEach(sp => sp.classList.remove('lit'));
      });
      if (idx >= 0) {
        const H = $('fxLyr').clientHeight || 320;
        const target = Math.max(0, els[idx].offsetTop - H * .40);
        const w = $('lyrScroll');
        w.style.transform = `translateY(${-target}px)`;
        requestAnimationFrame(() => drawConstellation(idx));
        // пластинка: текст текущей строки под диском
        const vline = $('vinylLine');
        if (vline && !(S._lmode && S._lmode !== 'vinyl')) vline.textContent = (els[idx].textContent || '—').trim();
      }
    }
    // слово-подсветка внутри активной строки (пропорционально длине слов)
    if (idx >= 0) {
      const m = meta[idx];
      const p = Math.max(0, Math.min(1, (c - m.t) / m.dur));
      const spans = els[idx].querySelectorAll('.lword');
      for (let k = 0; k < spans.length; k++) {
        const on = m.ws[k] <= p;
        spans[k].classList.toggle('lit', on);
        const end = m.ws[k + 1] ?? 1;
        if (on && p < end) { // слово поётся прямо сейчас: градиентная заливка внутри него
          const frac = Math.max(0, Math.min(1, (p - m.ws[k]) / Math.max(.001, end - m.ws[k])));
          if (frac > 0.02 && frac < 0.98) {
            spans[k].style.setProperty('--wp', (frac * 100).toFixed(0) + '%');
            spans[k].classList.add('wip');
          } else spans[k].classList.remove('wip');
        } else spans[k].classList.remove('wip');
      }
    }
  }
  // fx page visibility gating
  let snapRaf = 0;
  $('trackSnap').addEventListener('scroll', () => {
    if (snapRaf) return;
    snapRaf = requestAnimationFrame(() => { snapRaf = 0; snapScrollSync(); });
  }, { passive: true });
  function snapScrollSync() {
    const p2 = $('tpage2');
    if (!p2) return;
    const r = $('trackSnap').getBoundingClientRect();
    const vis = Math.min(1, Math.max(0, (r.bottom - p2.getBoundingClientRect().top) / r.height));
    const dots = $('pageDots').children;
    dots[0].classList.toggle('on', vis <= .5);
    dots[1].classList.toggle('on', vis > .5);
  }
  $('lyrRetry').onclick = () => { if (S.cur) { haptic('light'); loadLyrics(S.cur, true); } };
  $('tPeek').onclick = () => { $('trackSnap').scrollTo({ left: $('trackSnap').clientWidth, behavior: 'smooth' }); haptic('light'); };

  // ── offline ──
  const OFFCACHE = 'miras-offline-v1';
  async function loadOfflineIndex() {
    try { S.offline = JSON.parse(localStorage.getItem('mirai_offline') || '[]'); } catch { S.offline = []; }
  }
  async function saveOffline(t) {
    const lim = S.pro ? OFFLINE_LIMIT_PRO : OFFLINE_LIMIT_FREE;
    if (S.offline.find(x => x.id === t.id)) { tNote('Уже сохранено офлайн'); return; }
    if (S.offline.length >= lim) { tNote(`Лимит ${lim} треков, удали что-нибудь`); return; }
    tNote('Сохраняю…');
    try {
      const d = await api(`/track?id=${encodeURIComponent(t.id)}`);
      const r = await fetch('/api' + d.stream.replace(/^\/api/, '/api'));
      const buf = await r.arrayBuffer();
      const cache = await caches.open(OFFCACHE);
      await cache.put(new Request(`/offline/${encodeURIComponent(t.id)}`), new Response(buf, { headers: { 'Content-Type': 'audio/mpeg' } }));
      // метаданные в IndexedDB (G6): список треков дублируется надёжно
      try {
        const { offline } = await import('/offline-db.js?v=36');
        await offline.putTrack({ id: t.id, title: t.title, artist: t.artist, dur: t.dur, cover: t.cover, size: buf.byteLength }, new Blob([]));
      } catch {}
      S.offline.push({ id: t.id, title: t.title, artist: t.artist, dur: t.dur, cover: t.cover });
      localStorage.setItem('mirai_offline', JSON.stringify(S.offline));
      tNote('Сохранено офлайн');
      updateOffRing(); const os2 = soft('offSub'); if (os2) os2.textContent = `${S.offline.length} из ${S.offLimit}`;
    } catch (e) { tNote('Не сохранилось: ' + (e.message || '')); }
  }
  async function cacheMatch(id) { try { return await caches.match(`/offline/${encodeURIComponent(id)}`); } catch { return null; } }
  async function blobUrlFor(id) {
    const r = await cacheMatch(id);
    if (!r) return null;
    const b = await r.blob();
    return URL.createObjectURL(b);
  }
  function renderOffline() {
    const list = $('offList');
    list.innerHTML = '';
    const lim = S.pro ? OFFLINE_LIMIT_PRO : OFFLINE_LIMIT_FREE;
    $('offMeterFill').style.width = Math.min(100, S.offline.length / lim * 100) + '%';
    $('offEmpty').hidden = !!S.offline.length;
    let usageTxt = `${S.offline.length} из ${lim}, свободно ${lim - S.offline.length}`;
    import('/offline-db.js?v=36').then(({ offline }) => offline.usage()).then(u => {
      if (u && u.used) usageTxt += ` · занято ${(u.used / 1048576).toFixed(1)} МБ`;
      $('offInfo').textContent = usageTxt;
    }).catch(() => {});
    $('offInfo').textContent = usageTxt;
    S.offline.forEach((t, i) => {
      const row = trackRow(t, i, { menu: false });
      const del = document.createElement('button'); del.className = 'pillclear'; del.textContent = '✕'; del.setAttribute('aria-label', 'Удалить');
      del.onclick = async (e) => {
        e.stopPropagation();
        const cache = await caches.open(OFFCACHE);
        await cache.delete(`/offline/${encodeURIComponent(t.id)}`);
        S.offline.splice(i, 1);
        localStorage.setItem('mirai_offline', JSON.stringify(S.offline));
        renderOffline(); updateOffRing(); haptic('medium');
      };
      row.appendChild(del);
      row.onclick = () => {
        S.queue = [t]; S.qIndex = 0;
        openTrack(t, false);
      };
      list.appendChild(row);
    });
  }

  // ═══ МОЯ МУЗЫКА ═══
  S.music = { tab: 'saved', q: '', sort: 'recent', items: [], loaded: 0 };
  const MUS_SORTS = ['recent', 'title', 'artist'];
  const MUS_SORT_LBL = { recent: 'Недавние', title: 'По названию', artist: 'По исполнителю' };
  const MUS_EMPTY = {
    saved: 'Здесь появятся треки, которые ты сохранишь',
    dl: 'Скачай трек через меню «⋯» — он будет доступен без сети',
    hist: 'Здесь появятся треки, которые ты недавно прослушал'
  };
  function musNorm(s) { return (s || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim(); }
  function musData(tab) {
    if (tab === 'saved') return S._musicFav || [];
    if (tab === 'dl') return S.offline || [];
    return S._musicHist || [];
  }
  function musFiltered() {
    const qRaw = (S.music.q || '').trim();
    const q = musNorm(qRaw);
    const qFx = qRaw ? musNorm(layoutFix(qRaw)) : '';
    let items = musData(S.music.tab).slice();
    if (q) items = items.filter(t => musNorm(t.title).includes(q) || musNorm(t.artist).includes(q) || (qFx && (musNorm(t.title).includes(qFx) || musNorm(t.artist).includes(qFx))));
    if (S.music.sort === 'title') items.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'ru'));
    else if (S.music.sort === 'artist') items.sort((a, b) => (a.artist || '').localeCompare(b.artist || '', 'ru') || (a.title || '').localeCompare(b.title || '', 'ru'));
    return items;
  }
  async function loadMusicData() {
    const [fv, hs] = await Promise.all([
      api('/favorites').catch(() => ({ items: [] })),
      api('/history?kind=play').catch(() => ({ items: [] }))
    ]);
    S._musicFav = fv.items || [];
    // история: сервер уже дедуплицирует по ref (ON CONFLICT upsert) — подстраховка дедупом на клиенте
    const seen = new Set(); S._musicHist = [];
    for (const t of (hs.items || [])) { if (seen.has(t.id)) continue; seen.add(t.id); S._musicHist.push(t); }
    S._favSet = new Set(S._musicFav.map(t => t.id));
  }
  function renderMusic() {
    const list = $('musList'); if (!list) return;
    list.innerHTML = '';
    const items = musFiltered();
    const empty = $('musEmpty'), noRes = $('musNoRes');
    if (!musData(S.music.tab).length) { empty.textContent = MUS_EMPTY[S.music.tab]; empty.hidden = false; noRes.hidden = true; }
    else if (!items.length) { empty.hidden = true; noRes.hidden = false; }
    else { empty.hidden = true; noRes.hidden = true; }
    $('musClear').hidden = S.music.tab !== 'hist' || !musData('hist').length;
    items.forEach((t, i) => {
      const row = trackRow(t, i, { menu: false });
      row.onclick = () => {
        // при открытии раздела/трека воспроизведение не останавливается: просто меняем очередь позицию
        if (S.playing && S.cur && S.cur.id === t.id) { openTrack(t, false); return; }
        playFromList(t);
      };
      // «⋯» — контекстное меню раздела
      const more = document.createElement('button');
      more.className = 'pillclear'; more.textContent = '⋯'; more.setAttribute('aria-label', 'Действия');
      more.onclick = (e) => { e.stopPropagation(); haptic('light'); musMenu(t, row); };
      row.appendChild(more);
      list.appendChild(row);
    });
  }
  async function musMenu(t, row) {
    const inFav = !!S._favSet?.has?.(t.id);
    const inOff = !!S.offline?.some?.(x => x.id === t.id);
    const inHist = !!S._musicHist?.some?.(x => x.id === t.id);
    const hasLocal = !!(await coverGet(t.id));
    const items = [
      { ic: '▶', lbl: 'Воспроизвести', fn: () => { row.click(); } },
      { ic: '♥', lbl: inFav ? 'Убрать из сохранённых' : 'Сохранить', fn: async () => { await toggleFav(t); S._musicFav = (S._musicFav || []).filter(x => x.id !== t.id); if (!inFav) S._musicFav.unshift(t); renderMusic(); } },
      { ic: '🎨', lbl: 'Изменить обложку', fn: () => pickCover(t) },
    ];
    if (hasLocal) items.push({ ic: '↩', lbl: 'Вернуть обычную обложку', fn: async () => { await coverDel(t.id); renderMusic(); if (S.cur?.id === t.id) { const img = $('tCover'); if (img) { img.src = coverUrl(S.cur, 640); } paintMini(S.cur); } haptic('medium'); toast('Обложка сброшена'); } });
    items.push({ ic: '🗑', lbl: 'Удалить из недавних', fn: async () => { await api('/history/del', { method: 'POST', body: { id: t.id } }).catch(() => {}); S._musicHist = (S._musicHist || []).filter(x => x.id !== t.id); renderMusic(); haptic('medium'); toast('Удалено из недавних'); } });
    if (inOff && S.music.tab === 'dl') items.push({ ic: '✕', lbl: 'Удалить загрузку', fn: async () => { const ci = S.offline.findIndex(x => x.id === t.id); const cache = await caches.open(OFFCACHE); await cache.delete(`/offline/${encodeURIComponent(t.id)}`); if (ci >= 0) S.offline.splice(ci, 1); localStorage.setItem('mirai_offline', JSON.stringify(S.offline)); renderMusic(); updateOffRing(); haptic('medium'); } });
    const sh = document.createElement('div');
    sh.className = 'sheet-backdrop';
    sh.style.cssText = 'z-index:120';
    sh.innerHTML = `<div class="sheet glass musmenu"><p class="acttitle">${esc(t.title || 'Трек')}</p><p class="actsub">${esc(t.artist || '')}</p>${items.map((it, i) => `<button class="actbtn glass" data-i="${i}"><span class="aico">${it.ic}</span><span class="albl">${it.lbl}</span></button>`).join('')}</div>`;
    document.body.appendChild(sh);
    requestAnimationFrame(() => sh.classList.add('open'));
    const close = () => { sh.classList.remove('open'); setTimeout(() => sh.remove(), 240); };
    sh.addEventListener('click', (e) => { if (e.target === sh) close(); });
    sh.querySelectorAll('.actbtn').forEach(b => b.onclick = (e) => { e.stopPropagation(); close(); try { items[+b.dataset.i].fn(); } catch {} });
  }
  // ── per-user обложки (локально, IndexedDB на устройстве) ──
  let _coverDb = null;
  function coverDb() {
    if (_coverDb) return Promise.resolve(_coverDb);
    return new Promise((res) => {
      try {
        const rq = indexedDB.open('mirai_covers', 1);
        rq.onupgradeneeded = () => { try { rq.result.createObjectStore('cov'); } catch {} };
        rq.onsuccess = () => { _coverDb = rq.result; res(_coverDb); };
        rq.onerror = () => res(null);
      } catch { res(null); }
    });
  }
  async function coverSet(tid, dataUrl) {
    const db = await coverDb(); if (!db) throw new Error('no idb');
    return new Promise((res, rej) => {
      const tx = db.transaction('cov', 'readwrite');
      tx.objectStore('cov').put(dataUrl, tid);
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
  }
  async function coverGet(tid) {
    const db = await coverDb(); if (!db) return null;
    return new Promise((res) => {
      try { const rq = db.transaction('cov').objectStore('cov').get(tid); rq.onsuccess = () => res(rq.result || null); rq.onerror = () => res(null); }
      catch { res(null); }
    });
  }
  async function coverDel(tid) {
    const db = await coverDb(); if (!db) return;
    return new Promise((res) => {
      try { const tx = db.transaction('cov', 'readwrite'); tx.objectStore('cov').delete(tid); tx.oncomplete = res; tx.onerror = res; }
      catch { res(); }
    });
  }
  async function applyLocalCover(imgEl, tid, onFound) {
    if (!imgEl || !tid) return;
    try {
      const d = await coverGet(tid);
      // гонку треков решает dataset.for; isConnected не требуем — img может быть ещё не в DOM
      if (d && imgEl.dataset.for === tid) { imgEl.src = d; imgEl.hidden = false; onFound && onFound(); }
    } catch {}
  }
  let _coverTarget = null;
  function pickCover(t) {
    _coverTarget = t ? t.id : (S.cur && S.cur.id);
    if (!_coverTarget) { toast('Открой трек и попробуй снова'); return; }
    $('coverFile').value = '';
    $('coverFile').click();
  }
  $('coverFile').onchange = async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f || !_coverTarget) return;
    try {
      const dataUrl = await new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.onerror = () => rej(new Error('read fail'));
        fr.readAsDataURL(f);
      });
      // квадратный кроп 640×640 через canvas
      const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('img fail')); i.src = dataUrl; });
      const SZ = 640, c = document.createElement('canvas'); c.width = SZ; c.height = SZ;
      const cx = c.getContext('2d');
      const k = Math.max(SZ / im.naturalWidth, SZ / im.naturalHeight);
      cx.drawImage(im, (SZ - im.naturalWidth * k) / 2, (SZ - im.naturalHeight * k) / 2, im.naturalWidth * k, im.naturalHeight * k);
      const out = c.toDataURL('image/jpeg', .82);
      await coverSet(_coverTarget, out);
      // применить везде: открытый плеер, мини-плеер, списки
      const tid = _coverTarget;
      const tc = $('tCover');
      if (tc && S.cur && S.cur.id === tid) { tc.dataset.for = tid; tc.src = out; tc.hidden = false; try { $('tBlurImg').src = out; } catch {} }
      const mi = $('miniImg');
      if (mi && S.cur && S.cur.id === tid) { mi.dataset.for = tid; mi.dataset.retry = '1'; mi.src = out; mi.hidden = false; mi.onerror = null; }
      const vi = $('vinylImg');
      if (vi && S.cur && S.cur.id === tid) vi.src = out;
      if (S.trackOpen) { paintDeck(); }
      haptic('medium'); toast('Обложка обновлена');
    } catch (err) { toast('Не удалось прочитать фото — выбери другое'); }
  };
  // ── управление разделом ──
  [...$('musTabs').children].forEach(b => b.onclick = () => {
    haptic('light');
    S.music.tab = b.dataset.mtab;
    [...$('musTabs').children].forEach(x => x.classList.toggle('active', x === b));
    $('musSearch').value = ''; S.music.q = '';
    renderMusic();
  });
  $('musSort').onclick = () => {
    haptic('light');
    const i = MUS_SORTS.indexOf(S.music.sort);
    S.music.sort = MUS_SORTS[(i + 1) % MUS_SORTS.length];
    $('musSortLbl').textContent = MUS_SORT_LBL[S.music.sort];
    renderMusic();
  };
  let _musSearchT = 0;
  $('musSearch').oninput = (e) => {
    const v = e.target.value;
    clearTimeout(_musSearchT);
    _musSearchT = setTimeout(() => { S.music.q = v; renderMusic(); }, 160);
  };
  $('musSearch').onkeydown = (e) => { if (e.key === 'Escape') { e.target.value = ''; S.music.q = ''; renderMusic(); e.target.blur(); } };
  $('musClear').onclick = () => confirmSheet('Очистить историю?', 'Вся история прослушиваний будет удалена. Сохранённые и скачанные треки останутся.', async () => {
    await api('/history/clear', { method: 'POST' }).catch(() => {});
    S._musicHist = [];
    if (S.music.tab === 'hist') renderMusic();
    toast('История очищена');
  });
  async function openMusic() {
    openSub('scrMusic');
    renderMusic(); // мгновенно из кеша
    await loadMusicData();
    if (S.sub === 'scrMusic') renderMusic();
  }

  // ── profile controls ──
  function confirmSheet(title, text, onYes) {
    return safe(() => {
      $('cfTitle').textContent = title;
      $('cfText').textContent = text;
      const sh = $('confirmSheet');
      sh.hidden = false;
      requestAnimationFrame(() => sh.classList.add('open'));
      $('cfNo').onclick = () => { sh.classList.remove('open'); setTimeout(() => sh.hidden = true, 220); };
      $('cfYes').onclick = () => { sh.classList.remove('open'); setTimeout(() => sh.hidden = true, 220); onYes(); haptic('medium'); };
    })();
  }
  function applyTheme() {
    const th = S.settings.theme || 'midnight';
    if (th === 'midnight') delete document.body.dataset.theme;
    else document.body.dataset.theme = th;
  }
  function chip(parent, label, active, fn) {
    const b = document.createElement('button');
    b.className = 'chipbtn' + (active ? ' active' : '');
    b.textContent = label;
    b.onclick = () => { fn(); haptic('light'); };
    parent.appendChild(b);
    return b;
  }
  function syncChipActive(parent, idx) { [...parent.children].forEach((c, i) => c.classList.toggle('active', i === idx)); }
  // ── G6: обои (1 своё фото, object-fit cover — без искажений) ──
  const WALL_DB = 'mirai_offline', WALL_STORE = 'wallpaper';
  async function wallDb() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(WALL_DB, 2);
      r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains(WALL_STORE)) d.createObjectStore(WALL_STORE); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  async function wallGet() {
    try {
      const d = await wallDb();
      return await new Promise((res) => { const q = d.transaction(WALL_STORE, 'readonly').objectStore(WALL_STORE).get('main'); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); });
    } catch { return null; }
  }
  async function wallSet(dataUrl) {
    const d = await wallDb();
    await new Promise((res, rej) => { const q = d.transaction(WALL_STORE, 'readwrite').objectStore(WALL_STORE).put(dataUrl, 'main'); q.onsuccess = res; q.onerror = () => rej(q.error); });
  }
  async function wallDel() {
    const d = await wallDb();
    await new Promise((res) => { const q = d.transaction(WALL_STORE, 'readwrite').objectStore(WALL_STORE).delete('main'); q.onsuccess = res; q.onerror = res; });
  }
  async function wallGetKey(key) {
    try {
      const d = await wallDb();
      return await new Promise((res) => { const q = d.transaction(WALL_STORE, 'readonly').objectStore(WALL_STORE).get('st:' + key); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); });
    } catch { return null; }
  }
  async function wallPutKey(key, dataUrl) {
    const d = await wallDb();
    await new Promise((res, rej) => { const q = d.transaction(WALL_STORE, 'readwrite').objectStore(WALL_STORE).put(dataUrl, 'st:' + key); q.onsuccess = res; q.onerror = () => rej(q.error); });
  }
  function paintWall(dataUrl) {
    const img = $('wallImg'), box = $('wallpaper');
    if (!img) return;
    if (dataUrl) { img.src = dataUrl; img.hidden = false; $('wallReset').hidden = false; }
    else { img.removeAttribute('src'); img.hidden = true; $('wallReset').hidden = true; }
    // флаг фото-фона: в плеере blur обложки приглушается, фото юзера просвечивает
    try { document.body.dataset.wall = dataUrl ? 'photo' : ''; } catch {}
  }
  // затемнение фото-фона (настройка, сохраняется в профиле)
  function applyWallDim(v) {
    const wp = $('wallpaper'); if (!wp) return;
    const d = Math.min(.8, Math.max(0, (typeof v === 'number' ? v : 16) / 100));
    wp.style.setProperty('--wall-dim', d.toFixed(3));
    wp.style.setProperty('--wall-dimk', Math.min(1.6, d / 0.42).toFixed(3));
  }
  function wallClass(w) {
    const box = $('wallpaper');
    if (!box) return;
    box.classList.remove('wall-mono', 'wall-mosaic');
  }
  // коллаж-обои: 2×2 из обложек недавнего
  let _collageData = '', _collageSig = '';
  function buildCollageWall() {
    const covers = [...new Set([S.lastTrack?.cover, ...Object.values(S.plCovers || {})].filter(Boolean))].slice(0, 4);
    if (!covers.length) return Promise.resolve('');
    const sig = covers.join('|');
    if (sig === _collageSig) return Promise.resolve(_collageData);
    return new Promise((res) => {
      const W = 720, H = 1440, c = document.createElement('canvas');
      c.width = W; c.height = H;
      const cx = c.getContext('2d');
      cx.fillStyle = '#0b0b0e'; cx.fillRect(0, 0, W, H);
      let done = 0;
      const finish = () => { try { _collageData = c.toDataURL('image/jpeg', .8); } catch { _collageData = ''; } _collageSig = sig; res(_collageData); };
      covers.forEach((src, i) => {
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.onload = () => {
          const x = (i % 2) * W / 2, y = Math.floor(i / 2) * H / 2;
          const k = Math.max(W / 2 / Math.max(1, im.naturalWidth), H / 2 / Math.max(1, im.naturalHeight));
          const w2 = im.naturalWidth * k, h2 = im.naturalHeight * k;
          cx.drawImage(im, x + (W / 2 - w2) / 2, y + (H / 2 - h2) / 2, w2, h2);
          if (++done === covers.length) finish();
        };
        im.onerror = () => { if (++done === covers.length) finish(); };
        im.src = src;
      });
    });
  }
  // обои: vinyl | photo | st:* (IndexedDB) | fx:* — живой фон FlutedBG (6 сцен света за рифлёным стеклом)
  async function applyWall() {
    let w = S.settings.wall;
    if (!w) w = 'fx:cycle'; // дефолт: все сцены по кругу (и на cold-boot, и когда /me вернул пусто)
    // разовая миграция: живая анимация ВМЕСТО фото/серверных обоев (по просьбе); фото остаётся в IndexedDB — можно вернуть
    if (!localStorage.getItem('m_fxMig')) {
      localStorage.setItem('m_fxMig', '1');
      if (w === 'photo' || (w && w.startsWith('st:'))) { w = S.settings.wall = 'fx:cycle'; saveSettingsDebounced(); setTimeout(() => toast('Живой фон включён вместо фото'), 1200); }
    }
    wallClass(w);
    document.body.classList.toggle('fxwall', !!(w && w.startsWith('fx:'))); // без затемнения/градиента поверх анимации
    try {
      if (w && w.startsWith('fx:')) { paintWall(null); window.FlutedBG && window.FlutedBG.set(w.slice(3)); return; }
      window.FlutedBG && window.FlutedBG.set(null);
    } catch {}
    if (w === 'vinyl') { paintWall('/brand/vinyl.jpg'); return; }
    if (w && w.startsWith('st:')) { paintWall(await wallGetKey(w.slice(3))); return; }
    if (w === 'photo') { paintWall(await wallGet()); return; }
    paintWall(null);
  }
  async function initWall() {
    S._wallHasPhoto = !!(await wallGet());
    await applyWall();
    syncWallTiles();
  }
    document.querySelectorAll('[data-fx]').forEach(b => { b.onclick = async () => {
    haptic('medium');
    const fx = b.dataset.fx;
    S.settings.wall = fx === 'off' ? 'vinyl' : 'fx:' + fx;
    saveSettingsDebounced(); syncWallTiles();
    await applyWall();
    closeWallSheet();
    toast(fx === 'off' ? 'Живой фон выключен' : fx === 'cycle' ? 'Все сцены по кругу ✨' : 'Сцена: ' + fx.charAt(0).toUpperCase() + fx.slice(1));
  }; });
  document.querySelectorAll('[data-wall="vinyl"]').forEach(b => { b.onclick = () => { haptic('medium'); S.settings.wall = 'vinyl'; saveSettingsDebounced(); syncWallTiles(); paintWall('/brand/vinyl.jpg'); wallClass(null); closeWallSheet(); toast('Стандартный фон'); }; });
  function syncWallTiles() {
    const cur = S.settings.wall || '';
    document.querySelectorAll('[data-wall]').forEach(b => b.classList.toggle('sel', b.dataset.wall === cur || (b.dataset.wall === 'vinyl' && (cur === '' || cur === 'vinyl'))));
    const curFx = cur.startsWith('fx:') ? cur.slice(3) : '';
    document.querySelectorAll('[data-fx]').forEach(b => b.classList.toggle('sel', curFx ? b.dataset.fx === curFx : b.dataset.fx === 'off' && cur === 'vinyl'));
    const wp = $('wallPhoto');
    if (wp.id) wp.classList.toggle('has', !!S._wallHasPhoto);
  }
  S._uiWalls = null; S._uiWallsAt = 0;
  async function uiWalls() {
    if (S._uiWalls && Date.now() - S._uiWallsAt < 300000) return S._uiWalls;
    try { S._uiWalls = await api('/ui'); S._uiWallsAt = Date.now(); } catch { S._uiWalls = { walls: [] }; }
    return S._uiWalls;
  }
  async function renderUiWallTiles() {
    const d = await uiWalls();
    const box = $('wallTiles');
    if (!box || !d.walls?.length) return;
    box.querySelectorAll('.wtile[data-wall^="st:"]').forEach(b => b.remove());
    const frag = document.createDocumentFragment();
    d.walls.forEach((w0) => {
      if (!w0.src) return;
      const b = document.createElement('button');
      b.className = 'wtile'; b.dataset.wall = 'st:' + w0.id;
      b.innerHTML = `<span class="wprev"><img src="${esc(w0.src)}" alt="" loading="lazy" decoding="async"></span><i>${esc(w0.name || 'Обои')}</i>`;
      b.onclick = async () => {
        haptic('medium');
        try { await wallPutKey(w0.id, w0.src); } catch {}
        S.settings.wall = 'st:' + w0.id; saveSettingsDebounced(); syncWallTiles(); window.dispatchEvent(new CustomEvent('mirai-me'));
        paintWall(w0.src); wallClass(null);
        closeWallSheet(); toast('Обои обновлены');
      };
      frag.appendChild(b);
    });
    box.insertBefore(frag, box.firstChild);
    syncWallTiles();
  }
  // ── UI-менеджмент: конфигурация блоков главной (только с сервера) ──
  let _uiBlocksCache = { d: null, bottom: null, at: 0 };
  async function uiBlocks() {
    if (_uiBlocksCache.d && Date.now() - _uiBlocksCache.at < 300000) return _uiBlocksCache.d;
    try {
      const d = await api('/ui');
      _uiBlocksCache = { d: d.blocks || [], bottom: d.bottom || [], at: Date.now() };
    } catch { _uiBlocksCache = { d: [], bottom: [], at: Date.now() }; }
    return _uiBlocksCache.d;
  }
  function uiBlockEls(id) {
    const g = [];
    if (id === 'hero') { const e = $('heroStream'); if (e) g.push(e); }
    else if (id === 'mood') { const e = soft('heroMood'); if (e) g.push(e); }
    else if (id === 'tiles') { const e = document.querySelector('.funcrow'); if (e) g.push(e); }
    else if (id === 'day') { const e = soft('cardTrackDay'); if (e) g.push(e); }
    else if (id === 'recent') { ['contHead', 'recentWrap'].forEach(i => { const e = soft(i); if (e) g.push(e); }); }
    else if (id === 'continue') { const e = soft('cardContinue'); if (e) g.push(e); }
    return g;
  }
  function applyBlocks(blocks) {
    const bento = $('bento');
    if (!bento || !Array.isArray(blocks) || !blocks.length) return;
    const items = blocks.slice(0, 12);
    // 1) скрытие и переименование
    for (const it of items) {
      const els = uiBlockEls(it.id);
      if (!els.length) continue;
      els.forEach(e => { e.hidden = !!it.hidden; });
    }
    // 2) порядок: все дети bento принадлежат группам — полная перестановка
    const groups = ['hero', 'mood', 'tiles', 'day', 'recent', 'continue'];
    const ordered = items.filter(it => groups.includes(it.id)).sort((a, b) => (a.order || 0) - (b.order || 0));
    const seen = new Set(ordered.map(it => it.id));
    const rest = groups.filter(g => !seen.has(g));
    const seq = ordered.map(it => it.id).concat(rest);
    seq.forEach(id => uiBlockEls(id).forEach(e => bento.appendChild(e)));
  }
  const GLASS_DEF = { a: 8, fx: 44, edge: 48, b: 6, s: 150, h: 21 };
  let _glassSnap = null;
  function applyGlass(g) {
    const q = { ...GLASS_DEF, ...(g || {}) };
    const rs = document.documentElement.style;
    rs.setProperty('--glass-a', (Math.max(8, Math.min(40, +q.a || 13)) / 100).toFixed(3));
    rs.setProperty('--glass-b', Math.max(6, Math.min(40, +q.b || 22)) + 'px');
    rs.setProperty('--glass-s', (Math.max(80, Math.min(220, +q.s || 150)) / 100).toFixed(2));
    rs.setProperty('--glass-h', (Math.max(0, Math.min(35, +q.h || 14)) / 100).toFixed(3));
    rs.setProperty('--lg-fx', String(Math.max(10, Math.min(110, +q.fx || 34))));
    rs.setProperty('--lg-edge', String(Math.max(10, Math.min(90, +q.edge || 40))));
    window.__lgGlassOverride = q; // живое превью для liquid-glass sweep
    document.body.classList.toggle('darkcards', !!S.settings.darkCards);
    scheduleGlassSweep();
  }
  function syncGlassUI() {
    const q = { ...GLASS_DEF, ...(S.settings.glass || {}) };
    if (!$('glA')?.id) return;
    $('glA').value = q.a; $('glAo').value = q.a + '%';
    const pairs = [['glB', 'glBo', q.b + 'px'], ['glH', 'glHo', q.h + '%']];
    pairs.forEach(([id, oid, v]) => { const el = $(id); if (el?.id) { el.value = { glB: q.b, glH: q.h }[id]; $(oid).value = v; } });
    if ($('glFx')?.id) { $('glFx').value = q.fx; $('glFxo').value = q.fx; $('glEdge').value = q.edge; $('glEdo').value = q.edge + '%'; }
    // perf: пока тянут слайдер — blur глушится (body.glassdrag), отпустил → разовый пересбор стекла
    ['glA', 'glB', 'glH', 'glFx', 'glEdge'].forEach((gid) => {
      const gel = $(gid); if (!gel?.id || gel.dataset.dragBound) return;
      gel.dataset.dragBound = '1';
      gel.addEventListener('input', () => document.body.classList.add('glassdrag'), { passive: true });
      gel.addEventListener('change', () => { document.body.classList.remove('glassdrag'); scheduleGlassSweep(); });
    });
    const dc = $('darkCardsChips');
    if (dc) dc.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', !!S.settings.darkCards === (c.dataset.dc === '1')));
  }
  // ── затемнение фото-фона: живой слайдер, сохранение в профиль ──
  function syncWallDimUI() {
    const sl = $('wallDimSl'); if (!sl?.id) return;
    const v = typeof S.settings.wallDim === 'number' ? S.settings.wallDim : 42;
    sl.value = v; $('wdO').value = v + '%';
  }
  (function () {
    const sl = $('wallDimSl'); if (!sl?.id) return;
    sl.oninput = () => { const v = +sl.value; $('wdO').value = v + '%'; applyWallDim(v); };
    sl.onchange = () => { S.settings.wallDim = +sl.value; saveSettingsDebounced(); haptic('light'); };
  })();
  function openWallSheet() { const sh = $('wallSheet'); syncWallTiles(); window.__wallOpen = true; document.body.classList.add('wallopen'); try { window.FlutedBG && window.FlutedBG.hold(true); } catch {} _glassSnap = { ...(S.settings.glass || GLASS_DEF) }; syncGlassUI(); syncWallDimUI(); sh.hidden = false; requestAnimationFrame(() => sh.classList.add('open')); haptic('light'); renderUiWallTiles(); }
  function closeWallSheet() { const sh = $('wallSheet'); sh.classList.remove('open'); window.__wallOpen = false; document.body.classList.remove('wallopen'); try { window.FlutedBG && window.FlutedBG.hold(false); } catch {} setTimeout(() => { sh.hidden = true; }, 220); setTimeout(() => { try { window.__lgSweep && window.__lgSweep(); } catch {} }, 300); }
  $('wallBtn') && ($('wallBtn').onclick = openWallSheet);
  $('wallBtnTop').onclick = openWallSheet;
  soft('wallBtnTop2')?.addEventListener('click', openWallSheet);
  soft('themesBtn')?.addEventListener('click', () => { const h = document.querySelector('.wallhead'); if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' }); haptic('light'); });
  soft('qualityBtn')?.addEventListener('click', () => { const w = soft('qChipsWrap'); if (w) w.hidden = !w.hidden; haptic('light'); });
  $('wallClose').onclick = closeWallSheet;
  // ── жидкое стекло: живой предпросмотр, «Отмена» возвращает состояние до открытия ──
  const GLASS_OUT = () => ({ a: +$('glA').value, b: +$('glB').value, s: 150, h: +$('glH').value, fx: +$('glFx').value, edge: +$('glEdge').value });
  let glassSweepT = 0;
  window.scheduleGlassSweep = () => { clearTimeout(glassSweepT); glassSweepT = setTimeout(() => { if (document.body.classList.contains('glassdrag')) return; try { window.__lgSweep && window.__lgSweep(); } catch {} }, 260); };
  if (!$('glA').dataset.bound) {
    $('glA').dataset.bound = '1';
    const outs = { glA: 'glAo', glB: 'glBo', glH: 'glHo' };
    Object.entries(outs).forEach(([id, oid]) => {
      const el = $(id), o = $(oid);
      if (!el?.id) return;
      const fmt = (v) => id === 'glB' ? v + 'px' : v + '%';
      el.oninput = () => { o.value = fmt(+el.value); applyGlass(GLASS_OUT()); };
    });
    $('glFx').oninput = () => { $('glFxo').value = +$('glFx').value; applyGlass(GLASS_OUT()); };
    $('glEdge').oninput = () => { $('glEdo').value = $('glEdge').value + '%'; applyGlass(GLASS_OUT()); };
  }
  document.querySelectorAll('#darkCardsChips .chip').forEach((c) => c.onclick = () => {
    S.settings.darkCards = c.dataset.dc === '1';
    document.querySelectorAll('#darkCardsChips .chip').forEach((x) => x.classList.toggle('active', x === c));
    document.body.classList.toggle('darkcards', !!S.settings.darkCards);
    saveSettingsDebounced(); haptic('light');
    toast(S.settings.darkCards ? 'Тёмные плашки включены' : 'Стекло Anubis включено');
  });
  $('glApply').onclick = () => { S.settings.glass = GLASS_OUT(); saveSettingsDebounced(); closeWallSheet(); toast('Оформление сохранено'); haptic('success'); };
  $('glCancel').onclick = () => { applyGlass(_glassSnap); closeWallSheet(); haptic('light'); };
  $('glReset').onclick = () => { applyGlass(GLASS_DEF); syncGlassUI(); haptic('medium'); toast('Сброшено к оформлению по умолчанию'); };
  document.querySelectorAll('[data-wall]').forEach(b => b.onclick = async () => {
    const w = b.dataset.wall;
    haptic('medium');
    if (w === 'photo') { if (b.closest('#wallSheet')) closeWallSheet(); $('wallFile').click(); return; }
    S.settings.wall = w; saveSettingsDebounced(); syncWallTiles();
    await applyWall();
    if (b.closest('#wallSheet')) closeWallSheet();
  });
  $('wallFile') && ($('wallFile').onchange = async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    if (!/^image\//.test(f.type)) { toast('Это не фото'); return; }
    try {
      const bmp = await createImageBitmap(f);
      const MAX = 1280;
      const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const dataUrl = c.toDataURL('image/jpeg', 0.82);
      await wallSet(dataUrl);
      S.settings.wall = 'photo'; saveSettingsDebounced();
      paintWall(dataUrl); wallClass('photo'); syncWallTiles();
      toast('Обои поставлены, без искажений'); haptic('success');
    } catch { toast('Не вышло, попробуй другое фото'); }
    e.target.value = '';
  });
  const wallResetAll = async () => {
    await wallDel();
    S.settings.wall = 'vinyl'; saveSettingsDebounced();
    paintWall(null); wallClass(null); syncWallTiles();
    toast('Обои сброшены'); haptic('medium');
  };
  $('wallReset') && ($('wallReset').onclick = wallResetAll);
  $('wallQuickReset') && ($('wallQuickReset').onclick = wallResetAll);
  initWall();
  function buildProfileControls() {
    // quality
    const qChips = $('qChips'); qChips.innerHTML = '';
    const qs = [['high', 'Высокое'], ['mid', 'Среднее'], ['low', 'Эконом']];
    qs.forEach(([k, l], i) => chip(qChips, l, k === (S.settings.quality || 'high'), () => { S.settings.quality = k; syncChipActive(qChips, i); saveSettingsDebounced(); toast('Качество применится к следующему треку'); }));
    // switches
    const bindSwitch = (id, key, after, invert) => {
      const el = $(id);
      if (!el.id) return;
      const paint = () => { const v = invert ? S.settings[key] === false : !!S.settings[key]; el.setAttribute('aria-checked', String(v)); };
      el.onclick = () => { const v = invert ? S.settings[key] === false : !!S.settings[key]; if (invert) S.settings[key] = !v; else S.settings[key] = !v; paint(); saveSettingsDebounced(); after?.(); haptic('light'); };
      paint();
    };
    bindSwitch('autoBtn', 'autoplay');
    bindSwitch('hapticBtn', 'haptics');
    bindSwitch('rmBtn', 'reduceMotion', () => {});
    if (soft('notifyBtn')) bindSwitch('notifyBtn', 'notify');
    // smooth
    const smChips = soft('smoothChips');
    if (smChips) {
      smChips.innerHTML = '';
      [['auto', 'Авто'], ['max', 'Максимум'], ['eco', 'Экономный']].forEach(([k, l], i) => chip(smChips, l, k === (S.settings.smooth || 'auto'), () => { S.settings.smooth = k; syncChipActive(smChips, i); saveSettingsDebounced(); detectTier(); }));
    }
    // glass: Simple / Liquid (G3)
    const gChips = soft('glassChips'); if (gChips) {
      gChips.innerHTML = '';
      const cur = document.documentElement.dataset.glass || 'liquid';
      [['simple', 'Simple'], ['liquid', 'Liquid']].forEach(([k, l], i) => chip(gChips, l, k === cur, () => {
        document.documentElement.dataset.glass = k;
        try { localStorage.setItem('mirai_glass', k); } catch {}
        S.settings.glass = k; syncChipActive(gChips, i); saveSettingsDebounced(); haptic('light');
      }));
    }
    // lyrics: font 4 tiles, size 3, align 2, shift ±0.5
    const fChips = $('fontChips'); fChips.innerHTML = '';
    [['onest', 'Onest'], ['unbounded', 'Unbounded'], ['mono', 'Моно'], ['system', 'Системный']].forEach(([k, l], i) => {
      const b = chip(fChips, l, k === (S.settings.lyrFont || 'onest'), () => { S.settings.lyrFont = k; syncChipActive(fChips, i); applyLyrStyle(); saveSettingsDebounced(); });
      b.classList.add('eqtile');
    });
    const szChips = $('lyrSizeChips'); szChips.innerHTML = '';
    [[16, 'S'], [20, 'M'], [24, 'L']].forEach(([v, l], i) => chip(szChips, l, v === (S.settings.lyrSize || 20), () => { S.settings.lyrSize = v; syncChipActive(szChips, i); applyLyrStyle(); saveSettingsDebounced(); }));
    const aChips = $('alignChips'); aChips.innerHTML = '';
    [['center', 'По центру'], ['left', 'Слева']].forEach(([k, l], i) => chip(aChips, l, k === (S.settings.lyrAlign || 'center'), () => { S.settings.lyrAlign = k; syncChipActive(aChips, i); applyLyrStyle(); saveSettingsDebounced(); }));
    // how lyrics are drawn (G4 M2): verse | line | word | constellations
    const dChips = soft('lyrDrawChips'); if (dChips) {
      dChips.innerHTML = '';
      [['verse', 'Строфа'], ['line', 'Строка'], ['word', 'По словам'], ['constellations', 'Созвездия']].forEach(([k, l], i) => chip(dChips, l, k === (S.settings.lyrDraw || 'verse'), () => { S.settings.lyrDraw = k; syncChipActive(dChips, i); applyLyrStyle(); saveSettingsDebounced(); haptic('light'); }));
    }
    const offPaint = () => { $('lyrOffOut').textContent = `${S.settings.lyrOffset || 0} с`; };
    $('lyrOffMinus').onclick = () => { S.settings.lyrOffset = Math.max(-5, (S.settings.lyrOffset || 0) - .5); offPaint(); saveSettingsDebounced(); haptic('light'); };
    $('lyrOffPlus').onclick = () => { S.settings.lyrOffset = Math.min(5, (S.settings.lyrOffset || 0) + .5); offPaint(); saveSettingsDebounced(); haptic('light'); };
    offPaint();
    // themes (Pro)
    const THEMES = [
      ['midnight', 'Полночь', 'linear-gradient(90deg,#000,#0a1220)'],
      ['graphite', 'Графит', 'linear-gradient(90deg,#2b2f36,#4a5160)'],
      ['snow', 'Снег', 'linear-gradient(90deg,#f4f5f7,#dbe1ea)'],
      ['ocean', 'Океан', 'linear-gradient(90deg,#0668d8,#0fa3e0)'],
      ['violet', 'Аметист', 'linear-gradient(90deg,#6d3adf,#a86bff)'],
      ['ember', 'Угли', 'linear-gradient(90deg,#c2560f,#ff9a3d)'],
    ];
    const tt = soft('themeTiles');
    if (tt) {
      tt.innerHTML = '';
      THEMES.forEach(([k, l, sw], i) => {
      const b = document.createElement('button');
      b.className = 'themetile' + (k === (S.settings.theme || 'midnight') ? ' active' : '');
      b.innerHTML = `<span class="swatch" style="background:${sw}"></span>${l}`;
      b.onclick = () => {
        if (!S.pro && k !== 'midnight') { toast('Темы доступны в Miras Pro'); haptic('medium'); return; }
        S.settings.theme = k; applyTheme();
        [...tt.children].forEach((c, ci) => c.classList.toggle('active', ci === i));
        saveSettingsDebounced(); haptic('medium');
      };
      tt.appendChild(b);
      });
    }
    // library grid
    $('libFavs').onclick = openFavorites;
    $('libHist').onclick = openHistoryList;
    $('libOff').onclick = () => { openSub('scrOffline'); renderOffline(); };
    $('libClearHist').onclick = () => confirmSheet('Очистить историю?', 'Удалится вся история прослушиваний, избранное останется.', async () => {
      await api('/history/clear', { method: 'POST' });
      $('libHistCnt').textContent = '0';
      toast('История очищена');
    });
    $('libExport').onclick = safe(async () => {
      const d = await api('/favorites');
      const txt = (d.items || []).map(t => `${t.artist} — ${t.title}`).join('\n') || 'Пусто';
      const url = URL.createObjectURL(new Blob([txt], { type: 'text/plain' }));
      const a = document.createElement('a'); a.href = url; a.download = 'mirai_favorites.txt'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      toast('Сохранила список в файл');
    });
    $('supportBtn').onclick = () => { try { tg?.openTelegramLink?.('https://t.me/MirassApp_bot'); } catch {} };
    // pro
    $('buyMonth').onclick = () => buy('month');
    // «Скопировать номер» — макет-карта MIRAI (декоративный placeholder, реальный номер не хранится)
    const copyBtn = soft('copyNum');
    if (copyBtn) copyBtn.onclick = () => {
      const dots = (soft('visaDots')?.textContent || '').trim();
      try { navigator.clipboard?.writeText(dots); } catch {}
      toast('Номер скопирован');
    };
    // ник и аватар берутся из профиля Telegram — ручное редактирование убрано
    try { $('editBtn').hidden = true; } catch {}
    $('editClose').onclick = () => { $('editSheet').classList.remove('open'); setTimeout(() => $('editSheet').hidden = true, 220); };
    const liveNick = () => {
      const nick = $('editNick').value.trim();
      const err = $('editNickErr');
      if (!nick) { err.hidden = true; return false; }
      const ok = /^[a-zA-Z0-9_.]{3,20}$/.test(nick);
      err.hidden = ok;
      err.textContent = ok ? '' : '3-20 символов: латиница, цифры, _ и точка';
      return ok;
    };
    $('editNick').addEventListener('input', liveNick);
    $('editSave').onclick = safe(async () => {
      const nick = $('editNick').value.trim();
      if (!liveNick()) { if (nick) haptic('heavy'); return; }
      if (nick !== S.user.nickname) {
        try { await api('/register', { method: 'POST', body: { nickname: nick } }); S.user.nickname = nick; haptic('medium'); toast('Ник обновлён'); }
        catch (e) { $('editNickErr').hidden = false; $('editNickErr').textContent = e.message; return; }
      }
      $('editSheet').classList.remove('open');
      setTimeout(() => $('editSheet').hidden = true, 220);
      renderProfile();
    });
    // stats tiles → history / favorites
    $('stPlayed').onclick = openHistoryList;
    $('stHours').onclick = openHistoryList;
    $('stFavs').onclick = openFavorites;
    // действия профиля: Музыка / Плейлисты / Поделиться
    $('pactMusic').onclick = openHistoryList;
    $('pactPls').onclick = openPlaylists;
    $('pactShare').onclick = openCard;
    syncWallTiles();
  }
  // ── созвездия (M2): светящиеся точки-слова, соединённые линиями ──
  function drawConstellation(idx) {
    if ((S.settings.lyrDraw || 'verse') !== 'constellations') return;
    const svg = $('constSvg'), box = $('fxLyr');
    if (!svg || !box) return;
    if (idx == null || idx < 0) { svg.innerHTML = ''; return; }
    const line = (S._lrcEls || [])[idx]; if (!line) return;
    const words = [...line.querySelectorAll('.lword')].slice(0, 24);
    if (!words.length) { svg.innerHTML = ''; return; }
    const br = box.getBoundingClientRect();
    const NS = 'http://www.w3.org/2000/svg';
    let d = '', dots = '';
    words.forEach((sp, i) => {
      const r = sp.getBoundingClientRect();
      const x = r.left - br.left + r.width / 2, y = r.top - br.top + r.height / 2;
      d += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
      const lit = sp.classList.contains('lit') || sp.classList.contains('wip');
      dots += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${lit ? 3.4 : 2.2}" fill="${lit ? 'rgba(255,255,255,.95)' : 'rgba(255,255,255,.45)'}" filter="${lit ? 'url(#constGlow)' : ''}"/>`;
    });
    const defs = svg.dataset.gl ? `<defs><filter id="constGlow" x="-60%" y="-60%" width="220%" height="220%"><feDropShadow dx="0" dy="0" stdDeviation="3" flood-color="#7DD3FC" flood-opacity=".9"/></filter></defs>` : (svg.dataset.gl = '1', `<defs><filter id="constGlow" x="-60%" y="-60%" width="220%" height="220%"><feDropShadow dx="0" dy="0" stdDeviation="3" flood-color="#7DD3FC" flood-opacity=".9"/></filter></defs>`);
    svg.innerHTML = defs + `<path d="${d}" fill="none" stroke="rgba(125,211,252,.30)" stroke-width="1.1"/>` + dots;
  }
  function applyLyrStyle() {
    const r = document.documentElement;
    r.style.setProperty('--lyr-size', (S.settings.lyrSize || 20) + 'px');
    r.style.setProperty('--lyr-align', S.settings.lyrAlign || 'center');
    const fl = document.querySelector('.fxlyr'); if (fl) fl.dataset.draw = S.settings.lyrDraw || 'verse';
    requestAnimationFrame(() => drawConstellation(S.curLrcIdx));
    document.querySelectorAll('.lyr-plain, .fxlyr').forEach(el => el.style.fontFamily = S.settings.lyrFont === 'unbounded' ? "'Unbounded','Onest',sans-serif" : "'Onest',sans-serif");
  }
  // ── G4 M10: экспорт-карточка слушателя ──
  function renderCard() {
    const cv = $('cardCanvas'); if (!cv) return;
    const cx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    cx.clearRect(0, 0, W, H);
    cx.fillStyle = '#02040A'; cx.fillRect(0, 0, W, H);
    const grd = cx.createRadialGradient(W/2, H*0.32, 40, W/2, H*0.32, W*0.8);
    grd.addColorStop(0, 'rgba(23,70,199,.35)'); grd.addColorStop(1, 'rgba(2,4,10,0)');
    cx.fillStyle = grd; cx.fillRect(0, 0, W, H);
    cx.strokeStyle = 'rgba(255,255,255,.16)'; cx.lineWidth = 2; cx.strokeRect(14, 14, W-28, H-28);
    cx.textAlign = 'center';
    // avatar
    const img = $('hdAvaImg');
    const fallback = $('hdAvaFall');
    const AV = 120, AX = W/2, AY = 190;
    cx.save();
    cx.beginPath(); cx.arc(AX, AY, AV/2, 0, Math.PI*2); cx.clip();
    if (img && !img.hidden && img.src) {
      try { cx.drawImage(img, AX-AV/2, AY-AV/2, AV, AV); } catch {}
    } else {
      cx.fillStyle = '#0A1530'; cx.fillRect(AX-AV/2, AY-AV/2, AV, AV);
      cx.fillStyle = '#fff'; cx.font = '700 52px Unbounded, sans-serif';
      cx.fillText((S.user?.nickname || 'M')[0].toUpperCase(), AX, AY+18);
    }
    cx.restore();
    cx.beginPath(); cx.arc(AX, AY, AV/2+2, 0, Math.PI*2); cx.strokeStyle = 'rgba(125,211,252,.5)'; cx.lineWidth = 2; cx.stroke();
    // title
    cx.fillStyle = '#fff'; cx.font = "600 44px Cormorant, Georgia, serif";
    cx.fillText(S.user?.nickname || 'mirai', W/2, 300);
    cx.fillStyle = 'rgba(125,211,252,.85)'; cx.font = "400 24px 'Marck Script', cursive";
    cx.fillText('ON REPEAT · слушает с ' + (S.user?.created ? new Date(S.user.created*1000).toLocaleDateString('ru-RU', {month:'long', year:'numeric'}) : 'Miras'), W/2, 336);
    // stats
    const played = $('stPlayed')?.textContent || '0', hours = $('stHours')?.textContent || '0', favs = $('stFavs')?.textContent || '0';
    const cells = [[played, 'треков'], [hours, 'часов'], [favs, 'в избранном']];
    const CW = (W-120)/3;
    cells.forEach(([v, l], i) => {
      const x = 60 + CW*i + CW/2;
      cx.fillStyle = '#fff'; cx.font = '700 40px Unbounded, sans-serif'; cx.fillText(v, x, 470);
      cx.fillStyle = 'rgba(255,255,255,.6)'; cx.font = '400 19px Onest, sans-serif'; cx.fillText(l, x, 500);
    });
    // wordmark
    cx.fillStyle = '#fff'; cx.font = "400 46px 'Marck Script', cursive";
    cx.fillText('Miras', W/2, 640);
    const rects = [[W/2-88, 610, 8, 8], [W/2+78, 668, 7, 7], [W/2+10, 606, 6, 6]];
    cx.fillStyle = '#fff';
    rects.forEach(([x, y, w2, h2]) => cx.fillRect(x, y, w2, h2));
    cx.fillStyle = 'rgba(255,255,255,.45)'; cx.font = '400 15px Onest, sans-serif';
    cx.fillText('MIRAS · MUSIC · ' + new Date().getFullYear(), W/2, 720);
  }
  function openCard() {
    const sh = $('cardSheet'); if (!sh) return;
    renderCard();
    sh.hidden = false; requestAnimationFrame(() => sh.classList.add('open'));
    haptic('light');
  }
  function closeCard() { const sh = $('cardSheet'); sh?.classList.remove('open'); setTimeout(() => { if (sh) sh.hidden = true; }, 220); }
  $('cardBtn') && ($('cardBtn').onclick = openCard);
  $('cardClose') && ($('cardClose').onclick = closeCard);
  $('cardSave') && ($('cardSave').onclick = () => {
    try {
      $('cardCanvas').toBlob(b => {
        const url = URL.createObjectURL(b);
        const a = document.createElement('a'); a.href = url; a.download = 'mirai_card.png'; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        toast('Карточка сохранена');
      });
    } catch { toast('Не вышло сохранить'); }
  });
  function openEdit() {
    const sh = $('editSheet');
    $('editNick').value = S.user?.nickname || '';
    $('editNickErr').hidden = true;
    sh.hidden = false; requestAnimationFrame(() => sh.classList.add('open'));
    haptic('light');
  }
  function paintAvatar(imgEl, fallEl, bust) {
    if (!imgEl && !fallEl) return;
    const tgph = tg?.initDataUnsafe?.user?.photo_url || S.user?.tg_photo || '';
    const uid = S.user?.id;
    const serverSrc = uid ? (bust ? `/api/avatar/tg?uid=${encodeURIComponent(uid)}&t=${Date.now()}` : `/api/avatar/tg?uid=${encodeURIComponent(uid)}`) : '';
    // priority: live Telegram photo from initData → server-refreshed TG photo (1h cache) → custom avatar → monogram
    if (tgph) { setAva(imgEl, fallEl, tgph); return; }
    if (S.user?.hasAvatar) { setAva(imgEl, fallEl, bust ? `/api/avatar/get?uid=${encodeURIComponent(uid)}&t=${Date.now()}` : `/api/avatar/get?uid=${encodeURIComponent(uid)}`); return; }
    // try server TG photo once per uid per session; only when server knows one exists
    if (uid && S.user?.hasTgPhoto && !S._avaTried?.has?.(uid)) {
      (S._avaTried ||= new Set()).add(uid);
      setAva(imgEl, fallEl, serverSrc, () => setAva(imgEl, fallEl, null));
      return;
    }
    setAva(imgEl, fallEl, null);
  }
  function setAva(imgEl, fallEl, src, onFail) {
    if (!src) {
      if (imgEl) imgEl.hidden = true;
      if (fallEl) { fallEl.hidden = false; fallEl.textContent = (S.user?.nickname || 'M')[0].toUpperCase(); }
      return;
    }
    if (imgEl) {
      imgEl.onload = () => { imgEl.hidden = false; if (fallEl) fallEl.hidden = true; };
      imgEl.onerror = () => { if (onFail) onFail(); else { imgEl.hidden = true; if (fallEl) { fallEl.hidden = false; fallEl.textContent = (S.user?.nickname || 'M')[0].toUpperCase(); } } };
      imgEl.src = src;
    }
  }
  // re-check photo on every app switch (photo changed in TG appears without reinstall)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && S.user) {
      S._avaTried?.clear?.();
      paintAvatar($('hdAvaImg'), $('hdAvaFall'), true);
      paintAvatar($('bigAvaImg'), $('bigAvaFall'), true);
    }
  });
  function renderProfile() {
    const _pName = (S.user?.tg_name || S.user?.nickname || '—');
    $('pNick').textContent = _pName;
    const _ph = soft('pHandle'); if (_ph) _ph.textContent = S.user?.nickname ? '@' + S.user.nickname.replace(/^@/, '') : '@miras';
    const pro = S.pro;
    const pstat = soft('pStatus'); if (pstat) pstat.textContent = pro ? 'Pro 🖤' : 'Free';
    const btns = $('proBtns'), stateLine = $('proStateLine'), restore = $('proRestore');
    const side = $('proRight');
    if (pro) {
      btns.style.display = 'none';
      if (side) side.style.display = 'none';
      stateLine.textContent = 'Pro активен — всё доступно';
      restore.hidden = false;
      api('/me').then(me => { if (me?.user?.pro_until) { const d = new Date(me.user.pro_until); restore.textContent = `Подписка активна до ${d.toLocaleDateString('ru-RU')} 🖤`; } }).catch(() => {});
    } else {
      btns.style.display = '';
      if (side) side.style.display = '';
      stateLine.textContent = 'Слушай без ограничений и сохраняй любимое.';
      restore.hidden = true;
    }
    paintAvatar($('bigAvaImg'), $('bigAvaFall'));
    paintAvatar($('hdAvaImg'), $('hdAvaFall'));
    const hours = $('stHours');
    api('/me').then(me => {
      $('stPlayed').textContent = Number(me.stats?.played ?? 0).toLocaleString('ru-RU');
      $('stHours').textContent = Number(me.stats?.hours ?? 0).toLocaleString('ru-RU');
      $('stFavs').textContent = Number(me.stats?.favs ?? 0).toLocaleString('ru-RU');
      $('libFavCnt') && ($('libFavCnt').textContent = me.stats?.favs ?? 0);
      S.offLimit = me.offline_limit || OFFLINE_LIMIT_FREE;
      $('freeLine').textContent = pro ? 'Безлимитный поиск 🖤' : `Поисков сегодня ${S.used} из ${S.freeLimit}`;
      const os3 = soft('offSub'); if (os3) os3.textContent = `${S.offline.length} из ${S.offLimit}`;
      $('libOffCnt') && ($('libOffCnt').textContent = `${S.offline.length}/${S.offLimit}`);
      updateOffRing();
    }).catch(() => {});
    const effEl = soft('effCur'); if (effEl) effEl.textContent = '—';
    // moderation entry points
    if (S.mod) {
      $('modBtn').hidden = false;
      const card = document.querySelector('[data-go="admin"]');
      if (card) card.hidden = false;
    }
  }
  async function buy(plan) {
    haptic('medium');
    try {
      const r = await api('/pro/invoice', { method: 'POST', body: { plan } });
      tg?.openInvoice?.(r.url, (status) => {
        if (status === 'paid') { toast('Pro активирован 🖤'); S.pro = true; renderProfile(); }
        else if (status === 'failed') toast('Платёж не прошёл');
      });
    } catch (e) { toast(e.message); }
  }

  let saveT = null;
  function saveSettingsDebounced() { clearTimeout(saveT); saveT = setTimeout(() => api('/settings', { method: 'POST', body: S.settings }).catch(() => {}), 500); }
  function applySettings() { try { window.dispatchEvent(new CustomEvent("mirai-me")); } catch {} } function applySettings() {
    applyLyrStyle(); applyVolume(); applySpeed(); applyTheme(); applyWall(); applyGlass(S.settings.glass); applyWallDim(S.settings.wallDim);
    $('tBloom').style.background = 'transparent';
    paintHalo('#8e8e96'); // анимированных фонов больше нет: фон = фото юзера или чёрный
  }

  // sheets generic close
  document.querySelectorAll('.sheet-backdrop').forEach(sh => sh.addEventListener('click', (e) => {
    if (e.target === sh && sh.id !== 'limitSheet') { sh.classList.remove('open'); setTimeout(() => sh.hidden = true, 220); }
  }));
  $('limitClose').onclick = () => { $('limitSheet').classList.remove('open'); setTimeout(() => $('limitSheet').hidden = true, 220); };
  $('limitProBtn').onclick = () => { $('limitSheet').classList.remove('open'); setTimeout(() => $('limitSheet').hidden = true, 220); showScreen('profile'); };

  // интро: тапом скипается, максимум 1.3с, загрузка идёт под ним
  (function introRun() {
    const iv = document.getElementById('intro');
    if (!iv) return;
    const rm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const hide = () => { iv.classList.add('bye'); setTimeout(() => iv.remove(), rm ? 150 : 420); };
    iv.addEventListener('click', hide, { once: true });
    setTimeout(hide, rm ? 200 : 1300);
  })();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  // dotted-wave в hero-карточке (как на референсе 18.12): волна из точек
  (function buildDotwave() {
    const g = document.getElementById('dotwaveG');
    if (!g) return;
    const NS = 'http://www.w3.org/2000/svg';
    const COLS = 22, ROWS = 3;
    for (let i = 0; i < COLS; i++) {
      for (let j = 0; j < ROWS; j++) {
        const c = document.createElementNS(NS, 'circle');
        const phase = i / COLS * Math.PI * 2;
        const y = 17 + Math.sin(phase) * (10 - j * 4);
        c.setAttribute('cx', String(6 + i * 10));
        c.setAttribute('cy', y.toFixed(1));
        c.setAttribute('r', String(j === 1 ? 1.6 : 1.15));
        c.style.animationDelay = `${(i % 6) * 0.12 + j * 0.07}s`;
        g.appendChild(c);
      }
    }
  })();
  // QA-хук: ручное тестирование разделов модерации автотестами (не влияет на юзеров)
  window.__miraiQA = { openAdmin, openAdSection, closeAdSection, applyBottomConfig, openTrack, wallSet, applyWall, saveSettingsDebounced, openMusic, applyGlass,
    setWallPhoto: async (url) => { await wallSet(url); S.settings.wall = 'photo'; saveSettingsDebounced(); paintWall(url); wallClass('photo'); syncWallTiles(); },
    setWallDim: (v) => { S.settings.wallDim = v; applyWallDim(v); },
    setLocalCover: async (tid, dataUrl) => { await coverSet(tid, dataUrl); const t = S.cur || { id: tid }; paintMini(t); if (S.trackOpen) openTrack(t, false); },
    musicState: () => ({ tab: S.music.tab, q: S.music.q, sort: S.music.sort, saved: (S._musicFav || []).length, dl: (S.offline || []).length, hist: (S._musicHist || []).length }) };

/* ── Liquid glass (Anubis) на всех стеклянных плашках; опции из «Изменить фон» ── */
(function buildLiquidGlassAll(){
  // perf: SVG-дисплейсмент дорог — максимум 6 самых крупных видимых стекол,
  // мелкие и офскрин плашки живут на дешёвом CSS-стекле; sweep не бежит при скролле/драге/скрытом табе
  let inst = [];
  let lastScroll = 0, rsT = 0;
  window.addEventListener('scroll', () => {
    lastScroll = performance.now();
    clearTimeout(rsT);
    rsT = setTimeout(() => { try { run(); } catch {} }, 700); // после остановки скролла вернуть стекло новым карточкам
  }, { capture: true, passive: true });
  const run = () => {
    if (document.hidden) return;
    if (performance.now() - lastScroll < 450) return;
    if (document.body.classList.contains('glassdrag')) return;
    inst.forEach((x) => { try { x.destroy(); } catch {} });
    inst = [];
    if (!window.liquidGlass) return;
    if (S.settings.darkCards) { window.__lgApplied = 0; return; }
    if ((S.settings.wall || 'fx:cycle').startsWith('fx:') || document.body.classList.contains('fxwall')) { window.__lgApplied = 0; return; } // живой фон: только CSS-стекло
    const sheetOpen = !!document.getElementById('wallSheet')?.classList.contains('open');
    const q = { ...{ a: 13, fx: 34, edge: 40, b: 22, s: 150, h: 14 }, ...(window.__lgGlassOverride || S.settings.glass || {}) };
    const OPTS = {
      scale: -(+q.fx || 34),
      chroma: 1,
      border: Math.max(.04, Math.min(.16, (+q.edge || 40) / 400)),
      mapBlur: Math.max(6, Math.min(24, (+q.edge || 40) / 2.6)),
      blur: Math.max(1, Math.round((+q.b || 22) * .45)),
      saturate: Math.max(1, (+q.s || 150) / 100),
      fallbackBlur: Math.max(6, Math.min(30, +q.b || 22)),
      filterBlur: Math.max(0, (+q.b || 22) * .35),
      filterSaturate: Math.max(0.4, (+q.s || 150) / 100)
    };
    const vh = innerHeight;
    const els = [...document.querySelectorAll('.glass, .glass-real, .sheet.glass, #island .iplate, #island .idisc-btn')]
      .filter((el) => {
        if (el.closest('[hidden]')) return false;
        if (sheetOpen && !el.closest('#wallSheet')) return false; // при открытом «Оформлении» трогаем только предпросмотр
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) return false;
        if (r.width < 200 || r.height < 110) return false; // мелочь — только CSS-стекло
        if (r.width * r.height > 1280 * 1280) return false;
        if (r.bottom < -60 || r.top > vh + 60) return false; // офскрин — не тратим фильтр
        return true;
      })
      .sort((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return (rb.width * rb.height) - (ra.width * ra.height); })
      .slice(0, 6);
    els.forEach((el) => {
      try {
        const g = window.liquidGlass(el, OPTS);
        el.classList.add('lg-live');
        inst.push({ destroy() { try { g.destroy(); } catch {} el.classList.remove('lg-live'); el.style.backdropFilter = ''; el.style.webkitBackdropFilter = ''; } });
      } catch (e) {}
    });
    window.__lgApplied = inst.length;
  };
  window.__lgSweep = run;
  let moT = 0;
  const mo = new MutationObserver(() => { // только childList: class/hidden дёргаются постоянно (плеер, чипы) — это и лагало
    clearTimeout(moT);
    moT = setTimeout(() => { mo.disconnect(); try { run(); } catch {} setTimeout(() => { try { mo.observe(document.body, { childList: true, subtree: true }); } catch {} }, 300); }, 320);
  });
  try { mo.observe(document.body, { childList: true, subtree: true }); } catch {}
  setTimeout(run, 350);
  window.addEventListener('mirai-tier', () => setTimeout(run, 120));
})();



/* ── v80: PRO-фото на плашках + обложка «Мой поток» + серверные cards ── */
(function cardsAndPro(){
  const server = { heroCover: null, cardBg: null };
  window.__mirasCards = server;
  function applyCardBg() {
    const url = S.settings.cardWall || server.cardBg || '';
    document.querySelectorAll('.bcard.glass, .statcard.glass, .pcard.glass').forEach((el) => {
      if (!url || S.settings.darkCards) { el.style.backgroundImage = ''; el.classList.remove('gcardwall'); return; }
      el.style.backgroundImage = `linear-gradient(rgba(10,10,14,.45), rgba(10,10,14,.45)), url("${url}")`;
      el.classList.add('gcardwall');
    });
  }
  function applyHeroCover() {
    const img = document.getElementById('heroCoverImg');
    if (!img) return;
    const mine = S.settings.heroCover;
    if (mine === 'none') { img.hidden = true; return; }
    if (mine === '') { img.hidden = false; img.src = server.heroCover || '/brand/herocover.jpg'; return; }
    if (mine) { img.hidden = false; img.src = mine; return; }
    if (server.heroCover) { img.hidden = false; img.src = server.heroCover; return; }
    img.hidden = false; img.src = server.heroCover || '/brand/herocover.jpg';
  }
  window.__applyCardBg = applyCardBg;
  window.__applyHeroCover = applyHeroCover;
  fetch('/api/cards?r=' + Date.now(), { cache: 'no-store' }).then((r) => r.ok ? r.json() : null).then((d) => {
    if (!d) return;
    server.heroCover = d.heroCover || null;
    server.cardBg = d.cardBg || null;
    applyHeroCover(); applyCardBg();
  }).catch(() => {});
  // crop-модалка
  let cropSrc = null, cropOnDone = null, cropX = 0, cropY = 0, cropZ = 1;
  const stage = document.getElementById('cropStage'), cv = document.getElementById('cropCanvas');
  function drawCrop() {
    if (!cropSrc || !cv) return;
    const ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    const iw = cropSrc.width, ih = cropSrc.height;
    const base = Math.max(W / iw, H / ih) * cropZ;
    const w = iw * base, h = ih * base;
    cropX = Math.max(W - w, Math.min(0, cropX)); cropY = Math.max(H - h, Math.min(0, cropY));
    ctx.fillStyle = '#101014'; ctx.fillRect(0, 0, W, H);
    ctx.drawImage(cropSrc, cropX, cropY, w, h);
  }
  function openCrop(fileOrUrl, aspect, onDone) {
    const done = (img) => {
      cropSrc = img; cropX = 0; cropY = 0; cropZ = 1;
      cv.width = aspect >= 1 ? 640 : 360; cv.height = aspect >= 1 ? 360 : 640;
      cv.width = 640; cv.height = Math.round(640 / aspect);
      cropX = (cv.width - img.width) / 2; cropY = (cv.height - img.height) / 2;
      cropOnDone = onDone;
      document.getElementById('cropZoom').value = 1;
      document.getElementById('cropZO').value = '1.0×';
      const m = document.getElementById('cropModal');
      m.hidden = false; requestAnimationFrame(() => m.classList.add('open'));
      drawCrop();
    };
    if (typeof fileOrUrl === 'string') { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => done(im); im.src = fileOrUrl; }
    else fileOrUrl.arrayBuffer().then(async (ab) => { const bmp = await createImageBitmap(new Blob([ab])); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0); done(c); });
  }
  if (stage) {
    let drag = null;
    stage.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, cx: cropX, cy: cropY }; stage.setPointerCapture(e.pointerId); });
    stage.addEventListener('pointermove', (e) => { if (!drag) return; cropX = drag.cx + (e.clientX - drag.x); cropY = drag.cy + (e.clientY - drag.y); drawCrop(); });
    stage.addEventListener('pointerup', () => { drag = null; });
    document.getElementById('cropZoom').oninput = (e) => { cropZ = +e.target.value; document.getElementById('cropZO').value = cropZ.toFixed(1) + '×'; drawCrop(); };
    document.getElementById('cropCancel').onclick = () => { const m = document.getElementById('cropModal'); m.classList.remove('open'); setTimeout(() => { m.hidden = true; }, 220); };
    document.getElementById('cropApply').onclick = () => {
      const out = document.createElement('canvas');
      out.width = 720; out.height = Math.round(720 * cv.height / cv.width);
      const ictx = out.getContext('2d');
      const k = out.width / cv.width;
      ictx.drawImage(cv, 0, 0, out.width, out.height);
      void k; void ictx;
      const url = out.toDataURL('image/jpeg', .82);
      const m = document.getElementById('cropModal'); m.classList.remove('open'); setTimeout(() => { m.hidden = true; }, 220);
      cropOnDone && cropOnDone(url);
    };
  }
  function pickFile(cb) { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.onchange = () => { if (inp.files?.[0]) cb(inp.files[0]); }; inp.click(); }
  const isPro = () => !!(S.pro || S.owner || S.mod);
  const proUI = () => {
    const lock = document.getElementById('proLockHint');
    const on = isPro();
    if (lock) lock.style.display = on ? 'none' : 'block';
    const wl = document.getElementById('proWallDel');
    if (wl) wl.hidden = !S.settings.cardWall;
  };
  window.__proUI = proUI;
  const bind = (id, fn) => { const b = document.getElementById(id); if (b && !b.dataset.pb) { b.dataset.pb = '1'; b.onclick = fn; } };
  const need = () => { if (!isPro()) { toast('Свои обои плашек доступны с PRO'); return false; } return true; };
  bind('proWallBtn', () => { if (!need()) return; pickFile((f) => openCrop(f, 1.6, (url) => { S.settings.cardWall = url; saveSettingsDebounced(); applyCardBg(); proUI(); toast('Фон плашек обновлён'); haptic('success'); })); });
  bind('proCoverBtn', () => { if (!need()) return; pickFile((f) => openCrop(f, 1, (url) => { S.settings.heroCover = url; saveSettingsDebounced(); applyHeroCover(); toast('Обложка обновлена'); haptic('success'); })); });
  bind('proWallDel', () => { if (!need()) return; S.settings.cardWall = ''; saveSettingsDebounced(); applyCardBg(); proUI(); toast('Обычный фон плашек'); haptic('medium'); });
  bind('proCoverDel', () => { if (!need()) return; S.settings.heroCover = ''; saveSettingsDebounced(); applyHeroCover(); toast('Стандартная обложка'); haptic('medium'); });
  window.addEventListener('mirai-me', proUI);
  setTimeout(() => { applyHeroCover(); applyCardBg(); proUI(); }, 300);
})();

/* ── v80: интеграция нижней панели (bar.js) ── */
(function barGlue(){
  const X = document.getElementById('islandX');
  if (!X) return;
  X.onclick = () => {
    haptic('light');
    if (S.trackOpen) closeTrack();
    try { saveProgress(); } catch {}
    try { S.audio.pause(); } catch {}
    S.cur = null; S.state = 'idle'; S.playing = false;
    refreshHomeHistory();
    window.MirasBar && window.MirasBar.close();
    const mt = document.getElementById('miniTitle'); if (mt) mt.textContent = 'Miras';
    const ma = document.getElementById('miniArtist'); if (ma) ma.textContent = 'музыка, которая рядом';
    const mi = document.getElementById('miniImg'); if (mi) { mi.hidden = true; mi.removeAttribute('src'); }
  };
  const oldEnded = S.audio;
  oldEnded.addEventListener('ended', () => { setTimeout(() => { if (!S.queue || !S.queue.length || (S.qi || 0) >= S.queue.length - 1) { window.MirasBar && window.MirasBar.close(); } }, 400); });
  const _openTrack0 = openTrack;
  void _openTrack0;
  setInterval(() => { try { window.MirasBar && window.MirasBar.setPlayPaused(S.audio.paused); } catch {} }, 300);
})();
/* ── perf HUD: ?perf=1 или localStorage.miraiPerfHud=1 ── */
(function perfHud(){
  const on = new URLSearchParams(location.search).has('perf') || localStorage.getItem('miraiPerfHud') === '1';
  if (!on) return;
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;z-index:99999;top:6px;right:6px;background:rgba(0,0,0,.78);color:#0f0;font:11px/1.5 monospace;padding:8px 10px;border-radius:10px;pointer-events:auto;white-space:pre';
  document.body.appendChild(d);
  setInterval(() => {
    const p = window.__miraiPerf || {};
    d.textContent = 'FPS ' + (p.fps || 0) + '\nTier ' + (p.tier || '?') + '\nLT ' + (p.longTasks || 0) + '\nHeap ' + (p.heapMB || 0) + 'MB';
  }, 500);
  d.onclick = () => { localStorage.setItem('miraiPerfHud', '0'); d.remove(); };
})();

/* ── Service Worker: shell + обложки + API-чтения (SWR) ── */
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
})();
