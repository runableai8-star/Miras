// Mirai FX: veins
const TAU = Math.PI * 2;
const rnd = (e) => { // deterministic per-engine rng
  e._r = (e._r || 1234567) * 1103515245 + 12345 % 2147483647;
  let x = (e._r >>> 0) / 4294967295;
  return x;
};
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
export default { init, draw };

function init(e) { e._bolt = null; e._snap = 0; e._glow = 0; }
function draw(e, cx, w, h) {
  const [c1, c2] = e.pal, P = e.params;
  const spec = e.spectrum;
  const snare = spec ? (spec[20] || 0) / 255 : Math.abs(Math.sin(e.t * 3));
  e._snap = e._snap * .9 + snare * .1;
  if (snare > .75 && (!e._bolt || Math.random() < .2)) {
    const pts = []; let x = w * (.3 + Math.random() * .4), y = 0;
    while (y < h) { pts.push([x, y]); x += (Math.random() - .5) * w * .16; y += h * (.08 + Math.random() * .1); }
    e._bolt = { pts, life: 1 };
  }
  // мягкий энергетический фон: молнии всегда читаются на живом кадре
  e._glow = Math.max(e._glow * .94, (e.pulse || 0) * .8 + (e.bass || 0) * .3);
  const bg = cx.createRadialGradient(w / 2, h * .45, 0, w / 2, h * .45, Math.max(w, h) * .7);
  const cc0 = e.pal ? e.pal[0] : [61, 107, 255];
  bg.addColorStop(0, `rgba(${cc0[0]},${cc0[1]},${cc0[2]},${Math.min(.5, .08 + e._glow * .45)})`);
  bg.addColorStop(1, 'rgba(0,0,0,0)');
  cx.fillStyle = bg; cx.fillRect(0, 0, w, h);
  if (e._bolt) {
    const b = e._bolt; b.life -= .045;
    const c = mix(c1, [255,255,255], .3);
    cx.strokeStyle = rgba(c, Math.max(0, b.life));
    cx.lineWidth = 2.6; cx.beginPath();
    for (const [px, py] of b.pts) px === b.pts[0][0] && py === b.pts[0][1] ? cx.moveTo(px, py) : cx.lineTo(px, py);
    cx.stroke();
    cx.strokeStyle = rgba(c, Math.max(0, b.life * .25)); cx.lineWidth = 8; cx.stroke();
    if (b.life <= 0) e._bolt = null;
  }
}
