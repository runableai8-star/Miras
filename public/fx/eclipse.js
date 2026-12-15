// Mirai FX: Eclipse Corona — dark disc, rotating corona arcs, escaping flare particles
const TAU = Math.PI * 2;
export default { init, draw };

function init(e) { e._fl = []; }

function draw(e, cx, w, h) {
  const P = e.params, inten = P.intensity, s = P.speed;
  const [c1, c2] = e.pal;
  const cxp = w / 2, cyp = h * .40, R0 = Math.min(w, h) * .21;
  // corona: rotating arcs, speed/length follow level and beat
  cx.lineCap = 'round';
  const arcs = e.tier === 'low' ? 3 : 5;
  for (let i = 0; i < arcs; i++) {
    const a0 = e.t * (.25 + i * .12) * s + i * 1.26;
    const sweep = .9 + Math.sin(e.t * .9 * s + i) * .35 + e.beatFlash * .8;
    const rr = R0 * (1.28 + i * .13 + e.level * .16);
    cx.strokeStyle = rgba(i % 2 ? c2 : c1, (.12 + e.level * .3 + e.beatFlash * .25) * inten);
    cx.lineWidth = 2.2 - i * .3;
    cx.beginPath(); cx.arc(cxp, cyp, rr, a0, a0 + sweep); cx.stroke();
  }
  // disc with rim glow
  const g = cx.createRadialGradient(cxp, cyp, R0 * .55, cxp, cyp, R0 * (1.12 + e.beatFlash * .1));
  g.addColorStop(0, 'rgba(0,0,0,.92)');
  g.addColorStop(.78, 'rgba(0,0,0,.88)');
  g.addColorStop(.93, rgba(c1, (.55 + e.beatFlash * .4) * inten));
  g.addColorStop(1, rgba(c1, 0));
  cx.fillStyle = g;
  cx.beginPath(); cx.arc(cxp, cyp, R0 * (1.14 + e.beatFlash * .1), 0, TAU); cx.fill();
  // flare particles escaping the rim
  const n = Math.round(26 * (.4 + P.density * .9));
  while (e._fl.length < n) e._fl.push({ a: Math.random() * TAU, r: R0 * 1.05, v: .3 + Math.random() * .9, ph: e._fl.length });
  if (e._fl.length > n) e._fl.length = n;
  for (const p of e._fl) {
    p.r += p.v * s * (.6 + e.level * 2.2);
    if (p.r > Math.max(w, h) * .62) { p.r = R0 * 1.02; p.a = Math.random() * TAU; }
    const x = cxp + Math.cos(p.a) * p.r, y = cyp + Math.sin(p.a) * p.r;
    cx.fillStyle = rgba(p.ph % 2 ? c2 : c1, Math.max(0, .5 - p.r / Math.max(w, h)) * (.5 + e.level) * inten);
    cx.fillRect(x, y, 1.8, 1.8);
  }
}

function rgba(c, a) { return `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a))})`; }
