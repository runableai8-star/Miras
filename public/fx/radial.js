// Mirai FX: radial
const TAU = Math.PI * 2;
const rnd = (e) => { // deterministic per-engine rng
  e._r = (e._r || 1234567) * 1103515245 + 12345 % 2147483647;
  let x = (e._r >>> 0) / 4294967295;
  return x;
};
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
export default { init, draw };

function init(e) { /* radial is stateless */ }
function draw(e, cx, w, h) {
  const [c1, c2] = e.pal, P = e.params;
  const spec = e.spectrum;
  const cxp = w/2, cyp = h*.48, R = Math.min(w, h) * .26;
  const bars = e.tier === 'low' ? 36 : 64;
  for (let i = 0; i < bars; i++) {
    const f = spec ? (spec[Math.floor(i / bars * Math.min(56, spec.length))] || 0) / 255 : Math.abs(Math.sin(i * .4 + e.t)) * .7;
    const a = i / bars * TAU + e.t * .2;
    const len = R * (.3 + f * 1.2 * P.intensity);
    const x1 = cxp + Math.cos(a) * R, y1 = cyp + Math.sin(a) * R;
    const x2 = cxp + Math.cos(a) * (R + len), y2 = cyp + Math.sin(a) * (R + len);
    const c = mix(c1, c2, i / bars);
    cx.strokeStyle = rgba(c, .55 + f * .45);
    cx.lineWidth = 2.2 + f * 2.2;
    cx.beginPath(); cx.moveTo(x1, y1); cx.lineTo(x2, y2); cx.stroke();
  }
  const orbR = (34 + (e.bass || 0) * 46) * (.8 + (e.pulse || 0) * .5);
  cx.drawImage(e.softOrb, cxp - orbR, cyp - orbR, orbR * 2, orbR * 2);
}
