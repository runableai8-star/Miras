// Mirai FX core — one loop, one canvas, DPR-capped, sprite-based, lazy effect modules
(function () {
  const META = {
    aurora:    { name: 'Aurora Waves',       free: true,  tx: 'line-fade',   desc: 'Слои мягких лент в цветах обложки' },
    softglow:  { name: 'Soft Glow Particles',free: true,  tx: 'word-glow',   desc: 'Светящиеся частицы плывут вверх' },
    pulse:     { name: 'Pulse Rings',        tx: 'pop',         desc: 'Тонкие кольца на каждый удар' },
    mercury:   { name: 'Liquid Mercury',     tx: 'chrome',      desc: 'Металлические капли дышат басом' },
    ribbons:   { name: 'Neon Ribbons',       tx: 'neon',        desc: 'Неоновые ленты по спектру' },
    starfield: { name: 'Starfield Drift',    tx: 'depth',       desc: 'Звёзды летят сквозь глубину' },
    bloom:     { name: 'Cover Bloom',        tx: 'mask',        desc: 'Обложка как сцена, пульс на бите' },
    mountains: { name: 'Spectrum Mountains', tx: 'rise',        desc: 'Горные хребты из частот' },
    ink:       { name: 'Ink Bleed',          tx: 'ink',         desc: 'Чернила расплываются в воде' },
    fireflies: { name: 'Fireflies',          tx: 'sparkle',     desc: 'Светлячки блуждают и мерцают' },
    orbit:     { name: 'Orbit Dust',         tx: 'orbit',       desc: 'Пыль на орбитах, ускорение на бите' },
    prism:     { name: 'Prism Shards',       tx: 'slice',       desc: 'Осколки стекла дробятся на бите' },
    grid:      { name: 'Heartbeat Grid',     tx: 'mono',        desc: 'Сетка точек пульсирует от удара' },
    veins:     { name: 'Lightning Veins',    tx: 'flash',       desc: 'Молнии вспыхивают на снейре' },
    radial:    { name: 'Radial Bars',        tx: 'center-pulse',desc: 'Спектр вокруг центра' },
    ripple:    { name: 'Ripple Rain',        tx: 'drip',        desc: 'Капли и круги на тёмной воде' },
    nebula:    { name: 'Nebula Drift',       tx: 'chrome',      desc: 'Облака туманности в цветах обложки' },
    eclipse:   { name: 'Eclipse Corona',     tx: 'neon',        desc: 'Затмение с пульсирующей короной' },
    silk:      { name: 'Silk Ribbons',       tx: 'slide',       desc: 'Шёлковые ленты плывут по ветру' },
    halo:      { name: 'Halo Spectrum',      tx: 'mono',        desc: 'Спектр-нимб вокруг центра, бьёт с басом' },
    glyph:     { name: 'Glyph Mosaic',       tx: 'chrome',      desc: 'Сине-белая мозаика глифов как на генеративных обоях' },
  };

  // pre-rendered glow sprite (radial falloff) — no ctx.shadowBlur anywhere
  function makeGlow(size, inner, outer) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(size/2, size/2, 0, size/2, size/2, size/2);
    g.addColorStop(0, inner); g.addColorStop(.4, outer); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, size, size);
    return c;
  }

  function hex2rgb(h) { const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(h || ''); return m ? [parseInt(m[1],16), parseInt(m[2],16), parseInt(m[3],16)] : [61,107,255]; }
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const mix = (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];

  class Engine {
    constructor(canvas) {
      this.cv = canvas;
      this.cx = canvas.getContext('2d', { alpha: false });
      this.current = null; // эффект выключен, пока юзер сам не выбрал — фон плеера чёрный
      this.mod = null;
      this.params = { color: 0, intensity: .7, speed: 1, sensitivity: .7, density: .7 };
      this.pal = [[255,255,255], [190,190,200]];
      this.level = 0; this.bass = 0; this.spectrum = null;
      this.energy = 0; this.pulse = 0;
      this.beatAt = -9; this.beatFlash = 0; this.lastBeat = 0;
      this.avg = .18; this.snap = 0; this.snareAvg = .1;
      this.t = 0; this.t0 = performance.now();
      this.fps = 60; this._frames = 0; this._ft = 0;
      this.tier = 'high';
      this.running = false; this.visible = false; this.docHidden = false;
      this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.glow = makeGlow(64, 'rgba(255,255,255,1)', 'rgba(160,190,255,.5)');
      this.softOrb = makeGlow(128, 'rgba(255,255,255,.9)', 'rgba(140,170,255,.35)');
      this._raf = 0; this._an = null; this._anBuf = null; this._anAt = 0;
      this._resize = this._resize.bind(this); this._loop = this._loop.bind(this);
      addEventListener('resize', this._resize, { passive: true });
      document.addEventListener('visibilitychange', () => { this.docHidden = document.hidden; this._govern(); });
      this._resize();
    }
    attachAnalyser(an) { this._an = an; this._anBuf = new Uint8Array(an.frequencyBinCount); }
    setTier(t) { this.tier = t; this._resize(); if (this.mod && this.mod.init) { try { this.mod.init(this, this.w, this.h); } catch (e) { this.mod = null; } } }
    _resize() {
      const cap = this.tier === 'high' ? 1.5 : this.tier === 'medium' ? 1 : .75;
      const dpr = Math.min(devicePixelRatio || 1, cap) * (this.tier === 'low' ? .75 : 1);
      const w = this.cv.clientWidth || innerWidth, h = this.cv.clientHeight || innerHeight;
      this.cv.width = Math.max(2, Math.floor(w * dpr));
      this.cv.height = Math.max(2, Math.floor(h * dpr));
      this.cx.setTransform(this.cv.width / w, 0, 0, this.cv.height / h, 0, 0);
      this.w = w; this.h = h;
      if (this.mod && this.mod.resize) this.mod.resize(this);
    }
    async setEffect(id, params) {
      if (!META[id]) return; // неизвестный эффект игнорируем, остаёмся на чёрном
      this.current = id;
      if (params) Object.assign(this.params, params);
      try { this.mod = await import(`/fx/${id}.js`); this.mod = this.mod.default; }
      catch { this.mod = null; }
      if (this.mod && this.mod.init) { try { this.mod.init(this, this.w, this.h); } catch (e) { this.mod = null; } }
      this._resize();
    }
    setParams(p) { Object.assign(this.params, p || {}); }
    setPalette(c1, c2) { this.pal = [hex2rgb(c1), hex2rgb(c2)]; }
    start() { this.visible = true; this._resize(); this._govern(); }
    stop() { this.visible = false; this._govern(); }
    _govern() {
      const shouldRun = this.visible && !this.docHidden && !this.reduced && this.tier !== 'static';
      if (shouldRun && !this.running) { this.running = true; this.t0 = performance.now(); this._last = this.t0; requestAnimationFrame(this._loop); }
      else if (!shouldRun && this.running) { this.running = false; cancelAnimationFrame(this._raf); this._drawStatic(); }
    }
    _readAnalyser(now) {
      const silentSynth = () => { // no music / paused -> keep the canvas alive synthetically
        const s = .5 + .5 * Math.sin(this.t * 2.2 * this.params.speed);
        this.bass = .3 + .35 * s; this.level = .28 + .3 * (1 - Math.abs(Math.sin(this.t * 1.1)));
        if (Math.sin(this.t * 2.2 * this.params.speed) > .93 && now - this.lastBeat > 300) this._beat(now);
        if (!this.spectrum) this.spectrum = new Uint8Array(64);
        for (let i = 0; i < 64; i++) this.spectrum[i] = Math.max(0, (Math.sin(this.t*2 + i*.4)*.5+.5) * 180 * (1 - i/80));
      };
      if (!this._an) { silentSynth(); return; }
      if (now - this._anAt < 33) return; // ≤30 reads/sec
      this._anAt = now;
      this._an.getByteFrequencyData(this._anBuf);
      let b = 0; for (let i = 1; i < 12; i++) b += this._anBuf[i];
      b /= 11 * 255;
      if (b < .008) { // silent analyser (paused/before play) -> synthetic drive
        this._silCnt = (this._silCnt || 0) + 1;
        if (this._silCnt > 20) { silentSynth(); return; }
      } else this._silCnt = 0;
      this.bass = b;
      this.level = this.level * .8 + b * .2;
      if (!this.spectrum || this.spectrum.length !== this._anBuf.length) this.spectrum = new Uint8Array(this._anBuf.length);
      this.spectrum.set(this._anBuf);
      if (b > this.avg * (1.22 + .3 * (1 - this.params.sensitivity)) + .05 && now - this.lastBeat > 180) this._beat(now);
      else this.avg = this.avg * .96 + b * .04;
    }
    _beat(now) {
      this.beatAt = this.t; this.lastBeat = now; this.beatFlash = 1;
    }
    _loop(now) {
      if (!this.running) return;
      const dt = Math.min(50, now - (this._last || now)); this._last = now;
      // frame-time accounting
      this._ft += dt; this._frames++;
      if (this._ft >= 1000) { this.fps = this._frames * 1000 / this._ft; this._frames = 0; this._ft = 0; onFps(this.fps); }
      this.t += dt / 1000 * this.params.speed;
      this._readAnalyser(now);
      this.beatFlash *= Math.max(0, 1 - dt / 260);
      // smooth envelopes available to every effect: energy (slow level), pulse (beat attack/decay)
      const L = this.level != null ? this.level : this.bass;
      this.energy = (this.energy == null ? L : this.energy) * (1 - Math.min(1, dt / 900)) + L * (dt / 900);
      this.pulse = Math.max(this.beatFlash, (this.pulse || 0) * Math.max(0, 1 - dt / 420));
      const cx = this.cx, w = this.w, h = this.h;
      cx.lineJoin = 'round'; cx.lineCap = 'round';
      cx.fillStyle = '#000'; cx.fillRect(0, 0, w, h);
      if (!this.current) { this._raf = requestAnimationFrame(this._loop); return; } // чёрный фон без эффекта
      if (this.mod && this.mod.draw) {
        try { this.mod.draw(this, cx, w, h); }
        catch { this.mod = null; } // упавший эффект → чёрный, без fallback-волн
      }
      if (this.previewCanvas && this._pmod && this._penv) {
        const pcx = this._pcx, pw = this.pw, ph = this.ph, env = this._penv;
        const dt = Math.max(8, Math.min(50, now - (this._pLast || now))); this._pLast = now;
        env.t += dt / 1000 * this.params.speed;
        const silent = this.level == null || this.level < .015;
        if (silent) { // no audio -> drive synthetically so the preview is always alive
          const s = .5 + .5 * Math.sin(env.t * 2.2);
          env.bass = .35 + .35 * s; env.level = .32 + .3 * s;
          env.spectrum = env.spectrum || this.spectrum;
          for (let i = 0; i < 64; i++) env.spectrum[i] = Math.max(0, (Math.sin(env.t * 2 + i * .4) * .5 + .5) * 180 * (1 - i / 80));
        } else {
          env.bass = this.bass; env.level = this.level;
          if (this.spectrum) { if (!env.spectrum || env.spectrum.length !== this.spectrum.length) env.spectrum = new Uint8Array(this.spectrum.length); env.spectrum.set(this.spectrum); }
        }
        env.energy = (env.energy == null ? env.level : env.energy) * .88 + env.level * .12;
        if (env.bass > .55 && env.t - env.beatAt > .3) { env.beatAt = env.t; env.beatFlash = 1; env.pulse = 1; }
        env.beatFlash *= Math.max(0, 1 - dt / 300); env.pulse = Math.max(env.beatFlash, (env.pulse || 0) * Math.max(0, 1 - dt / 460));
        pcx.fillStyle = '#000'; pcx.fillRect(0, 0, pw, ph);
        const [c1, c2] = this.pal;
        const g = pcx.createRadialGradient(pw / 2, ph * .42, 0, pw / 2, ph * .42, Math.max(pw, ph) * .75);
        g.addColorStop(0, `rgba(${c1[0]},${c1[1]},${c1[2]},${.10 + env.energy * .18})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        pcx.fillStyle = g; pcx.fillRect(0, 0, pw, ph);
        try { this._pmod.draw(env, pcx, pw, ph); } catch {}
      }
      this._raf = requestAnimationFrame(this._loop);
    }
    _fallbackDraw(cx, w, h) { // aurora-like default
      const [c1, c2] = this.pal;
      for (let i = 0; i < 3; i++) {
        const g = cx.createLinearGradient(0, h * (0.2 + i * .25), w, h);
        g.addColorStop(0, rgba(mix(c1, c2, i / 3), .28 + this.level * .3));
        g.addColorStop(1, 'rgba(0,0,0,0)');
        cx.fillStyle = g;
        const off = Math.sin(this.t * .6 + i) * h * .08;
        cx.beginPath(); cx.moveTo(0, h * (.25 + i * .22) + off);
        cx.quadraticCurveTo(w / 2, h * (.15 + i * .22) + off, w, h * (.3 + i * .2));
        cx.lineTo(w, h); cx.lineTo(0, h); cx.closePath(); cx.fill();
      }
    }
    _drawStatic() { // single frame when paused / hidden / reduced
      try { const cx = this.cx, w = this.w, h = this.h; cx.fillStyle = '#000'; cx.fillRect(0, 0, w, h);
        if (this.mod && this.mod.draw) this.mod.draw(this, cx, w, h); else this._fallbackDraw(cx, w, h);
      } catch {}
    }
    renderFrameInto(canvas, id) { // warm simulated preview for gallery cards (18 frames, synthetic beat)
      const x = canvas.getContext('2d');
      const dpr = Math.min(devicePixelRatio || 1, 1);
      const w = canvas.clientWidth || 300, h = canvas.clientHeight || 300;
      canvas.width = w * dpr; canvas.height = h * dpr; x.setTransform(dpr, 0, 0, dpr, 0, 0);
      x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
      const fake = { t: 0, w, h, level: .45, bass: .5, beatAt: -9, beatFlash: 0, energy: .4, pulse: 0, spectrum: this.spectrum, pal: this.pal, params: this.params, glow: this.glow, softOrb: this.softOrb, tier: 'high', rnd: () => Math.random() };
      x.lineJoin = 'round'; x.lineCap = 'round';
      return import(`/fx/${id}.js`).then(m => {
        try {
          if (m.default.init) m.default.init(fake, w, h);
          for (let i = 0; i < 18; i++) {
            fake.t += .05;
            const s = .5 + .5 * Math.sin(fake.t * 2.2);
            fake.bass = .35 + .35 * s; fake.level = .35 + .3 * s;
            fake.energy = fake.energy * .85 + fake.level * .15;
            if (s > .93 && fake.t - fake.beatAt > .3) { fake.beatAt = fake.t; fake.beatFlash = 1; fake.pulse = 1; }
            fake.beatFlash *= .8; fake.pulse *= .82;
            m.default.draw(fake, x, w, h);
          }
        } catch {}
      }).catch(() => {});
    }
    // live preview inside gallery for centered card only (draws THIS effect into that canvas)
    previewOn(canvas, id) {
      this.previewCanvas = canvas;
      this.previewId = id;
      this._pcx = canvas.getContext('2d');
      const dpr = Math.min(devicePixelRatio || 1, 1);
      const w = canvas.clientWidth || canvas.parentElement?.clientWidth || 300;
      const h = canvas.clientHeight || canvas.parentElement?.clientHeight || 300;
      canvas.width = Math.max(2, w * dpr); canvas.height = Math.max(2, h * dpr);
      this._pcx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
      this._pcx.lineJoin = 'round'; this._pcx.lineCap = 'round';
      this.pw = w; this.ph = h;
      const env = { t: 0, w, h, level: .45, bass: .5, beatAt: -9, beatFlash: 0, energy: .4, pulse: 0, spectrum: this.spectrum, pal: this.pal, params: this.params, glow: this.glow, softOrb: this.softOrb, tier: 'high', rnd: () => Math.random() };
      this._penv = env;
      import(`/fx/${id}.js`).then(m => {
        this._pmod = m.default;
        try { if (this._pmod && this._pmod.init) this._pmod.init(env, w, h); } catch { this._pmod = null; }
      }).catch(() => { this._pmod = null; });
      if (!this.running && this.previewCanvas) { this.running = true; this._last = performance.now(); requestAnimationFrame(this._loop); }
    }
    previewOff() { this.previewCanvas = null; this._pmod = null; this._penv = null; this._govern(); }
  }

  let onFps = () => {};
  const engine = new Engine(document.getElementById('lyrBg') || document.getElementById('fxCanvas'));
  window.MiraiFX = {
    engine,
    META,
    EFFECT_LIST: Object.entries(META).map(([id, m]) => ({ id, name: m.name, free: !!m.free, desc: m.desc, tx: m.tx })),
    DEFAULTS: { color: 0, intensity: .7, speed: 1, sensitivity: .7, density: .7 },
    setFpsHandler(fn) { onFps = fn; },
  };
  window.MirasFX = window.MiraiFX; // ребрендинг: app.js читает MirasFX
})();
