// Mirai FX: orbit
const TAU = Math.PI * 2;
const rnd = (e) => { // deterministic per-engine rng
  e._r = (e._r || 1234567) * 1103515245 + 12345 % 2147483647;
  let x = (e._r >>> 0) / 4294967295;
  return x;
};
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
export default { init, draw };

function init(e) {
  const n = e.tier === 'low' ? 30 : 70;
  e._o = Array.from({length: n}, (_, i) => ({ a: i / n * TAU, r: .12 + (i % 5) * .07, sp: .5 + (i % 3) * .35 }));
}
function draw(e, cx, w, h) {
  const [c1, c2] = e.pal, P = e.params;
  const cxp = w/2, cyp = h*.46;
  for (const o of e._o) {
    o.a += .012 * o.sp * (1 + (e.pulse || e.beatFlash || 0) * 3 * P.intensity);
    const x = cxp + Math.cos(o.a) * o.r * w * .8;
    const y = cyp + Math.sin(o.a) * o.r * w * .5;
    const c = mix(c1, c2, (o.r - .1) / .4);
    cx.globalAlpha = Math.min(1, .55 + (e.level || 0) * .5);
    const s = (2.2 + o.r * 6) * (1 + (e.pulse || 0) * .4);
    cx.drawImage(e.softOrb, x - s, y - s, s * 2, s * 2);
    cx.fillStyle = rgba(mix(c, [255, 255, 255], .3), .85);
    cx.beginPath(); cx.arc(x, y, Math.max(1, s * .22), 0, TAU); cx.fill();
  }
  cx.globalAlpha = 1;
  const cr = 18 + (e.bass || 0) * 22;
  cx.drawImage(e.softOrb, cxp - cr, cyp - cr, cr * 2, cr * 2);
}
