/*!
 * FlutedBG — живой фон Miras: сцены света за рифлёным стеклом (WebGL2).
 * На основе FLUTED LIGHT widget: ember · tide · mist · dusk · moss · night.
 * Режимы: 'cycle' (все по кругу с плавным перетеканием) | ключ сцены | null (выкл).
 * Оптимизация: 30fps, dpr 1 + авто-качество, пауза при скрытом табе, reduced-motion → статичный кадр.
 */
(function () {
  'use strict';

  const SCENES = {
    ember: { bg: '#121214', c1: '#FFB25E', c2: '#FF6B3A', k: 0 },
    tide:  { bg: '#ECEAE5', c1: '#3550E0', c2: '#9AA8F0', k: 1 },
    mist:  { bg: '#9D9FA3', c1: '#FFFFFF', c2: '#DCE3F0', k: 2 },
    dusk:  { bg: '#2A2F63', c1: '#E7C7FF', c2: '#FF9E7A', k: 3 },
    moss:  { bg: '#E9E8E2', c1: '#2F5D4C', c2: '#8FB5A3', k: 4 },
    night: { bg: '#0E0F12', c1: '#B9C8FF', c2: '#5C6FD6', k: 5 },
  };
  const ORDER = ['ember', 'tide', 'mist', 'dusk', 'moss', 'night'];
  const SLOT = 9;      // секунд на сцену в цикле
  const FADE = .3;     // доля слота на перетекание A→B
  const FLUTE = 8;     // ширина рифлёной полосы, px
  let FPS = 1000 / 30;

  let reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

  const VS = `#version 300 es
in vec2 aP;out vec2 vL;
void main(){vL=aP;gl_Position=vec4(aP.x*2.-1.,1.-aP.y*2.,0.,1.);}`;
  const FS = `#version 300 es
precision highp float;in vec2 vL;out vec4 o;
uniform vec2 uS;uniform float uP,uPow,uF,uA;uniform int uK;uniform vec3 uBg,uC1,uC2;
float g(vec2 d,vec2 s){d/=s;return exp(-dot(d,d));}
vec2 field(vec2 q){
  float p=uP;float a=0.,m=0.;
  if(uK==0){ /* ember: низкое пламя мерцает и поднимается */
    for(int i=0;i<4;i++){float fi=float(i);float ph=fract(p/6.2831853*2.+fi*.25);
      a+=g(q-vec2(.5+sin(p*3.+fi*2.)*.08,.86-ph*.55),vec2(.20-ph*.06,.16+ph*.10))*(1.-ph)*1.1;}
    a+=g(q-vec2(.5,.8),vec2(.34,.14));a*=1.-smoothstep(.82,1.,q.y)*.75;m=clamp(q.y*1.2-.1,0.,1.);}
  else if(uK==1){ /* tide: волна */
    float y=.56+sin(q.x*5.2-p*2.)*.12+sin(q.x*2.1+p)*.05;
    a=g(vec2(0.,q.y-y),vec2(1.,.16))*1.05+g(vec2(0.,q.y-y-.18),vec2(1.,.1))*.35;m=smoothstep(.3,.9,q.y);}
  else if(uK==2){ /* mist: дрейфующая полоса тумана */
    float y=.52+sin(p)*.16;a=g(vec2((q.x-.5)*.6,q.y-y),vec2(.5,.13))*1.1+g(q-vec2(.5+cos(p)*.2,y+.1),vec2(.2,.12))*.5;m=.3+.3*sin(p+q.x*3.);}
  else if(uK==3){ /* dusk: солнце садится и встаёт */
    float y=.42+.22*(.5-.5*cos(p));a=g(q-vec2(.5,y),vec2(.24,.20))*1.15;a+=g(vec2(0.,q.y-.82),vec2(1.,.08))*.6;m=smoothstep(.3,.75,y)*.9*smoothstep(.2,.9,q.y);}
  else if(uK==4){ /* moss: медленно дышащий столб */
    float k=.5-.5*cos(p*2.);a=g(q-vec2(.5,.56),vec2(.10+k*.20,.22+k*.12))*1.2;m=1.-k;}
  else{ /* night: луч маяка */
    float x=.5+sin(p)*.32;a=g(vec2(q.x-x,q.y-.52),vec2(.11,.30))*1.15+g(q-vec2(x,.52),vec2(.22,.12))*.35;m=abs(cos(p))*.6;}
  return vec2(clamp(a,0.,1.4),clamp(m,0.,1.));
}
void main(){
  vec2 px=vL*uS;
  /* рифлёное стекло: каждая полоса — цилиндрическая линза */
  float P=uF;float k=floor(px.x/P);float f=fract(px.x/P)-.5;
  float sx=(k+.5)*P-f*P*2.6;
  vec2 q=vec2(sx,px.y)/uS;
  vec2 F=field(q);F.x*=uPow;
  float core=1.-smoothstep(.18,.5,abs(f));
  float groove=smoothstep(.40,.5,abs(f));
  float a=F.x*(.35+.65*core);
  vec3 lc=mix(uC1,uC2,F.y);
  vec3 c=mix(uBg,lc,clamp(a,0.,1.));
  c=mix(c,c*.55+uBg*.2,groove*clamp(F.x*1.4,0.,1.)*.8);
  c+=vec3(1.)*.10*F.x*(1.-smoothstep(-.5,-.36,f))*step(f,0.);
  c=mix(c,c*.94,groove*.5);
  o=vec4(c,uA);
}`;

  let host = null, canvas = null, gl = null, U = null, fallback = null;
  let mode = null;          // null | 'cycle' | scene key
  let raf = 0, t = 0, last = 0, lastDraw = 0, hidden = false;
  let Q = 1, gN = 0, gA = 0, gL = 0, gS = 0, resized = true;

  function makeGL(cv) {
    let g2 = null;
    try { g2 = cv.getContext('webgl2', { antialias: false, premultipliedAlpha: false, powerPreference: 'low-power' }); } catch {}
    if (!g2) return null;
    try { // софтверный GL (SwiftShader/Software) — fullscreen-шейдер на CPU = лаги, фолбэчим на CSS
      const ext = g2.getExtension('WEBGL_debug_renderer_info');
      const rd = String(g2.getParameter(g2.RENDERER) || '') + ' ' + (ext ? String(g2.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '');
      if (/swiftshader|software|basic render|llvmpipe/i.test(rd)) return null;
    } catch {}
    const sh = (ty, src) => { const x = g2.createShader(ty); g2.shaderSource(x, src); g2.compileShader(x); return x; };
    const pr = g2.createProgram();
    g2.attachShader(pr, sh(g2.VERTEX_SHADER, VS)); g2.attachShader(pr, sh(g2.FRAGMENT_SHADER, FS));
    g2.linkProgram(pr);
    if (!g2.getProgramParameter(pr, g2.LINK_STATUS)) return null;
    g2.useProgram(pr);
    const vb = g2.createBuffer(); g2.bindBuffer(g2.ARRAY_BUFFER, vb);
    g2.bufferData(g2.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), g2.STATIC_DRAW);
    const lo = g2.getAttribLocation(pr, 'aP'); g2.enableVertexAttribArray(lo); g2.vertexAttribPointer(lo, 2, g2.FLOAT, false, 0, 0);
    const un = {}; ['uS', 'uP', 'uPow', 'uF', 'uA', 'uK', 'uBg', 'uC1', 'uC2'].forEach(n => un[n] = g2.getUniformLocation(pr, n));
    return { g: g2, un };
  }

  let draws = 0;
  function drawPass(k, pow, p, alpha) {
    const sc = SCENES[k]; if (!sc) return;
    draws++;
    gl.uniform1i(U.uK, sc.k);
    gl.uniform1f(U.uP, p); gl.uniform1f(U.uPow, pow); gl.uniform1f(U.uA, alpha);
    gl.uniform3fv(U.uBg, hex(sc.bg)); gl.uniform3fv(U.uC1, hex(sc.c1)); gl.uniform3fv(U.uC2, hex(sc.c2));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function size() {
    if (!canvas || !gl) return;
    const w = host.clientWidth || innerWidth, h = host.clientHeight || innerHeight;
    canvas.width = Math.max(2, Math.round(w * Q)); canvas.height = Math.max(2, Math.round(h * Q));
    gl.viewport(0, 0, canvas.width, canvas.height);
    resized = false;
  }

  // авто-качество: кадры дольше 34мс → снижаем разрешение (до 0.5)
  const gov = (now) => {
    if (!gS) gS = now;
    const d = now - gL; gL = now;
    if (now - gS < 1600) return false;
    if (d > 0 && d < 1600) { gA += d; gN++; }
    if (gN < 40 && gA < 1600) return false;
    const avg = gA / gN; gN = 0; gA = 0;
    if (avg > 34 && Q > .5) { Q = Math.max(.5, Q * .8); return true; }
    return false;
  };

  function frame(now) {
    raf = 0;
    if (hidden || !mode || !gl) return;
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    if (now - lastDraw < FPS) { raf = requestAnimationFrame(frame); return; }
    lastDraw = now;
    if (resized || gov(now)) size();
    if (!reduce) t += dt;
    const p = (t % SLOT) / SLOT * Math.PI * 2;
    if (mode === 'cycle') {
      const tt = t / SLOT;
      const iA = Math.floor(tt) % ORDER.length;
      const frac = tt - Math.floor(tt);
      const fade = frac > 1 - FADE ? (frac - (1 - FADE)) / FADE : 0;
      const iB = (iA + 1) % ORDER.length;
      drawPass(ORDER[iA], 1, p, 1);
      if (fade > 0) {
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        drawPass(ORDER[iB], 1, (p + Math.PI) % (Math.PI * 2), fade * fade * (3 - 2 * fade));
        gl.disable(gl.BLEND);
      }
    } else {
      drawPass(mode, 1, p, 1);
    }
    raf = requestAnimationFrame(frame);
  }

  function stop() { if (raf) { cancelAnimationFrame(raf); raf = 0; } }
  const drawsN = () => draws;

  function killFallback() { if (fallback) { fallback.remove(); fallback = null; } }

  function build() {
    host = document.getElementById('wallpaper');
    if (!host) return false;
    killFallback();
    if (canvas) {
      if (canvas.parentNode !== host) host.insertBefore(canvas, host.firstChild); // после off→on canvas отвязан
      if (!gl) { const ctx = makeGL(canvas); if (!ctx) { canvas.remove(); canvas = null; } else { gl = ctx.g; U = ctx.un; } }
      resized = true;
      return true;
    }
    canvas = document.createElement('canvas');
    canvas.id = 'flutedBg';
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;z-index:2;';
    host.insertBefore(canvas, host.firstChild);
    const ctx = makeGL(canvas);
    if (!ctx) { // WebGL2 нет → CSS-фолбэк (анимированный градиент на transform/opacity)
      gl = null; U = null;
      canvas.remove(); canvas = null;
      fallback = document.createElement('div');
      fallback.className = 'fluted-fallback fx-' + (mode === 'cycle' ? 'cycle' : mode);
      fallback.style.zIndex = '2';
      host.insertBefore(fallback, host.firstChild);
      return true;
    }
    gl = ctx.g; U = ctx.un;
    resized = true;
    return true;
  }

  function start() {
    stop();
    if (!mode) return;
    if (reduce) { last = performance.now(); size(); if (gl) drawPass(mode === 'cycle' ? 'night' : mode, 1, 1.2, 1); return; }
    last = performance.now(); lastDraw = 0; gS = 0; gL = 0; gN = 0; gA = 0;
    raf = requestAnimationFrame(frame);
  }

  function set(m) {
    const next = m && (SCENES[m] ? m : (m === 'cycle' ? 'cycle' : null)) || null;
    if (next === mode) return;
    mode = next;
    if (!mode) { stop(); if (canvas) { canvas.remove(); } killFallback(); return; }
    if (!build()) return;
    start();
  }

  document.addEventListener('visibilitychange', () => {
    hidden = document.hidden;
    if (hidden) stop(); else if (mode) start();
  });
  let rsT = 0;
  addEventListener('resize', () => { clearTimeout(rsT); rsT = setTimeout(() => { resized = true; if (mode && gl && reduce) start(); }, 180); }, { passive: true });

  // адаптация под слабые устройства: medium → 20fps, low → статичный кадр (без постоянной WebGL-анимации)
  const baseReduce = reduce;
  window.addEventListener('mirai-tier', (e) => {
    const t = e.detail;
    FPS = 1000 / (t === 'high' ? 30 : 20);
    const wasReduce = reduce; reduce = baseReduce || t === 'low';
    if (reduce !== wasReduce && mode && gl) start();
  });

  // hold: пока открыт «Изменить фон» — 12fps и половинное разрешение, чтобы UI не лагал
  let tierFPS = null;
  function hold(on) {
    if (on) { if (tierFPS === null) tierFPS = FPS; FPS = 1000 / 12; Q = Math.min(Q, .5); }
    else if (tierFPS !== null) { FPS = tierFPS; tierFPS = null; Q = 1; }
    resized = true;
  }
  window.FlutedBG = { set, hold, get: () => mode, draws: drawsN, scenes: ORDER };
})();
