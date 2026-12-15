// Mirai FX: ripple
const TAU = Math.PI * 2;
const rnd = (e) => { // deterministic per-engine rng
  e._r = (e._r || 1234567) * 1103515245 + 12345 % 2147483647;
  let x = (e._r >>> 0) / 4294967295;
  return x;
};
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
export default { init, draw };

function init(e, w, h) {
  e._drops = [];
  // стартовые круги: превью никогда не начинается с пустого кадра
  for (let i = 0; i < 6; i++) e._drops.push({ x: Math.random() * (w || 300), y: Math.random() * (h || 300), r: 4 + Math.random() * 22, a: .5 + Math.random() * .5, c: Math.random() });
}
function draw(e, cx, w, h) {
  const [c1, c2] = e.pal, P = e.params;
  if (Math.random() < .09 + (e.level || 0) * .16 * P.intensity && e._drops.length < (e.tier === 'low' ? 10 : 20)) {
    e._drops.push({ x: Math.random() * w, y: Math.random() * h, r: 2, a: 1, c: Math.random() });
  }
  e._drops = e._drops.filter(d => d.a > .03);
  for (const d of e._drops) {
    d.r += .8 + e.bass * 2; d.a *= .972;
    const c = mix(c1, c2, d.c);
    cx.strokeStyle = rgba(c, d.a * .8);
    cx.lineWidth = 1.6 + (e.bass || 0);
    cx.beginPath(); cx.arc(d.x, d.y, d.r, 0, TAU); cx.stroke();
    cx.strokeStyle = rgba(c, d.a * .25);
    cx.beginPath(); cx.arc(d.x, d.y, d.r * .66, 0, TAU); cx.stroke();
  }
}
