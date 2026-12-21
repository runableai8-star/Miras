// LRC (synced lyrics) parser — "[mm:ss.xx] line" → [[sec, line], ...]
export function parseLrc(text) {
  if (!text) return null;
  // FIX RC-4: тег [offset:±ms] — стандартная коррекция LRC (+ сдвигает таймкоды позже). Раньше молча терялся.
  let off = 0;
  const om = String(text).match(/\[offset:\s*([+-]?\d+)\s*\]/i);
  if (om) off = parseInt(om[1], 10) / 1000;
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    if (!stamps.length) continue;
    const line = raw.replace(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g, '').trim();
    if (!line) continue;
    for (const m of stamps) {
      const mm = parseInt(m[1], 10), ss = parseInt(m[2], 10);
      const fr = m[3] ? parseInt(m[3].padEnd(2, '0').slice(0, 2), 10) / 100 : 0;
      out.push([Math.max(0, mm * 60 + ss + fr + off), line]);
    }
  }
  if (!out.length) return null;
  out.sort((a, b) => a[0] - b[0]);
  return out;
}
