// Mirai FX: mercury
const TAU = Math.PI * 2;
const rnd = (e) => { // deterministic per-engine rng
  e._r = (e._r || 1234567) * 1103515245 + 12345 % 2147483647;
  let x = (e._r >>> 0) / 4294967295;
  return x;
};
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
export default { init, draw };

function init(e) { const s = e.tier === 'low' ? 42 : 70; e._res = [s, Math.round(s * 1.6)]; }
function draw(e, cx, w, h) {
  const [c1, c2] = e.pal, P = e.params;
  const [rw, rh] = e._res;
  if (!e._mb) e._mb = [];
  const n = e.tier === 'high' ? 7 : 4;
  while (e._mb.length < n) e._mb.push({ a: Math.random()*TAU, r: .2+Math.random()*.5, sp: .3+Math.random()*.7 });
  const off = new OffscreenCanvas(rw, rh);
  const ox = off.getContext('2d');
  const img = ox.createImageData(rw, rh);
  const d = img.data;
  const t = e.t * .7;
  const blobs = e._mb.map((m, i) => {
    const bx = rw * (.5 + Math.cos(m.a + t * m.sp) * m.r * .38);
    const by = rh * (.45 + Math.sin(m.a * 1.3 + t * m.sp * .8) * m.r * .3);
    return [bx, by, (10 + i * 5 + e.bass * 40 * P.intensity)];
  });
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    let f = 0;
    for (const [bx, by, br] of blobs) { const dx = x-bx, dy = y-by; f += (br*br) / (dx*dx + dy*dy + 1); }
    const v = f > 1 ? 1 : 0;
    if (v) { const i = (y*rw + x) * 4; const c = mix(c1, c2, (x/rw)); d[i]=c[0]; d[i+1]=c[1]; d[i+2]=c[2]; d[i+3]=Math.min(255, (f-1)*160+90); }
  }
  ox.putImageData(img, 0, 0);
  cx.imageSmoothingEnabled = true;
  cx.drawImage(off, 0, 0, rw, rh, 0, 0, w, h);
}
