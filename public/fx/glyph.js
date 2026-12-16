// Mirai FX: glyph — сине-белая мозаика ячеек-глифов (реф images «глиф-мозаика»)
const GLYPHS = ['|', '×', '○', '□', '⌗', '◇', '◌', '·', '▪', '—'];
const rnd = (e) => { e._r = (e._r || 424242) * 1103515245 + 12345 % 2147483647; let x = (e._r >>> 0) / 4294967295; return x; };
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
export default { init, draw };

function init(e) { e._cell = 16; e._phase = rnd(e) * 100; }
function draw(e, cx, w, h) {
  const [c1, c2] = e.pal, P = e.params;
  const cell = e._cell, t = e.t * 0.25 + e._phase;
  cx.font = `${Math.floor(cell * 0.72)}px monospace`;
  cx.textAlign = 'center'; cx.textBaseline = 'middle';
  const step = e.tier === 'low' ? 2 : 1;
  for (let y = 0; y < h + cell; y += cell * step) {
    for (let x = 0; x < w + cell; x += cell * step) {
      const n1 = hash(Math.floor(x / cell) * 3.7 + Math.floor(t) * 0.13, Math.floor(y / cell) * 2.9);
      const n2 = hash(Math.floor(x / cell) * 1.3, Math.floor(y / cell) * 4.1 + Math.floor(t * 0.6) * 0.11);
      const energy = Math.min(1, n1 * 0.55 + n2 * 0.45 + e.level * 0.35 + e.bass * 0.15);
      if (energy < 0.18) continue;
      const g = GLYPHS[Math.floor(n2 * GLYPHS.length) % GLYPHS.length];
      const c = mix(c1, c2, n1);
      const a = 0.10 + Math.min(0.75, energy) * (0.55 + P.intensity * 0.4);
      cx.fillStyle = rgba(c, a);
      cx.fillText(g, x, y);
    }
  }
}
