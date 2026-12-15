// Mirai FX: pulse
const TAU = Math.PI * 2;
const rnd = (e) => { // deterministic per-engine rng
  e._r = (e._r || 1234567) * 1103515245 + 12345 % 2147483647;
  let x = (e._r >>> 0) / 4294967295;
  return x;
};
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
export default { init, draw };

function init(e) { e._rings = []; e._lt = 0; }
function draw(e, cx, w, h) {
  const [c1, c2] = e.pal, P = e.params;
  if (e.beatFlash > .85) e._rings.push({ r: 0, a: 1 });
  const cxp = w / 2, cyp = h * .42;
  cx.lineWidth = 1.6;
  e._rings = e._rings.filter(r => r.a > .02);
  cx.lineWidth = 2;
  for (const r of e._rings) {
    r.r += (h * .0065) * (1 + (e.bass || 0) * 1.2 * P.intensity); r.a *= .972;
    const c = mix(c1, c2, Math.min(1, r.r / (h * .5)));
    const cc = mix(c, [255, 255, 255], .18);
    cx.strokeStyle = rgba(cc, r.a * .9);
    cx.beginPath(); cx.arc(cxp, cyp, r.r, 0, TAU); cx.stroke();
    cx.strokeStyle = rgba(c, r.a * .3);
    cx.lineWidth = 5;
    cx.beginPath(); cx.arc(cxp, cyp, Math.max(1, r.r * .86), 0, TAU); cx.stroke();
    cx.lineWidth = 2;
  }
  const core = 16 + (e.bass || 0) * 34 * P.intensity + (e.pulse || 0) * 10;
  cx.drawImage(e.softOrb, cxp - core, cyp - core, core * 2, core * 2);
}
