// Mirai FX: bloom
const TAU = Math.PI * 2;
const rnd = (e) => { // deterministic per-engine rng
  e._r = (e._r || 1234567) * 1103515245 + 12345 % 2147483647;
  let x = (e._r >>> 0) / 4294967295;
  return x;
};
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
export default { init, draw };

function init(e) { e._ci = null; }
function draw(e, cx, w, h) {
  const P = e.params;
  const img = e._cover;
  if (img) {
    cx.save();
    const sc = 1.25 + e.level * .12;
    cx.globalAlpha = .55 + e.level * .3;
    cx.filter = 'blur(0px)';
    cx.drawImage(img, w/2 - w*.75*sc, h*.1 - h*.35*sc, w*1.5*sc, h*1.1*sc);
    cx.restore();
  } else {
    const [c1, c2] = e.pal;
    const g = cx.createRadialGradient(w/2, h*.4, 10, w/2, h*.4, w*.8);
    g.addColorStop(0, rgba(mix(c1,c2,.5), .5 + e.level*.3)); g.addColorStop(1, '#000');
    cx.fillStyle = g; cx.fillRect(0, 0, w, h);
  }
  cx.fillStyle = 'rgba(0,0,0,.28)'; cx.fillRect(0, 0, w, h);
  if (e.beatFlash > .7) { cx.fillStyle = 'rgba(255,255,255,.05)'; cx.fillRect(0, 0, w, h); }
}
