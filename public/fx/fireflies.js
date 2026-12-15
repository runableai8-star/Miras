// Mirai FX: fireflies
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
  const n = e.tier === 'high' ? 34 : e.tier === 'medium' ? 22 : 10;
  e._f = Array.from({length: n}, () => ({ x: Math.random()*(w||300), y: Math.random()*(h||300), a: Math.random()*TAU, ph: Math.random()*TAU, sp: .4+Math.random()*.8 }));
}
function draw(e, cx, w, h) {
  const [c1, c2] = e.pal, P = e.params;
  for (const f of e._f) {
    f.a += Math.sin(e.t * f.sp + f.ph) * .05;
    const v = (e.energy != null ? .6 + e.energy * 1.6 : 1) * (1 + e.bass * .8);
    f.x += Math.cos(f.a) * .9 * v; f.y += Math.sin(f.a) * .9 * v - e.bass * .5;
    if (f.x < -10) f.x = w+10; if (f.x > w+10) f.x = -10;
    if (f.y < -10) f.y = h+10; if (f.y > h+10) f.y = -10;
    const tw = Math.max(.15, Math.sin(e.t * 2.4 * f.sp + f.ph));
    const s = (8 + 10 * tw) * (.6 + P.intensity * .6);
    cx.globalAlpha = tw * (.35 + e.level * .5);
    const c = mix(c1, [255,255,255], .4 * tw);
    const g = cx.createRadialGradient(f.x, f.y, 0, f.x, f.y, s);
    g.addColorStop(0, rgba(c, .9)); g.addColorStop(1, rgba(c, 0));
    cx.fillStyle = g; cx.beginPath(); cx.arc(f.x, f.y, s, 0, TAU); cx.fill();
  }
  cx.globalAlpha = 1;
}
