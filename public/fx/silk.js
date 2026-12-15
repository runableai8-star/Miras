// Mirai FX: Silk Ribbons — flowing bezier strands along a curl field.
// Adapted from MIT-licensed open-source flow-field visualizer patterns (see /licenses.txt).
const TAU = Math.PI * 2;
export default { init, draw };

function init(e) {
  const n = e.tier === 'low' ? 10 : e.tier === 'medium' ? 16 : 24;
  e._rib = Array.from({ length: n }, (_, i) => ({
    seed: i * 137.5,
    hueOff: i / n,
    len: e.tier === 'low' ? 14 : 22,
    pts: null,
  }));
}

// cheap value-noise (2 octaves sin hash) — deterministic per seed, smooth in t
function field(x, y, t, seed) {
  return (
    Math.sin(x * 1.7 + t * .5 + seed) * .55 +
    Math.sin(y * 2.3 - t * .35 + seed * .7) * .35 +
    Math.sin((x + y) * 1.1 + t * .8 + seed * 1.3) * .30
  );
}

function draw(e, cx, w, h) {
  const P = e.params, inten = P.intensity, s = P.speed;
  const [c1, c2] = e.pal;
  cx.lineCap = 'round';
  const boost = 1 + e.beatFlash * .9 + e.level * .7;
  for (const r of e._rib) {
    if (!r.pts) {
      r.pts = [];
      const y0 = (0.12 + (r.seed % 7) / 7 * .78) * h;
      for (let i = 0; i <= r.len; i++) r.pts.push({ x: (i / r.len) * w * 1.15, y: y0 });
    }
    // advance along flow field
    const t = e.t * s;
    for (let i = 0; i < r.pts.length; i++) {
      const p = r.pts[i];
      const a = field(p.x / w * 3, p.y / h * 3, t, r.seed) * TAU;
      const sp = (.5 + e.level * 1.6) * (0.6 + 0.4 * Math.sin(i * .4 + r.seed));
      p.x += Math.cos(a) * sp * 1.4;
      p.y += Math.sin(a) * sp * 1.1;
      if (p.x > w * 1.2) { p.x = -w * .15; p.y = (0.12 + Math.random() * .78) * h; }
    }
    // draw smooth strand with width/alpha falloff toward tail
    const col = r.hueOff < .5 ? c1 : c2;
    for (let i = 1; i < r.pts.length; i++) {
      const k = i / r.pts.length;
      cx.strokeStyle = rgba(col, (0.02 + k * .20 + e.beatFlash * .12) * inten * boost * .55);
      cx.lineWidth = .6 + k * 2.2 * (0.7 + P.density * .5);
      cx.beginPath();
      cx.moveTo(r.pts[i - 1].x, r.pts[i - 1].y);
      cx.lineTo(r.pts[i].x, r.pts[i].y);
      cx.stroke();
    }
    // glow head
    const head = r.pts[r.pts.length - 1];
    const g = cx.createRadialGradient(head.x, head.y, 0, head.x, head.y, 26 * boost);
    g.addColorStop(0, rgba(col, .30 * inten * boost));
    g.addColorStop(1, rgba(col, 0));
    cx.fillStyle = g;
    cx.beginPath(); cx.arc(head.x, head.y, 26 * boost, 0, TAU); cx.fill();
  }
}

function rgba(c, a) { return `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a))})`; }
