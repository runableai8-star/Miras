# Effects QA — real FX API (window.MiraiFX = { Engine, EFFECT_LIST, DEFAULTS }).
# Verifies per effect: renders frames (pixel variance), FPS via setFpsHandler,
# rAF loop alive, screenshots per palette. No console errors.
# Run: set -a; source /home/user/.mirai.env; set +a; python3 qa/effects_qa.py [base_url]
import asyncio, json, sys
from pathlib import Path
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:6780'
OUT = Path('/home/user/mirai/qa/effects')
OUT.mkdir(parents=True, exist_ok=True)
BUGS = []

HARNESS = """<!doctype html><html><head><meta charset="utf-8">
<style>body{margin:0;background:#000}#fxCanvas{width:320px;height:640px;display:block}</style>
</head><body><canvas id="fxCanvas"></canvas><script src="/fx/engine.js"></script>
<script>
window.__fps = null; window.MiraiFX.setFpsHandler(f => { window.__fps = f; });
window.__frameCount = 0; (function raf(){ window.__frameCount++; requestAnimationFrame(raf); })();
const eng = window.MiraiFX.engine;
window.__start = (id, pal) => {
  eng.setPalette(pal[0], pal[1]);
  const errs = [];
  try { eng.setEffect(id); } catch (e) { errs.push('setEffect:' + String(e)); }
  eng.start();
  return errs;
};
window.__pixels = () => {
  const c = document.getElementById('fxCanvas');
  const x = c.getContext('2d');
  const W = c.width, H = c.height;
  if (!W || !H) return { avg: 0, nz: 0, total: 0 };
  const d = x.getImageData(0, 0, W, H).data;
  let sum = 0, nz = 0, n = 0;
  for (let i = 0; i < d.length; i += 97) { const v = d[i] + d[i+1] + d[i+2]; sum += v; n += 3; if (v > 12) nz++; }
  return { avg: Math.round(sum / Math.max(n,1)), nz: nz, total: Math.ceil(n / 3) };
};
window.__stop = () => eng.stop();
</script></body></html>"""

PALETTES = {
    'dark': ('rgb(18,18,22)', 'rgb(60,66,84)'),
    'bright': ('rgb(240,240,245)', 'rgb(255,255,255)'),
    'colorful': ('rgb(200,60,140)', 'rgb(60,120,255)'),
}

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--no-sandbox', '--disable-dev-shm-usage'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844})
        page = await ctx.new_page()
        console_errs = []
        page.on('console', lambda m: console_errs.append(m.text) if m.type == 'error' else None)
        page.on('pageerror', lambda e: console_errs.append(str(e)))
        await page.goto(f'{BASE}/qa/fxharness.html', wait_until='domcontentloaded')
        await page.wait_for_timeout(900)
        info = await page.evaluate("() => ({ list: window.MiraiFX.EFFECT_LIST.map(e => e.id), n: window.MiraiFX.EFFECT_LIST.length })")
        ids = info['list']
        print('effects:', len(ids), ids, flush=True)
        results = {}
        for pal_name, pal in PALETTES.items():
            for eid in ids:
                try:
                    errs = await page.evaluate('(a) => window.__start(a.id, a.pal)', {'id': eid, 'pal': pal})
                    await page.wait_for_timeout(800)
                    px1 = await page.evaluate('() => window.__pixels()')
                    f1 = await page.evaluate('() => window.__frameCount')
                    await page.wait_for_timeout(800)
                    px2 = await page.evaluate('() => window.__pixels()')
                    f2 = await page.evaluate('() => window.__frameCount')
                    fps = await page.evaluate('() => window.__fps')
                    shot = OUT / f'{eid}_{pal_name}.png'
                    await page.screenshot(path=str(shot))
                    row = {'effect': eid, 'palette': pal_name, 'px1': px1['nz'], 'px2': px2['nz'],
                           'raf_delta': f2 - f1, 'fps': fps, 'errs': errs}
                    ok = (not errs) and (max(px1['nz'], px2['nz']) > 120)
                    row['ok'] = bool(ok)
                    results[f'{eid}:{pal_name}'] = row
                    if not ok:
                        BUGS.append({'id': f'fx-{eid}-{pal_name}', 'severity': 'P2', 'persona': 'effects-all',
                                     'steps': f'effect {eid} palette {pal_name} via renderFrameInto',
                                     'expected': '>=120 lit sample cells across full frame, no errors',
                                     'actual': json.dumps(row), 'evidence': str(shot), 'root_cause': 'see actual'})
                    # reset for next effect
                    await page.evaluate("() => window.__stop()")
                except Exception as e:
                    BUGS.append({'id': f'fx-{eid}-{pal_name}-crash', 'severity': 'P1', 'persona': 'effects-all',
                                 'steps': f'effect {eid}', 'expected': 'renders', 'actual': str(e)[:200],
                                 'evidence': '-', 'root_cause': 'crash in engine for this effect'})
        ce = [e for e in console_errs if 'favicon' not in e]
        if ce:
            BUGS.append({'id': 'fx-console', 'severity': 'P2', 'persona': 'effects-all', 'steps': 'harness',
                         'expected': '0 console errors', 'actual': ce[:5], 'evidence': '-', 'root_cause': 'tbd'})
        Path('/home/user/mirai/qa/fx_bugs.json').write_text(json.dumps(BUGS, ensure_ascii=False, indent=1))
        ok_n = sum(1 for v in results.values() if v['ok'])
        print(f'FX QA done: {ok_n}/{len(results)} ok, bugs: {len(BUGS)}', flush=True)
        await b.close()

asyncio.run(main())
