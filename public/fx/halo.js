// Mirai FX: Halo Spectrum — circular spectrum ring + orbiting sparks + center bloom.
// Adapted from MIT-licensed circular audio visualizer patterns (see /licenses.txt).
const TAU = Math.PI * 2;
export default { init, draw };

function init(e) {
  const n = e.tier === 'low' ? 40 : e.tier === 'medium' ? 56 : 72;
  e._sparks = Array.from({ length: 34 }, (_, i) => ({ a: (i / 34) * TAU, r: 1, v: .4 + Math.random() * 1.1, ph: Math.random() * TAU }));
  e._hist = new Array(n).fill(0);
}

function draw(e, cx, w, h) {
  const P = e.params, inten = P.intensity, s = P.speed;
  const [c1, c2] = e.pal;
  const cxp = w / 2, cyp = h * .40;
  const R0 = Math.min(w, h) * .19;
  const t = e.t;
  // spectrum: real analyser data or synthetic
  const n = e._hist.length;
  for (let i = 0; i < n; i++) {
    let v;
    if (e.spectrum) v = e.spectrum[Math.floor(i / n * 64)] / 255;
    else v = Math.max(0, Math.sin(t * 2.1 + i * .38) * .5 + .5) * (0.35 + e.level);
    e._hist[i] = e._hist[i] * .72 + v * .28;
  }
  // smooth ring path behind bars
  cx.strokeStyle = rgba(c1, (.10 + e.level * .18) * inten);
  cx.lineWidth = 2;
  cx.beginPath(); cx.arc(cxp, cyp, R0 * .92, 0, TAU); cx.stroke();
  // bars around circle
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU - Math.PI / 2 + t * .12 * s;
    const v = e._hist[i];
    const len = (4 + v * R0 * 1.05) * (0.55 + inten * .8);
    const rr0 = R0 * 1.02, rr1 = R0 * 1.02 + len;
    cx.strokeStyle = rgba(i % 4 < 2 ? c1 : c2, (.22 + v * .65) * inten);
    cx.lineWidth = Math.max(1.4, (TAU * rr1 / n) * .52);
    cx.beginPath();
    cx.moveTo(cxp + Math.cos(a) * rr0, cyp + Math.sin(a) * rr0);
    cx.lineTo(cxp + Math.cos(a) * rr1, cyp + Math.sin(a) * rr1);
    cx.stroke();
  }
  // center bloom on beat
  const bloom = R0 * (.5 + e.level * .35 + e.beatFlash * .5);
  const g = cx.createRadialGradient(cxp, cyp, 0, cxp, cyp, bloom);
  g.addColorStop(0, rgba(c2, (.16 + e.beatFlash * .3) * inten));
  g.addColorStop(1, rgba(c2, 0));
  cx.fillStyle = g;
  cx.beginPath(); cx.arc(cxp, cyp, bloom, 0, TAU); cx.fill();
  // orbiting sparks with trails
  for (const p of e._sparks) {
    p.a += (p.v * s * (.12 + e.level * .5)) * .16;
    const rr = R0 * (1.25 + Math.sin(t * .8 * s + p.ph) * .16 + e.beatFlash * .12);
    const x = cxp + Math.cos(p.a) * rr, y = cyp + Math.sin(p.a) * rr;
    const tx = cxp + Math.cos(p.a - .05) * rr, ty = cyp + Math.sin(p.a - .05) * rr;
    cx.strokeStyle = rgba(p.ph % 2 < 1 ? c2 : c1, (.20 + e.level * .3) * inten);
    cx.lineWidth = 1.2;
    cx.beginPath(); cx.moveTo(tx, ty); cx.lineTo(x, y); cx.stroke();
    cx.fillStyle = rgba(c2, (.35 + e.level * .4) * inten);
    cx.fillRect(x - .8, y - .8, 1.8, 1.8);
  }
}

function rgba(c, a) { return `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a))})`; }
