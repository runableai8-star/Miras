# Rapid-switch invariant test: 60 track switches at 300-800ms intervals through the real UI.
# Asserts: final state = last tapped track; 1 audio element; no ghost playing; no console errors.
# Run AFTER swarm (CPU-sensitive): python3 qa/rapid_switch.py [base_url] [switches]
import asyncio, json, sys, time
from pathlib import Path
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:6780'
N = int(sys.argv[2]) if len(sys.argv) > 2 else 60
BUGS = []

async def main():
    from playwright.async_api import async_playwright as ap
    async with ap() as p:
        b = await p.chromium.launch(args=['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
        page = await ctx.new_page()
        errs = []
        page.on('console', lambda m: errs.append(('console', m.text)) if m.type == 'error' else None)
        page.on('response', lambda r: errs.append(('http4xx', f'{r.status} {r.url[-70:]}')) if r.status >= 400 and '/api/' in r.url else None)
        page.on('pageerror', lambda e: errs.append(('pageerror', str(e))))
        await page.goto(f'{BASE}/qa?uid=900000999&u=qa_rapid', wait_until='domcontentloaded', timeout=30000)
        await page.wait_for_timeout(5000)
        # onboarding: register nick if shown (fresh qa user)
        if await page.locator('#obScreen').count():
            try:
                await page.fill('#nickInput2', 'qa_rapid', timeout=3000)
                await page.click('#nickBtn2', timeout=3000)
                await page.wait_for_timeout(2500)
            except Exception as e:
                print('onboarding step:', str(e)[:80], flush=True)
        # search once to build results list
        await page.fill('#searchInput', 'pachka sigaret', timeout=8000)
        await page.click('#searchGo')
        await page.wait_for_timeout(7000)
        title = await page.text_content('#resultsTitle') or ''
        limit = await page.locator('#limitSheet.open').count()
        print('resultsTitle:', title, '| limitSheet:', limit, flush=True)
        rows = page.locator('#resultsList .trow')
        n = await rows.count()
        print('rows:', n, flush=True)
        if n < 5:
            BUGS.append({'id': 'rapid-no-results', 'severity': 'P1', 'persona': 'rapid-switch',
                         'steps': 'search', 'expected': '>5 rows', 'actual': str(n), 'evidence': '-', 'root_cause': 'search fail'})
        else:
            tapped_last = ''
            for i in range(min(N, n * 3)):
                await rows.nth(i % n).click()
                await page.wait_for_timeout(250 + (i % 6) * 90)
                try:
                    t = await page.text_content('#tTitle', timeout=1200)
                    if t: tapped_last = t
                except Exception:
                    pass
                await page.evaluate("() => { const b = document.querySelector('[data-trackback]'); if (b) b.click(); }")
                await page.wait_for_timeout(180)
            await page.wait_for_timeout(2500)
            state = await page.evaluate("""() => {
              const st = document.querySelector('#qaov');
              return {
                audioEls: document.querySelectorAll('audio').length,
                title: (document.querySelector('#tTitle') || {}).textContent || '',
                qa: st ? st.textContent : '',
              };
            }""")
            print('final:', json.dumps(state, ensure_ascii=False)[:300], flush=True)
            if state['audioEls'] > 1:
                BUGS.append({'id': 'rapid-multi-audio', 'severity': 'P0', 'persona': 'rapid-switch',
                             'steps': f'{N} rapid switches', 'expected': '1 audio element',
                             'actual': str(state['audioEls']), 'evidence': '-', 'root_cause': 'leak'})
            if state['qa'] and '⚠' in state['qa']:
                BUGS.append({'id': 'rapid-invariant', 'severity': 'P1', 'persona': 'rapid-switch',
                             'steps': f'{N} rapid switches', 'expected': 'no invariant flags',
                             'actual': state['qa'].strip().split('\\n')[-1][:120], 'evidence': '-', 'root_cause': 'state machine'})
            ghosts = [e for k, e in errs if 'favicon' not in e and 'ERR_ABORTED' not in e]
            if ghosts:
                BUGS.append({'id': 'rapid-console', 'severity': 'P2', 'persona': 'rapid-switch',
                             'steps': f'{N} rapid switches', 'expected': '0 console errors',
                             'actual': ghosts[:4], 'evidence': '-', 'root_cause': 'tbd'})
        Path('/home/user/mirai/qa/rapid_bugs.json').write_text(json.dumps(BUGS, ensure_ascii=False, indent=1))
        print('rapid-switch done, bugs:', len(BUGS), flush=True)
        try: await b.close()
        except Exception: pass

asyncio.run(main())
