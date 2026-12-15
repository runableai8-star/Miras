// Mirai FX: softglow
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
  const n = e.tier === 'high' ? 40 : e.tier === 'medium' ? 26 : 12;
  e._p = Array.from({length: n}, () => ({ x: Math.random()*1, y: Math.random(), s: .5+Math.random(), v: .12+Math.random()*.3, ph: Math.random()*TAU }));
}
function draw(e, cx, w, h) {
  const [c1, c2] = e.pal, P = e.params;
  const n = e._p.length;
  for (let i = 0; i < n; i++) {
    const p = e._p[i];
    p.y -= p.v * 0.016 * (0.6 + P.density);
    if (p.y < -0.05) { p.y = 1.05; p.x = Math.random(); }
    const tw = .55 + .45 * Math.sin(e.t * 2 + p.ph);
    const size = (12 + 38 * p.s) * (.7 + (e.pulse || e.beatFlash || 0) * .5) * P.intensity;
    cx.globalAlpha = Math.min(1, tw * (.55 + (e.level || .3) * .6));
    const c = mix(c1, c2, p.s);
    cx.drawImage(e.softOrb, p.x * w - size, p.y * h - size, size * 2, size * 2);
    cx.globalAlpha = 1;
  }
}
