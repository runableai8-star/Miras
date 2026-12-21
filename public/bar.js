/* Miras bar.js v4 — нижняя панель: ОДНА стеклянная капля (диск + пилюля + диск).
   Ровность v4: Catmull-Rom → кубические безье вместо полилинии, C1-гладкий шейный бленд
   (smoothstep вместо cos-полки), почти-критические пружины (без дребезга), velocity-лимиты,
   сон при скрытой вкладке, шаг сетки 3px + двойное гауссово сглаживание. */
(function () {
  'use strict';
  const SPRING = { k: 200, c: 26 };          // ζ≈0.92 — мягкий долёт без колебаний
  const VMAX  = { discOff: 260, capOff: 260, hp: 150, cy: 150, fr: 220, neckH: 140, neckX: 240, neckW: 240, neckFlat: 240 }; // px/s
  const PLAYER = { discOff: 122.7, capOff: 76.8, hp: 26, cy: 0, fr: 3.3, neckH: 12.1, neckX: 95.7, neckW: 18, neckFlat: 9.5 };
  const EMPTY  = { discOff: 42.6,  capOff: 36,   hp: 6.5, cy: 20, fr: 4.6, neckH: 6.55, neckX: 0, neckW: 17, neckFlat: 8 };
  const DISC_R = 26.5;
  const CY = 2 + DISC_R;

  const island = document.getElementById('island');
  if (!island || island.dataset.bar !== 'v2') return;
  if (island.dataset.barInit) return;
  island.dataset.barInit = '1';

  const wrap = document.createElement('div');
  wrap.className = 'ibar-in';
  const svg = document.getElementById('ibarShape');

  const discL = island.querySelector('[data-tab="home"]');
  const discR = island.querySelector('[data-tab="profile"]');
  const pill = document.getElementById('islandMini');
  const plate = pill ? pill.querySelector('.iplate') : null;
  const xbtn = document.getElementById('islandX');
  [svg, discL, discR, pill, xbtn].forEach((el) => { if (el) wrap.appendChild(el); });
  island.appendChild(wrap);

  const NS = 'http://www.w3.org/2000/svg';
  svg.setAttribute('viewBox', '-195 -63.5 390 92');
  const defs = document.createElementNS(NS, 'defs');
  defs.innerHTML =
    '<linearGradient id="ibRim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b4b4bc"/><stop offset=".5" stop-color="#9a9aa2"/><stop offset="1" stop-color="#8b8b93"/></linearGradient>' +
    '<linearGradient id="ibShell" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="#4e4f55"/><stop offset="1" stop-color="#36373c"/></linearGradient>' +
    '<linearGradient id="ibShim" x1="0" y1="0" x2="1" y2="0">' +
    '<stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".28"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>';
  svg.appendChild(defs);
  const clipPathEl = document.createElementNS(NS, 'clipPath');
  clipPathEl.setAttribute('id', 'ibClip');
  clipPathEl.setAttribute('clipPathUnits', 'userSpaceOnUse');
  const clipPathShape = document.createElementNS(NS, 'path');
  clipPathEl.appendChild(clipPathShape);
  svg.appendChild(clipPathEl);
  const glassPath = document.createElementNS(NS, 'path');
  glassPath.setAttribute('fill', 'url(#ibShell)');
  glassPath.setAttribute('fill-opacity', '.92');
  const rimPath = document.createElementNS(NS, 'path');
  rimPath.setAttribute('fill', 'none');
  rimPath.setAttribute('stroke', 'url(#ibRim)');
  rimPath.setAttribute('stroke-width', '1');
  const shimPath = document.createElementNS(NS, 'path');
  shimPath.setAttribute('fill', 'none');
  shimPath.setAttribute('stroke', 'url(#ibShim)');
  shimPath.setAttribute('stroke-width', '2.2');
  shimPath.setAttribute('stroke-linecap', 'round');
  const neckShadeL = document.createElementNS(NS, 'ellipse');
  const neckShadeR = document.createElementNS(NS, 'ellipse');
  [neckShadeL, neckShadeR].forEach((e) => {
    e.setAttribute('fill', 'rgba(0,0,0,.14)');
    e.setAttribute('filter', 'blur(7px)');
  });
  svg.appendChild(glassPath);
  svg.appendChild(neckShadeL);
  svg.appendChild(neckShadeR);
  svg.appendChild(rimPath);
  svg.appendChild(shimPath);

  const P = Object.assign({}, EMPTY, { v: {} });
  ['discOff', 'capOff', 'hp', 'cy', 'fr', 'neckH', 'neckX', 'neckW', 'neckFlat'].forEach((k) => { P[k] = EMPTY[k]; P.v[k] = 0; });
  const target = Object.assign({}, PLAYER);
  let content = 1;
  let shimmerX = 0;

  // ── сечение: объединение дисков и капсулы, шея — smoothstep-бленд (C1) ──
  function section(p) {
    const STEP = 3;
    const X0 = -(p.discOff + DISC_R + 4), X1 = -X0;
    const N = Math.ceil((X1 - X0) / STEP) + 1;
    const top = new Array(N), bot = new Array(N);
    const capL = -p.capOff, capR = p.capOff, hp = p.hp, cy = p.cy;
    for (let i = 0; i < N; i++) {
      const x = X0 + i * STEP;
      let hD = 0;
      for (const D of [-p.discOff, p.discOff]) {
        const dx = Math.abs(x - D);
        if (dx <= DISC_R) hD = Math.max(hD, Math.sqrt(DISC_R * DISC_R - dx * dx));
      }
      let hP = 0;
      if (x >= capL - hp && x <= capR + hp) {
        if (x < capL) { const dx = capL - x; hP = Math.sqrt(hp * hp - dx * dx); }
        else if (x > capR) { const dx = x - capR; hP = Math.sqrt(hp * hp - dx * dx); }
        else hP = hp;
      }
      for (const sx of [-1, 1]) {
        const xW = sx * p.neckX;
        if (p.neckX === 0 && sx === 1) continue;
        const d = Math.abs(x - xW);
        if (d >= p.neckW) continue;
        const t = Math.min(1, d / p.neckW);
        const w = t * t * (3 - 2 * t); // smoothstep: нулевая 1-я производная на краях → без изломов
        hP = w * p.neckH + (1 - w) * hP;
      }
      top[i] = Math.min(-hD, cy - hP);
      bot[i] = Math.max(hD, cy + hP);
    }
    // двойное мягкое сглаживание: убивает остаточные ступени, не мылят шею
    gauss(top, 5, 1.7); gauss(bot, 5, 1.7);
    gauss(top, 2, 1.1); gauss(bot, 2, 1.1);
    return { X0, X1, N, top, bot, STEP };
  }

  // ── путь: Catmull-Rom через точки → кубические безье (гладко в C1, без фасеток) ──
  function crToBezier(pts, closed) {
    const n = pts.length;
    if (n < 3) return '';
    let d = 'M' + f(pts[0][0]) + ' ' + f(pts[0][1]);
    const P0 = closed ? pts[n - 1] : pts[0];
    const Pn = closed ? pts[0] : pts[n - 1];
    for (let i = 0; i < n - 1; i++) {
      const p0 = i === 0 ? P0 : pts[i - 1];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = i + 2 > n - 1 ? Pn : pts[i + 2];
      const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
      const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
      d += 'C' + f(c1x) + ' ' + f(c1y) + ' ' + f(c2x) + ' ' + f(c2y) + ' ' + f(p2[0]) + ' ' + f(p2[1]);
    }
    return d + (closed ? 'Z' : '');
    function f(v) { return Math.round(v * 10) / 10; }
  }

  function buildPath(p) {
    const { X0, X1, N, top, bot, STEP } = section(p);
    const up = [], dn = [];
    for (let i = 0; i < N; i++) up.push([X0 + i * STEP, top[i]]);
    for (let i = N - 1; i >= 0; i--) dn.push([X0 + i * STEP, bot[i]]);
    // открытая цепочка: верх слева→направо + низ справа→налево, замыкаем Z
    return crToBezier(up.concat(dn), false) + 'Z';
  }

  function gauss(a, K, sig) {
    const kernel = [];
    let s = 0;
    for (let j = -K; j <= K; j++) { const w = Math.exp(-(j * j) / (2 * sig * sig)); kernel.push(w); s += w; }
    for (let j = 0; j < kernel.length; j++) kernel[j] /= s;
    const src = a.slice();
    const n = a.length;
    for (let i = 0; i < n; i++) {
      let acc = 0;
      for (let j = -K; j <= K; j++) acc += src[Math.min(n - 1, Math.max(0, i + j))] * kernel[j + K];
      a[i] = acc;
    }
  }

  let last = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    if (now - last < 8) return; // не чаще ~120fps
    last = now;
    if (document.hidden) { // сон: мгновенно догоняем цель, пути не строим
      for (const k of ['discOff', 'capOff', 'hp', 'cy', 'fr', 'neckH', 'neckX', 'neckW', 'neckFlat']) { P[k] = target[k]; P.v[k] = 0; }
      content += ((target.hp > 20 ? 1 : 0) - content) * Math.min(1, dt * 6.5);
      return;
    }
    let moving = false;
    for (const k of ['discOff', 'capOff', 'hp', 'cy', 'fr', 'neckH', 'neckX', 'neckW', 'neckFlat']) {
      const v0 = P.v[k];
      let nv = P[k] + v0 * dt + (SPRING.k * (target[k] - P[k]) - SPRING.c * v0) * dt * dt;
      const mv = VMAX[k] || 240;
      nv = Math.max(P[k] - mv * dt, Math.min(P[k] + mv * dt, nv)); // скорость ограничена, позиция не телепортируется
      P.v[k] = (nv - P[k]) / dt;
      if (Math.abs(nv - P[k]) > 1e-4) moving = true;
      P[k] = nv;
    }
    const cT = target.hp > 20 ? 1 : 0;
    content += (cT - content) * Math.min(1, dt * 6.5);
    if (Math.abs(content - cT) > 1e-3) moving = true;
    const key = P.discOff.toFixed(2) + '|' + P.hp.toFixed(2) + '|' + P.cy.toFixed(2) + '|' + P.capOff.toFixed(2) + '|' + P.fr.toFixed(2) + '|' + P.neckH.toFixed(2) + '|' + P.neckX.toFixed(2) + '|' + P.neckW.toFixed(2);
    [ [neckShadeL, -1], [neckShadeR, 1] ].forEach(([e, sx]) => {
      const nx = sx * P.neckX;
      const on = P.neckX === 0 ? sx === -1 : true;
      e.setAttribute('cx', nx.toFixed(1));
      e.setAttribute('cy', P.cy.toFixed(1));
      e.setAttribute('rx', Math.max(6, P.neckW * .9).toFixed(1));
      e.setAttribute('ry', Math.max(4, P.neckH * 1.35).toFixed(1));
      e.setAttribute('opacity', on ? '1' : '0');
    });
    if (key !== frame.lastKey) {
      frame.lastKey = key;
      const d = buildPath(P);
      glassPath.setAttribute('d', d);
      rimPath.setAttribute('d', d);
      shimPath.setAttribute('d', d);
      clipPathShape.setAttribute('d', d);
      frame.pathLen = 0;
    }
    if (moving || now - (frame.lastShim || 0) > 66) { // shimmer тикает редко
      frame.lastShim = now;
      try {
        const L = frame.pathLen || (frame.pathLen = rimPath.getTotalLength());
        const arc = Math.min(L * 0.19, L);
        const ph = ((now % 9000) / 9000) * (L + arc) - arc / 2 + shimmerX;
        shimPath.setAttribute('stroke-dasharray', arc + ' ' + (L - arc + 1));
        shimPath.setAttribute('stroke-dashoffset', (-ph).toFixed(1));
        shimPath.setAttribute('opacity', '0.3');
      } catch (e) {}
    }
    // DOM-позиции (390-пространство) — только когда реально движется (без style-recalc в простое)
    if (!moving && key === frame.domKey) return;
    frame.domKey = key;
    discL.style.left = (195 - P.discOff - DISC_R) + 'px';
    discR.style.left = (195 + P.discOff - DISC_R) + 'px';
    discL.style.bottom = (CY - DISC_R) + 'px';
    discR.style.bottom = (CY - DISC_R) + 'px';
    const pl = 195 - P.capOff - P.hp;
    const pr = 195 + P.capOff + P.hp;
    pill.style.left = pl + 'px';
    pill.style.width = (pr - pl) + 'px';
    pill.style.height = (P.hp * 2) + 'px';
    pill.style.bottom = (CY - P.cy - P.hp) + 'px';
    const c = Math.max(0, Math.min(1, (content - 0.45) / 0.55));
    if (plate) {
      plate.style.opacity = c.toFixed(3);
      plate.style.transform = 'scale(' + (0.8 + 0.2 * c).toFixed(3) + ')';
      pill.classList.toggle('on', c > 0.5);
    }
    if (xbtn) {
      xbtn.classList.toggle('on', c > 0.8);
      xbtn.style.left = (195 + 83.4) + 'px';
      xbtn.style.bottom = (CY + P.hp - 9.7) + 'px';
    }
  }
  island.addEventListener('pointermove', (e) => {
    const r = island.getBoundingClientRect();
    shimmerX = ((e.clientX - r.left) / r.width - 0.5) * 140;
  }, { passive: true });
  island.addEventListener('pointerleave', () => { shimmerX = 0; }, { passive: true });

  function fit() {
    const k = Math.min(1.11, island.clientWidth / 390);
    wrap.style.transform = 'scale(' + k.toFixed(4) + ')';
  }
  window.addEventListener('resize', fit, { passive: true });
  fit();

  function setTo(state) { Object.assign(target, state); }
  window.MirasBar = {
    player() { setTo(PLAYER); },
    close() { setTo(PLAYER); },
    setPlayPaused(paused) {
      const btn = wrap.querySelector('.iplay');
      if (btn) btn.classList.toggle('paused', !!paused);
    },
    setTab(name) {
      [discL, discR].forEach((b) => { if (b) b.classList.toggle('active', b.dataset.tab === name); });
    },
    state() { return target.hp > 20 ? 'player' : 'empty'; },
  };
  [discL, discR].forEach((b) => { if (b) b.addEventListener('click', () => window.MirasBar.setTab(b.dataset.tab)); });
  window.MirasBar.setTab('home');
  requestAnimationFrame(frame);
})();
