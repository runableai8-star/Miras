// Miras text pipeline: normalization, translit, wrong keyboard layout, fuzzy ranking
const RU_LAYOUT = 'йцукенгшщзхъфывапролджэячсмитьбю.ё';
const EN_LAYOUT = 'qwertyuiop[]asdfghjkl;\'zxcvbnm,./`';
const ruArr = [...RU_LAYOUT], enArr = [...EN_LAYOUT];
const ruToEn = {}, enToRu = {};
for (let i = 0; i < ruArr.length && i < enArr.length; i++) { ruToEn[ruArr[i]] = enArr[i]; enToRu[enArr[i]] = ruArr[i]; }
ruToEn['ё'] = '`'; enToRu['`'] = 'ё';

const TRANSLIT_RU = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
const TRANSLIT_LAT = Object.entries(TRANSLIT_RU).filter(([k]) => k).map(([k, v]) => [v, k]).filter(([lat]) => lat).sort((a, b) => b[0].length - a[0].length);
const translitToLat = (q) => q.toLowerCase().split('').map(ch => TRANSLIT_RU[ch] !== undefined ? TRANSLIT_RU[ch] : ch).join('');
function translitToRu(q) {
  const low = q.toLowerCase(); let out = ''; let i = 0;
  while (i < low.length) {
    let matched = false;
    for (const [lat, cyr] of TRANSLIT_LAT) if (low.startsWith(lat, i)) { out += cyr; i += lat.length; matched = true; break; }
    if (!matched) { out += low[i]; i++; }
  }
  return out;
}

export function normalize(q) {
  return String(q || '').toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\b(feat|ft|featuring)\b.*/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ').trim();
}

export function isCyrillic(q) { return /[а-яё]/i.test(q); }

export function layoutFix(q) {
  const low = String(q || '');
  let ruCount = 0, enCount = 0;
  for (const ch of low.toLowerCase()) { if (/[а-яё]/.test(ch)) ruCount++; else if (/[a-z]/.test(ch)) enCount++; }
  if (ruCount === 0 && enCount > 0) {
    const conv = [...low.toLowerCase()].map(ch => enToRu[ch] || ch).join('');
    if (isCyrillic(conv)) return conv;
  }
  if (enCount === 0 && ruCount > 0) {
    const conv = [...low.toLowerCase()].map(ch => ruToEn[ch] || ch).join('');
    if (/[a-z]/.test(conv)) return conv;
  }
  return null;
}

export function variants(raw) {
  const out = [];
  const push = (s) => { if (s && s.trim() && !out.includes(s.trim())) out.push(s.trim()); };
  push(String(raw || '').trim());
  const norm = normalize(raw);
  push(norm);
  const lf = layoutFix(raw); if (lf) push(lf);
  push(translitToLat(raw));
  if (!isCyrillic(raw)) push(translitToRu(raw));
  const words = norm.split(' ');
  if (words.length === 2) push(`${words[1]} ${words[0]}`);
  if (words.length === 3) { push(`${words[1]} ${words[0]} ${words[2]}`); push(`${words[0]} ${words[2]} ${words[1]}`); }
  if (words.length > 4) push(words.slice(0, 4).join(' '));
  if (words.length > 2) push(words.slice(0, 2).join(' '));
  return out;
}

function jaro(a, b) {
  if (!a.length || !b.length) return 0;
  const matchDist = Math.max(a.length, b.length) / 2 - 1;
  const aM = new Array(a.length).fill(false), bM = new Array(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const s = Math.max(0, i - matchDist), e = Math.min(b.length - 1, i + matchDist);
    for (let j = s; j <= e; j++) if (!bM[j] && a[i] === b[j]) { aM[i] = bM[j] = true; matches++; break; }
  }
  if (!matches) return 0;
  let t = 0, k = 0;
  for (let i = 0; i < a.length; i++) if (aM[i]) { while (!bM[k]) k++; if (a[i] !== b[k]) t++; k++; }
  t /= 2;
  return (matches / a.length + matches / b.length + (matches - t) / matches) / 3;
}
function jaroWinkler(a, b) {
  const j = jaro(a, b);
  let p = 0;
  const lim = Math.min(4, a.length, b.length);
  while (p < lim && a[p] === b[p]) p++;
  return j + p * .1 * (1 - j);
}
function tokenSet(a, b) {
  const A = new Set(a.split(' ').filter(Boolean)), B = new Set(b.split(' ').filter(Boolean));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

export function scoreCandidate(queryNorm, cand) {
  const q = queryNorm;
  const candStr = normalize(`${cand.artist} ${cand.title}`);
  const titleStr = normalize(cand.title), artistStr = normalize(cand.artist);
  const a = jaroWinkler(q, candStr);
  const b = tokenSet(q, candStr);
  let s = a * .45 + b * .55;
  if (titleStr.startsWith(q) || artistStr.startsWith(q)) s += .18;
  if (titleStr.includes(q) || candStr.includes(q)) s += .12;
  const qWords = q.split(' ');
  const aWords = artistStr.split(' ');
  for (const w of qWords) if (w.length > 2 && aWords.includes(w)) { s += .1; break; }
  if (!cand.preview30 && (cand.dur || 0) >= 45) s += .05;
  if (cand.preview30) s -= .12;
  // §6.1: точное совпадение «исполнитель + название» — жёсткий буст
  if (candStr === q) s += .22;
  else if (titleStr === q && artistStr && q.includes(artistStr.split(' ')[0])) s += .12;
  // §6.1.3: ремиксы/каверы/лайвы — ниже, если юзер их явно не искал
  if (!/(ремикс|remix|live|slowed|sped|reverb|cover|кавер|naскоро|nightcore)/i.test(q) &&
      /(\(remix\)|\(live\)|slowed|sped up|nightcore|reverb|\(cover\)|ремикс)/i.test(titleStr)) s -= .15;
  return Math.max(0, Math.min(1.3, s));
}

export function mergeDedupe(items) {
  const buckets = new Map();
  for (const it of items) {
    const key = `${normalize(it.artist)}|${normalize(it.title).split(' ').slice(0, 6).join(' ')}`;
    const cur = buckets.get(key);
    if (!cur) { buckets.set(key, it); continue; }
    const durDiff = Math.abs((cur.dur || 0) - (it.dur || 0));
    const sameSong = durDiff <= 3 || !cur.dur || !it.dur;
    if (!sameSong) continue;
    const curBad = !!cur.preview30, newBad = !!it.preview30;
    if (curBad && !newBad) buckets.set(key, it);
  }
  return [...buckets.values()];
}
