// Mirai FX: prism
const TAU = Math.PI * 2;
const rnd = (e) => { // deterministic per-engine rng
  e._r = (e._r || 1234567) * 1103515245 + 12345 % 2147483647;
  let x = (e._r >>> 0) / 4294967295;
  return x;
};
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
export default { init, draw };

function init(e) { e._sh = []; e._sa = 0; }
function draw(e, cx, w, h) {
  const [c1, c2] = e.pal, P = e.params;
  const en = e.energy != null ? e.energy : (e.level || .4);
  const g = cx.createRadialGradient(w / 2, h * .45, 0, w / 2, h * .45, Math.max(w, h) * .72);
  g.addColorStop(0, `rgba(${c1[0]},${c1[1]},${c1[2]},${.07 + en * .2})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  cx.fillStyle = g; cx.fillRect(0, 0, w, h);
  if ((e.pulse || e.beatFlash || 0) > .8 && e._sh.length < 26) {
    const n = 6;
    for (let i = 0; i < n; i++) e._sh.push({ x: w/2, y: h*.45, vx: Math.cos(i/n*TAU) * (2+Math.random()*3), vy: Math.sin(i/n*TAU) * (2+Math.random()*3), rot: Math.random()*TAU, vr: (Math.random()-.5)*.2, life: 1 });
  }
  for (const s of e._sh) {
    s.x += s.vx * (1 + e.level); s.y += s.vy * (1 + e.level); s.rot += s.vr; s.life *= .975;
    const sz = 18 + 22 * P.intensity;
    cx.save(); cx.translate(s.x, s.y); cx.rotate(s.rot);
    const c = mix(c1, c2, s.rot / TAU);
    cx.strokeStyle = rgba(mix(c, [255,255,255], .2), s.life * .95); cx.fillStyle = rgba(c, s.life * .2);
    cx.beginPath(); cx.moveTo(0, -sz); cx.lineTo(sz*.87, sz*.5); cx.lineTo(-sz*.87, sz*.5); cx.closePath();
    cx.fill(); cx.stroke(); cx.restore();
  }
  while (e._sh.length > 26) e._sh.shift();
  e._sa += .01;
}
