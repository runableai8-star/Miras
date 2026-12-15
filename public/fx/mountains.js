// Mirai FX: mountains
const TAU = Math.PI * 2;
const rnd = (e) => { // deterministic per-engine rng
  e._r = (e._r || 1234567) * 1103515245 + 12345 % 2147483647;
  let x = (e._r >>> 0) / 4294967295;
  return x;
};
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
export default { init, draw };

function init(e) { e._layers = e.tier === 'low' ? 3 : 5; }
function draw(e, cx, w, h) {
  const [c1, c2] = e.pal, P = e.params;
  const spec = e.spectrum;
  for (let L = e._layers - 1; L >= 0; L--) {
    const t = L / e._layers;
    const yBase = h * (.42 + t * .5);
    const amp = h * (.16 - t * .1) * P.intensity;
    cx.beginPath(); cx.moveTo(0, h);
    const step = e.tier === 'low' ? 16 : 32;
    for (let i = 0; i <= step; i++) {
      const idx = Math.floor(i / step * 48);
      const f = spec ? (spec[idx + L * 3] || 0) / 255 : Math.abs(Math.sin(i * .55 + e.t * (1 - t * .5) + L)) * .7;
      const x = i / step * w;
      const y = yBase - (Math.sin(i * .8 + L * 2 + e.t * .3) * .3 + .7) * f * amp;
      cx.lineTo(x, y);
    }
    cx.lineTo(w, h); cx.closePath();
    const c = mix(c1, c2, 1 - t);
    cx.fillStyle = rgba(c, .16 + (1 - t) * .3);
    cx.fill();
  }
}
