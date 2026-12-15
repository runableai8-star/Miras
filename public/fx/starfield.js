// Mirai FX: starfield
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
  const n = e.tier === 'high' ? 150 : e.tier === 'medium' ? 90 : 40;
  e._st = Array.from({length: n}, () => ({ x: Math.random()*2-1, y: Math.random()*2-1, z: Math.random()*.9+.1 }));
}
function draw(e, cx, w, h) {
  const P = e.params;
  const [c1, c2] = e.pal || [[61,107,255],[143,168,255]];
  // nebula fog: глубина и цвет, кадр никогда не пустой
  const fog = cx.createRadialGradient(w/2, h/2, 0, w/2, h/2, Math.max(w, h)*.7);
  const en = e.energy != null ? e.energy : (e.level || .4);
  fog.addColorStop(0, `rgba(${c1[0]},${c1[1]},${c1[2]},${.10 + en*.22})`);
  fog.addColorStop(1, 'rgba(0,0,0,0)');
  cx.fillStyle = fog; cx.fillRect(0, 0, w, h);
  const spd = (.02 + (e.level || 0) * .16 + (e.pulse || e.beatFlash || 0) * .3) * P.intensity;
  for (const s of e._st) {
    s.z -= spd * .016 * 3;
    if (s.z <= .05) { s.z = 1; s.x = Math.random()*2-1; s.y = Math.random()*2-1; }
    const px = w/2 + s.x / s.z * w * .5, py = h/2 + s.y / s.z * h * .5;
    const near = 1 - s.z;
    const sz = Math.max(1.1, near * 3.4);
    if (px < -8 || px > w+8 || py < -8 || py > h+8) continue;
    cx.globalAlpha = Math.min(1, near * 1.5);
    if (near > .55) {
      const r = sz * (1.6 + near * 2.2);
      cx.drawImage(e.softOrb, px - r, py - r, r * 2, r * 2);
    } else {
      const c = near % .2 > .1 ? c2 : c1;
      cx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},.9)`;
      cx.beginPath(); cx.arc(px, py, sz, 0, Math.PI * 2); cx.fill();
    }
  }
  cx.globalAlpha = 1;
}
