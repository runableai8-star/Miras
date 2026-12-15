#!/usr/bin/env python3
# QA control registry v2: enumerate once per stage, then click-test in parallel pages.
import asyncio, json, sys, time
from pathlib import Path
from itertools import islice

URL = 'http://localhost:6780/qa?uid=7458935193&u=registry'

async def main():
    from playwright.async_api import async_playwright
    results = []
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(args=['--disable-dev-shm-usage'])

        async def enumerate_stage(label, setup_js=None, root=None):
            page = await browser.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True)
            await page.goto(URL, wait_until='domcontentloaded')
            await page.wait_for_timeout(4200)
            if setup_js:
                try:
                    await page.evaluate(setup_js)
                    await page.wait_for_timeout(900)
                except Exception as e:
                    results.append({'stage': label, 'error': str(e)[:80]})
            els = await page.evaluate("""(root) => [...(root ? document.querySelector(root) : document).querySelectorAll('button, .bcard, .swt, .chipbtn, .trow')]
                .filter(e => (e.offsetWidth || e.offsetHeight))
                .filter(e => !e.closest('.subscreen') || e.closest('.subscreen').classList.contains('open'))
                .filter(e => !e.disabled && !e.classList.contains('active'))
                .map(e => ({tag: e.tagName.toLowerCase(), id: e.id || '', cls: (e.className||'').toString().split(' ')[0], txt: (e.textContent||'').trim().slice(0, 26)}))""", root)
            await page.close()
            seen = set(); uniq = []
            for e in els:
                k = (e['id'], e['cls'], e['txt'])
                if k in seen: continue
                seen.add(k); uniq.append(e)
            return label, setup_js, uniq

        async def test_one(label, setup_js, e):
            page = await browser.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True)
            try:
                await page.goto(URL, wait_until='domcontentloaded')
                await page.wait_for_timeout(3200)
                if setup_js:
                    await page.evaluate(setup_js)
                    await page.wait_for_timeout(700)
                if e['id']:
                    loc = page.locator('#' + e['id']).first
                else:
                    sel = ('.' + e['cls']) if e['cls'] and ' ' not in e['cls'] else e['tag']
                    loc = page.locator(sel, has_text=e['txt'] or None).first if e['txt'] else page.locator(sel).first
                before = await page.evaluate("() => document.body.innerHTML.length + ':' + [...document.querySelectorAll('.subscreen.open, .sheet-backdrop.open, #track.open')].length")
                via = 'pw'
                try:
                    await loc.scroll_into_view_if_needed(timeout=3000)
                    await loc.click(timeout=4000)
                except Exception:
                    via = 'js'
                    await page.evaluate("(id) => { const e = id ? document.getElementById(id) : null; if (e) e.click(); }", e['id'])
                responded = False
                for _ in range(4):  # poll up to ~1.8s for async responses
                    await page.wait_for_timeout(450)
                    after = await page.evaluate("() => document.body.innerHTML.length + ':' + [...document.querySelectorAll('.subscreen.open, .sheet-backdrop.open, #track.open')].length")
                    if after != before:
                        responded = True
                        break
                return {'stage': label, **e, 'via': via, 'responded': responded}
            except Exception as ex:
                return {'stage': label, **e, 'responded': None, 'err': str(ex)[:70]}
            finally:
                await page.close()

        stages = await asyncio.gather(
            enumerate_stage('home'),
            enumerate_stage('profile', "() => document.querySelector('.tabbtn[data-tab=\\'profile\\']').click()"),
            enumerate_stage('charts', "() => document.querySelector('.bcard[data-go=\\'charts\\']').click()", '#scrCharts'),
        )
        sem = asyncio.Semaphore(6)
        async def wrap(*a):
            async with sem:
                return await test_one(*a)
        tasks = [wrap(l, s, e) for (l, s, els) in stages for e in els]
        for batch in iter(lambda: list(islice(iter(tasks), 0)), []):
            break  # tasks already scheduled
        results = await asyncio.gather(*tasks, return_exceptions=True)
        results = [r for r in results if isinstance(r, dict)]
        await browser.close()

    ok = sum(1 for r in results if r.get('responded'))
    Path('/home/user/mirai/qa/control-registry.json').write_text(json.dumps({
        'generated': time.strftime('%Y-%m-%d %H:%M'), 'total': len(results), 'responded': ok, 'controls': results,
    }, ensure_ascii=False, indent=1))
    print(json.dumps({'total': len(results), 'responded': ok}, ensure_ascii=False))

asyncio.run(main())
