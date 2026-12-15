// Mirai FX: aurora
const TAU = Math.PI * 2;
const rnd = (e) => { // deterministic per-engine rng
  e._r = (e._r || 1234567) * 1103515245 + 12345 % 2147483647;
  let x = (e._r >>> 0) / 4294967295;
  return x;
};
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
export default { init, draw };

function init(e) { e._bands = []; }
function draw(e, cx, w, h) {
  const [c1, c2] = e.pal, P = e.params;
  const layers = e.tier === 'low' ? 2 : e.tier === 'medium' ? 3 : 4;
  for (let i = 0; i < layers; i++) {
    const amp = h * (.10 + i * .045) * (1 + e.bass * P.intensity);
    const y0 = h * (.30 + i * .16);
    const g = cx.createLinearGradient(0, y0 - amp, w, y0 + amp);
    const c = mix(c1, c2, i / layers);
    g.addColorStop(0, rgba(c, 0));
    g.addColorStop(.5, rgba(c, .30 + e.level * .25));
    g.addColorStop(1, rgba(c, 0));
    cx.fillStyle = g;
    cx.beginPath(); cx.moveTo(0, y0 + amp);
    for (let x = 0; x <= w; x += w / 14) {
      const y = y0 + Math.sin(x / w * TAU * (1.3 + i * .6) + e.t * (0.5 + i * .3)) * amp;
      cx.lineTo(x, y);
    }
    cx.lineTo(w, h); cx.lineTo(0, h); cx.closePath(); cx.fill();
  }
}
