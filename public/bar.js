/* Miras bar.js v1 — нижняя панель: ОДНА стеклянная капля (диск + пилюля + диск),
   жидкие шейки через численное объединение + гауссово сглаживание; пружины по параметрам.
   Единицы: 390-пространство референса; обёртка .ibar-in масштабируется под ширину экрана.
   Координаты: x от центра (0), y: 0 = центр линии дисков, вниз +. */
(function () {
  'use strict';
  const SPRING = { k: 300, c: 22 };
  const PLAYER = { discOff: 122.7, capOff: 76.8, hp: 26, cy: 0, fr: 3.3, neckH: 12.1, neckX: 95.7, neckW: 16, neckFlat: 9.5 };
  const EMPTY  = { discOff: 42.6,  capOff: 36,   hp: 6.5, cy: 20, fr: 4.6, neckH: 6.55, neckX: 0, neckW: 17, neckFlat: 8 };
  const DISC_R = 26.5;
  const CY = 2 + DISC_R; // центр линии дисков от низа обёртки

  const island = document.getElementById('island');
  if (!island || island.dataset.bar !== 'v2') return;
  if (island.dataset.barInit) return;
  island.dataset.barInit = '1';

  // ── обёртка 390-пространства ──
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
    '<linearGradient id="ibRim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b4b4bc"/><stop offset=".5" stop-color="#9a9aa2"/><stop offset="1" stop-color="#8b8b93"/></linearGradient>' + '<linearGradient id="ibShell" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="#4e4f55"/><stop offset="1" stop-color="#36373c"/></linearGradient>' +
    '<linearGradient id="ibShim" x1="0" y1="0" x2="1" y2="0">' +
    '<stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>';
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
    e.setAttribute('fill', 'rgba(0,0,0,.22)');
    e.setAttribute('filter', 'blur(5px)');
  });
  svg.appendChild(glassPath);
  svg.appendChild(neckShadeL);
  svg.appendChild(neckShadeR);
  svg.appendChild(rimPath);
  svg.appendChild(shimPath);

  // ── состояние/пружины ──
  const P = Object.assign({}, EMPTY, { v: {} });
  ['discOff', 'capOff', 'hp', 'cy', 'fr', 'neckH', 'neckX', 'neckW', 'neckFlat'].forEach((k) => { P[k] = EMPTY[k]; P.v[k] = 0; });
  const target = Object.assign({}, EMPTY);
  let content = 0;
  let shimmerX = 0;

  // ── путь: численное объединение + жидкий шейный бленд (полка с S-переходами) ──
  function buildPath(p) {
    const STEP = 1;
    const X0 = -(p.discOff + DISC_R), X1 = -X0;
    const N = Math.ceil((X1 - X0) / STEP) + 1;
    const top = new Array(N), bot = new Array(N);
    const capL = -p.capOff, capR = p.capOff, hp = p.hp, cy = p.cy;
    for (let i = 0; i < N; i++) {
      const x = X0 + i * STEP;
      let hD = 0; // диски: вокруг центр-линии
      for (const D of [-p.discOff, p.discOff]) {
        const dx = Math.abs(x - D);
        if (dx <= DISC_R) hD = Math.max(hD, Math.sqrt(DISC_R * DISC_R - dx * dx));
      }
      let hP = 0; // пилюля/мост: вокруг cy
      if (x >= capL - hp && x <= capR + hp) {
        if (x < capL) { const dx = capL - x; hP = Math.sqrt(hp * hp - dx * dx); }
        else if (x > capR) { const dx = x - capR; hP = Math.sqrt(hp * hp - dx * dx); }
        else hP = hp;
      }
      // шейный бленд на пилюле: полка neckH у ±neckX (PLAYER режет кап-дуги; EMPTY — мост)
      for (const sx of [-1, 1]) {
        const xW = sx * p.neckX;
        if (p.neckX === 0 && sx === 1) continue;
        const d = Math.abs(x - xW);
        if (d >= p.neckW) continue;
        const t = Math.min(1, d / p.neckW);
        const w = 0.5 + 0.5 * Math.cos(Math.PI * t);
        hP = w * p.neckH + (1 - w) * hP;
      }
      top[i] = Math.min(-hD, cy - hP);
      bot[i] = Math.max(hD, cy + hP);
    }
    const sig = 1.3;
    const K = 4;
    gauss(top, K, sig); gauss(bot, K, sig);
    let d = 'M' + f(X0) + ' ' + f(top[0]);
    for (let i = 1; i < N; i++) d += 'L' + f(X0 + i * STEP) + ' ' + f(top[i]);
    for (let i = N - 1; i >= 0; i--) d += 'L' + f(X0 + i * STEP) + ' ' + f(bot[i]);
    return d + 'Z';
    function f(n) { return Math.round(n * 10) / 10; }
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

  // ── кадр ──
  let last = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    const MAXD = { discOff: 2.4, capOff: 2.4, hp: 1.3, cy: 1.3, fr: 2.4, neckH: 1.3, neckX: 2.4, neckW: 2.4, neckFlat: 2.4 }; // ≤12 ref px на кромку за кадр
    for (const k of ['discOff', 'capOff', 'hp', 'cy', 'fr', 'neckH', 'neckX', 'neckW', 'neckFlat']) {
      const v0 = P.v[k];
      let nv = P[k] + v0 * dt + (SPRING.k * (target[k] - P[k]) - SPRING.c * v0) * dt * dt;
      const md = typeof MAXD === 'number' ? MAXD : MAXD[k] || 2.4;
      nv = Math.max(P[k] - md, Math.min(P[k] + md, nv));
      P.v[k] = (nv - P[k]) / dt;
      P[k] = nv;
    }
    content += ((target.hp > 20 ? 1 : 0) - content) * Math.min(1, dt * 6.5);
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
    // DOM-позиции (390-пространство)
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
    // мерцание обода: 70° дуга, цикл 7с + следование за пальцем
    try {
      const L = frame.pathLen || (frame.pathLen = rimPath.getTotalLength());
      const arc = Math.min(L * 0.19, L);
      const ph = ((now % 7000) / 7000) * (L + arc) - arc / 2 + shimmerX;
      shimPath.setAttribute('stroke-dasharray', arc + ' ' + (L - arc + 1));
      shimPath.setAttribute('stroke-dashoffset', (-ph).toFixed(1));
      shimPath.setAttribute('opacity', '0.45');
    } catch (e) {}
  }
  island.addEventListener('pointermove', (e) => {
    const r = island.getBoundingClientRect();
    shimmerX = ((e.clientX - r.left) / r.width - 0.5) * 140;
  });
  island.addEventListener('pointerleave', () => { shimmerX = 0; });

  function fit() {
    const k = Math.min(1.11, island.clientWidth / 390);
    wrap.style.transform = 'scale(' + k.toFixed(4) + ')';
  }
  window.addEventListener('resize', fit);
  fit();

  // ── API ──
  function setTo(state) { Object.assign(target, state); }
  window.MirasBar = {
    player() { setTo(PLAYER); },
    close() { setTo(EMPTY); },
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
