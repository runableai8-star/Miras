// Mirai FX: ink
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
  e._blots = Array.from({length: e.tier === 'low' ? 5 : 9}, () => ({ x: Math.random(), y: Math.random(), r: .05+Math.random()*.12, v: .2+Math.random()*.6 }));
}
function draw(e, cx, w, h) {
  const [c1, c2] = e.pal, P = e.params;
  for (const b of e._blots) {
    b.r += .0007 * (1 + e.bass * 3 * P.intensity);
    const c = mix(c1, c2, b.y);
    const g = cx.createRadialGradient(b.x*w, b.y*h, 2, b.x*w, b.y*h, b.r*h);
    g.addColorStop(0, rgba(c, .5));
    g.addColorStop(.55, rgba(c, .22));
    g.addColorStop(1, rgba(c, 0));
    cx.fillStyle = g;
    cx.beginPath(); cx.arc(b.x*w, b.y*h, b.r*h, 0, TAU); cx.fill();
    b.x += Math.sin(e.t * b.v) * .0009; b.y += Math.cos(e.t * b.v * .8) * .0009;
    if (b.r > .42) { b.x = Math.random(); b.y = Math.random(); b.r = .04; }
  }
}
