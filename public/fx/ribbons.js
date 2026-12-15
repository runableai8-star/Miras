// Mirai FX: ribbons
const TAU = Math.PI * 2;
const rnd = (e) => { // deterministic per-engine rng
  e._r = (e._r || 1234567) * 1103515245 + 12345 % 2147483647;
  let x = (e._r >>> 0) / 4294967295;
  return x;
};
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
export default { init, draw };

function init(e) { e._paths = e.tier === 'low' ? 2 : 4; }
function draw(e, cx, w, h) {
  const [c1, c2] = e.pal, P = e.params;
  const bands = e._paths;
  const spec = e.spectrum;
  for (let k = 0; k < bands; k++) {
    cx.beginPath();
    const yBase = h * (.3 + k * .15);
    for (let i = 0; i <= 24; i++) {
      const f = spec ? (spec[Math.floor(i / 24 * Math.min(40, spec.length/2))] || 0) / 255 : Math.abs(Math.sin(i * .6 + e.t + k));
      const x = i / 24 * w;
      const y = yBase + Math.sin(i * .5 + e.t * 1.4 + k * 2) * h * .05 * (1 + f * 2.2 * P.intensity) - f * h * .12;
      i ? cx.lineTo(x, y) : cx.moveTo(x, y);
    }
    const c = mix(c1, c2, k / bands);
    cx.strokeStyle = rgba(c, .75);
    cx.lineWidth = 2 + e.beatFlash * 2.5;
    cx.stroke();
    cx.strokeStyle = rgba(c, .18); cx.lineWidth = 7; cx.stroke(); // cheap glow pass
  }
}
