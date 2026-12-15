// Mirai FX: grid
const TAU = Math.PI * 2;
const rnd = (e) => { // deterministic per-engine rng
  e._r = (e._r || 1234567) * 1103515245 + 12345 % 2147483647;
  let x = (e._r >>> 0) / 4294967295;
  return x;
};
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
export default { init, draw };

function init(e) { e._gs = e.tier === 'low' ? 9 : 14; e._ripple = { x: .5, y: .45, t: -9 }; }
function draw(e, cx, w, h) {
  const P = e.params;
  if (e.beatFlash > .8) e._ripple.t = e.t;
  const gx = e._gs, gy = Math.max(6, Math.round(e._gs * h / w));
  const dx = w / gx, dy = h / gy;
  for (let ix = 0; ix < gx; ix++) for (let iy = 0; iy < gy; iy++) {
    const x = dx * (ix + .5), y = dy * (iy + .5);
    const dist = Math.hypot(x - e._ripple.x * w, y - e._ripple.y * h);
    const wave = Math.max(0, 1 - Math.abs(dist - (e.t - e._ripple.t) * w * .5) / (dx * 1.4));
    const base = .3 + .7 * Math.max(0, Math.sin(e.t * 1.4 + ix * .4 + iy * .3)) * (.35 + e.level * .65 * P.intensity);
    const r = (dx * .12) * (1 + wave * 3.2 + base);
    const c = mix(e.pal[0], e.pal[1], iy / gy);
    cx.fillStyle = rgba(c, .25 + base * .55 + wave * .4);
    cx.beginPath(); cx.arc(x, y, r, 0, TAU); cx.fill();
  }
}
