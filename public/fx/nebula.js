// Mirai FX: Nebula Drift — layered color clouds + stardust, beat-reactive bloom
const TAU = Math.PI * 2;
export default { init, draw };

function init(e) {
  e._nb = [];
  e._stars = [];
}

function draw(e, cx, w, h) {
  const P = e.params, inten = P.intensity, s = P.speed;
  const [c1, c2] = e.pal;
  // clouds: 5-9 depending on tier
  const want = e.tier === 'low' ? 5 : e.tier === 'medium' ? 7 : 9;
  while (e._nb.length < want) e._nb.push({
    x: Math.random(), y: Math.random(), r: .16 + Math.random() * .2,
    dx: (Math.random() - .5) * .05, dy: (Math.random() - .5) * .032,
    ph: Math.random() * TAU, ci: e._nb.length,
  });
  cx.globalCompositeOperation = 'lighter';
  for (const c of e._nb) {
    c.x += c.dx * s * (.016 + e.level * .035);
    c.y += c.dy * s * (.016 + e.level * .022);
    if (c.x < -.18 || c.x > 1.18) c.dx *= -1;
    if (c.y < -.18 || c.y > 1.18) c.dy *= -1;
    const R = c.r * Math.max(w, h) * (1 + e.beatFlash * .16);
    const pulse = .5 + .5 * Math.sin(e.t * .4 * s + c.ph);
    const col = c.ci % 2 ? c2 : c1;
    const g = cx.createRadialGradient(c.x * w, c.y * h, 0, c.x * w, c.y * h, R);
    g.addColorStop(0, rgba(col, (.13 + e.level * .28 + pulse * .07) * inten));
    g.addColorStop(.6, rgba(col, (.05 + e.level * .1) * inten));
    g.addColorStop(1, rgba(col, 0));
    cx.fillStyle = g;
    cx.beginPath(); cx.arc(c.x * w, c.y * h, R, 0, TAU); cx.fill();
  }
  // stardust
  const nStars = Math.round(46 * (.4 + P.density * .9));
  while (e._stars.length < nStars) e._stars.push({ x: Math.random() * w, y: Math.random() * h, v: .5 + Math.random(), ph: Math.random() * TAU });
  if (e._stars.length > nStars) e._stars.length = nStars;
  for (const p of e._stars) {
    p.y -= p.v * s * (.3 + e.level * 1.5);
    if (p.y < -4) { p.y = h + 4; p.x = Math.random() * w; }
    const tw = .3 + .7 * Math.abs(Math.sin(e.t * 1.7 * s + p.ph));
    cx.fillStyle = rgba(c2, (.22 + e.level * .45) * tw * inten);
    cx.fillRect(p.x, p.y, 1.7, 1.7);
  }
  cx.globalCompositeOperation = 'source-over';
}

function rgba(c, a) { return `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a))})`; }
