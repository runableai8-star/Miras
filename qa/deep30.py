# Deep 30-min UI test: every screen, button, plate. Evidence -> qa/shots30/, findings printed + saved to qa/deep30_result.json
import asyncio, json, sys, os
from pathlib import Path
from playwright.async_api import async_playwright

BASE = 'http://localhost:6780'
SHOTS = Path('/home/user/mirai/qa/shots30'); SHOTS.mkdir(exist_ok=True)
F = []  # findings

def bug(id, sev, what, actual, extra=''):
    f = {'id': id, 'sev': sev, 'what': what, 'actual': str(actual)[:300]}
    if extra: f['extra'] = str(extra)[:300]
    F.append(f); print(f'  BUG[{sev}] {id}: {what} -> {str(actual)[:140]}', flush=True)

async def shot(page, name):
    await page.screenshot(path=str(SHOTS / f'{name}.png'))


async def back(page):
    await page.evaluate("""() => {
        const sels = ['section.subscreen:not([hidden]) [data-back]', '#track [data-trackback]'];
        for (const s of sels) { const b = document.querySelector(s); if (b && b.offsetParent !== null) { b.click(); return true; } }
        return false;
    }""")
    await page.wait_for_timeout(700)

QAVAJS = """async () => { const s = ((document.querySelector("#qaov")||{}).textContent||""); let t = 0, dur = 0; if (s.indexOf("t=") >= 0) { const part = s.split("t=")[1].split(" ")[0]; const ab = part.split("/"); t = +ab[0] || 0; dur = +ab[1] || 0; } return { t: t, dur: dur, playing: s.indexOf("playing=1") >= 0, st: (s.split("st=")[1] || "").split(" ")[0] }; }"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
        await ctx.add_init_script("try { localStorage.setItem('mirai_qa','1') } catch {}")
        page = await ctx.new_page()
        errs = []
        page.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        page.on('pageerror', lambda e: errs.append('PAGEERR ' + str(e)))
        page.on('response', lambda r: errs.append(f'HTTP{r.status} {r.url[-60:]}') if r.status >= 400 and '/api/' in r.url else None)
        UID = 900001001
        await page.goto(f'{BASE}/qa?uid={UID}&u=qa_deep', wait_until='domcontentloaded', timeout=30000)
        await page.wait_for_timeout(4000)
        print('--- ONBOARDING', flush=True)
        if await page.locator('#obScreen').count():
            try:
                await page.fill('#nickInput2', 'qa_deep', timeout=3000); await page.click('#nickBtn2', timeout=3000)
                await page.wait_for_timeout(2500); print('onboarded', flush=True)
            except Exception as e: print('onboard skip:', str(e)[:100], flush=True)
        print('--- HOME + BENTO', flush=True)
        await shot(page, '01_home')
        cards = await page.eval_on_selector_all('#bento .bcard', 'els => els.map(e => e.dataset.go)')
        print('bento cards:', cards, flush=True)
        # charts
        await page.click('[data-go="charts"]'); await page.wait_for_timeout(3500)
        n_ch = await page.locator('#chartsList .trow').count()
        await shot(page, '02_charts')
        print('charts rows:', n_ch, flush=True)
        if n_ch < 5: bug('charts-empty', 'P1', 'charts render', f'{n_ch} rows')
        for tab in ['ru', 'world', 'new', 'tiktok']:
            try:
                await page.click(f'[data-chart="{tab}"]', timeout=2000); await page.wait_for_timeout(2200)
            except Exception as e: bug('charts-tab', 'P2', f'chart tab {tab}', str(e)[:80])
        await back(page)
        # mood pad
        print('--- MOOD', flush=True)
        await page.click('[data-go="mood"]'); await page.wait_for_timeout(1200)
        box = await page.locator('#padZone').bounding_box()
        await page.mouse.move(box['x']+box['width']*0.7, box['y']+box['height']*0.3)
        await page.mouse.down(); await page.mouse.up()
        await page.click('#moodGo'); await page.wait_for_timeout(11000)
        mood_title = await page.text_content('#resultsTitle') or ''
        print('mood title:', mood_title, flush=True)
        n_mood = await page.locator('#resultsList .trow').count()
        await shot(page, '03_mood_results')
        print('mood rows:', n_mood, flush=True)
        if n_mood < 3: bug('mood-empty', 'P2', 'mood wave', f'{n_mood} rows')
        await back(page)
        # SEARCH -> results
        print('--- SEARCH', flush=True)
        await page.fill('#searchInput', 'кино звезда по имени солнце'); await page.click('#searchGo')
        await page.wait_for_timeout(8000)
        title = await page.text_content('#resultsTitle') or ''
        rows = page.locator('#resultsList .trow'); n = await rows.count()
        print('search:', title, '| rows:', n, flush=True)
        await shot(page, '04_search_results')
        if n < 3: bug('search-weak', 'P1', 'search results', title, f'{n} rows')
        # TRACK OPEN -> GATE CHECK
        print('--- TRACK OPEN (gate?)', flush=True)
        pickIdx = await page.evaluate('''() => {
            const rows = [...document.querySelectorAll('#resultsList .trow')];
            for (let i = 0; i < rows.length; i++) {
                const d = (rows[i].querySelector('.tdur')||{}).textContent || '';
                const mm = d.match(/(\d+):(\d+)/); if (!mm) continue;
                const sec = +mm[1]*60 + +mm[2];
                if (sec >= 150 && !rows[i].classList.contains('unavail')) return i;
            }
            return 0;
        }''')
        print('picked row', pickIdx, flush=True)
        await rows.nth(pickIdx).click(); await page.wait_for_timeout(4500)
        gate = await page.evaluate("""() => ({
            runWrapHidden: document.querySelector('#tRunWrap').hidden,
            runBtnText: (document.querySelector('#tRun')||{}).textContent || '',
            controlsShow: document.querySelector('#tControls').classList.contains('show'),
            state: ((document.querySelector('#qaov')||{textContent:''}).textContent.match(/st=(\w+)/)||[])[1] || '', playing: /playing=1/.test((document.querySelector('#qaov')||{textContent:''}).textContent),
            paused: window.S ? S.audio.paused : null,
            cur: (document.querySelector('#tTitle')||{}).textContent
        })""")
        print('open state:', json.dumps(gate, ensure_ascii=False), flush=True)
        await shot(page, '05_track_open')
        if not gate['runWrapHidden'] and not gate['playing']:
            bug('track-gate', 'P1', 'Открытие трека показывает «Запустить трек» вместо автовоспроизведения', json.dumps(gate, ensure_ascii=False))
        if not gate['controlsShow']:
            bug('controls-hidden', 'P1', 'Кнопки плеера скрыты до запуска', json.dumps(gate, ensure_ascii=False))
        await page.evaluate("() => { const b=document.querySelector('#tRun'); if (b && !document.querySelector('#tRunWrap').hidden) b.click(); }")
        await page.wait_for_timeout(6000)
        st = await page.evaluate(QAVAJS)
        print('after run:', st, flush=True)
        for _ in range(4):
            if st['playing']: break
            await page.wait_for_timeout(2000)
        st = await page.evaluate(QAVAJS)
        if not st['playing']: bug('no-play', 'P1', 'playback', st)
        # PROGRESS SYNC MEASURE (rAF-level, 10s)
        print('--- PROGRESS SYNC', flush=True)
        drift = await page.evaluate("""() => new Promise(res => {
            const fill = document.querySelector('#pProgFill');
            const samples = [];
            const t0 = performance.now();
            const iv = setInterval(() => {
                const a = document.querySelectorAll('audio')[0];
                const real = a.duration ? (a.currentTime / a.duration) * 100 : 0;
                const shown = parseFloat(fill.style.width) || 0;
                samples.push({ shown, real, d: shown - real });
            }, 300);
            setTimeout(() => { clearInterval(iv); res(samples); }, 10000);
        })""")
        maxd = max(abs(s['d']) for s in drift) if drift else 0
        endd = drift[-1]['d'] if drift else 0
        print(f'progress drift: max={maxd:.2f}% end={endd:.2f}%', flush=True)
        if maxd > 2.5: bug('progress-drift', 'P1', 'Полоска прогресса расходится с реальным временем трека', f'max drift {maxd:.2f}%', f'end {endd:.2f}%')
        cur_dig = await page.evaluate("() => ({ cur: document.querySelector('#pCur').textContent, dur: document.querySelector('#pDur').textContent })")
        print('digits:', cur_dig, flush=True)
        # SEEK: pointer to 50%
        bar = await page.locator('#progBar').bounding_box()
        await page.mouse.move(bar['x'] + bar['width']*0.5, bar['y'] + bar['height']/2)
        await page.mouse.down(); await page.mouse.up(); await page.wait_for_timeout(1200)
        seek1 = (await page.evaluate(QAVAJS))["t"]
        if abs(seek1 - st['dur']*0.5) > st['dur']*0.1:
            bug('seek-mid', 'P2', 'tap seek to middle', f'after tap t={seek1:.1f}, expect ~{st["dur"]*0.5:.1f}')
        # SEEK: drag to 25% with intermediate
        await page.mouse.move(bar['x'] + bar['width']*0.8, bar['y']+3); await page.mouse.down()
        await page.mouse.move(bar['x'] + bar['width']*0.25, bar['y']+3, steps=12); await page.mouse.up()
        await page.wait_for_timeout(900)
        seek2 = (await page.evaluate(QAVAJS))["t"]
        print(f'seek: tap50={seek1:.1f}s drag25={seek2:.1f}s dur={st["dur"]:.0f}s', flush=True)
        if abs(seek2 - st['dur']*0.25) > st['dur']*0.1:
            bug('seek-drag', 'P2', 'drag seek', f'after drag t={seek2:.1f}, expect ~{st["dur"]*0.25:.1f}')
        # SHUFFLE / REPEAT active states
        print('--- SHUFFLE/REPEAT', flush=True)
        sh = await page.evaluate("""() => {
            const b = document.querySelector('#pShuffle');
            const before = b.className;
            b.click();
            const after = b.className;
            return { before, after, changed: before !== after };
        }""")
        print('shuffle class:', sh, flush=True)
        if not sh['changed']: bug('shuffle-no-state', 'P1', 'Кнопка «перемешать» не показывает активное состояние', json.dumps(sh))
        rp = await page.evaluate("""() => {
            const b = document.querySelector('#pRepeat');
            const before = b.className;
            b.click();
            return { before, after: b.className, changed: before !== b.className };
        }""")
        print('repeat class:', rp, flush=True)
        if not rp['changed']: bug('repeat-no-state', 'P1', 'Кнопка «повтор» не показывает активное состояние', json.dumps(rp))
        await shot(page, '06_player_controls')
        # play/pause
        pp = await page.evaluate("() => { document.querySelector('#pPlay').click(); return /playing=1/.test(((document.querySelector('#qaov')||{}).textContent||'')) ? 'still-playing' : 'paused-or-stopped'; }")
        await page.wait_for_timeout(400)
        pp2 = await page.evaluate("() => new Promise(r => setTimeout(() => r(/playing=1/.test(((document.querySelector('#qaov')||{}).textContent||'')) ? 'playing' : 'not-playing'), 800))")
        print(f'pause-> {pp}, play-> {pp2}', flush=True)
        if not pp or pp2: bug('playpause', 'P2', 'play/pause toggle', f'{pp}/{pp2}')
        # FX page2 + lyrics
        print('--- FX PAGE + LYRICS', flush=True)
        await page.evaluate("() => document.querySelector('#trackSnap').scrollTo({top: document.querySelector('#trackSnap').clientHeight})")
        await page.wait_for_timeout(2500)
        await shot(page, '07_fx_page')
        lyr = await page.evaluate("""() => ({
            lines: document.querySelectorAll('#lyrScroll .lyr-line').length,
            active: document.querySelectorAll('#lyrScroll .lyr-line.active').length,
            introHidden: document.querySelector('#lyrIntro').hidden,
            noneShown: !document.querySelector('#lyrNone').hidden,
            peek: document.querySelector('#tPeekLine').textContent
        })""")
        print('lyrics:', lyr, flush=True)
        await shot(page, '08_lyrics')
        if lyr['lines'] > 6: bug('lyrics-window', 'P2', 'Весь текст одним длинным окном (нужен маленький фрагмент под слова)', f"{lyr['lines']} lines rendered")
        # gallery: static preview blackness per effect
        print('--- FX GALLERY', flush=True)
        await page.click('#fxOpen'); await page.wait_for_timeout(1500)
        gal = await page.evaluate("""() => new Promise(res => {
            const wrap = document.querySelector('#galWrap');
            const cards = [...wrap.querySelectorAll('.galcard')];
            const out = [];
            let i = 0;
            const step = () => {
                if (i >= cards.length) { res(out); return; }
                const c = cards[i];
                c.scrollIntoView({ block: 'center' });
                setTimeout(() => {
                    try {
                        const cv = c.querySelector('canvas');
                        const x = cv.getContext('2d');
                        const d = x.getImageData(0, 0, cv.width, cv.height).data;
                        let nz = 0;
                        for (let k = 0; k < d.length; k += 4) { if (d[k] + d[k+1] + d[k+2] > 40) nz++; }
                        out.push({ id: c.dataset.fx, nz });
                    } catch (e) { out.push({ id: c.dataset.fx, nz: -1, err: String(e).slice(0, 60) }); }
                    i++; setTimeout(step, 420);
                }, 500);
            };
            step();
        })""")
        black = [g['id'] for g in gal if g['nz'] < 100]
        print('gallery nz:', json.dumps(gal), flush=True)
        print('BLACK previews:', black, flush=True)
        if black: bug('fx-preview-black', 'P1', 'Чёрный экран в превью эффектов галереи', ', '.join(black))
        await shot(page, '09_gallery')
        # fx params sheet on player
        print('--- BACK: track menu, fav, offline', flush=True)
        await back(page)
        await page.evaluate("() => document.querySelector('#trackSnap').scrollTo({top: 0})")
        await page.wait_for_timeout(600)
        await page.evaluate("() => document.querySelector('#tMenu').click()")
        await page.wait_for_timeout(900)
        menu_items = await page.eval_on_selector_all('.menu-sheet button, [id*="menu"] button', 'els => els.map(e => e.textContent.trim()).slice(0, 12)')
        print('track menu:', menu_items, flush=True)
        await shot(page, '10_track_menu')
        await page.keyboard.press('Escape')
        await back(page)
        await page.wait_for_timeout(700)
        # PROFILE
        print('--- PROFILE', flush=True)
        await page.click('[data-tab="profile"]'); await page.wait_for_timeout(2500)
        h2s = await page.eval_on_selector_all('#screenProfile .h2, #screenProfile h2', 'els => els.map(e => e.textContent.trim())')
        print('profile sections:', h2s, flush=True)
        await shot(page, '11_profile_top')
        await page.evaluate("() => document.querySelector('#screenProfile main').scrollTo({top: 1200})")
        await page.wait_for_timeout(700); await shot(page, '12_profile_mid')
        await page.evaluate("() => document.querySelector('#screenProfile main').scrollTo({top: 99999})")
        await page.wait_for_timeout(700); await shot(page, '13_profile_bottom')
        if 'Звук' in h2s: bug('profile-sound', 'P2', 'В профиле раздел «Звук» (бассы/эквалайзер) — убрать по требованию', 'present')
        # EQ curve bars interaction
        eq = await page.evaluate("""() => {
            const chips = [...document.querySelectorAll('#eqChips .chipbtn')];
            const curve = chips.find(c => c.textContent.includes('Кривая'));
            if (!curve) return { ok: false };
            curve.click();
            const bars = document.querySelectorAll('#eqCustom .eqbar').length;
            return { ok: true, bars };
        }""")
        print('eq curve:', eq, flush=True)
        # voice card
        print('--- VOICE CARD', flush=True)
        await page.click('[data-tab="home"]'); await page.wait_for_timeout(1200)
        await page.click('[data-go="voice"]'); await page.wait_for_timeout(900)
        vs = await page.evaluate("() => ({ open: !document.querySelector('#voiceSheet').hidden, title: document.querySelector('#voiceTitle').textContent })")
        print('voice sheet:', vs, flush=True)
        await shot(page, '14_voice_sheet')
        await page.evaluate("() => document.querySelector('#voiceCancel').click()")
        await page.wait_for_timeout(500)
        # offline save via player
        print('--- OFFLINE', flush=True)
        await page.click('#tabInd', timeout=2000) if False else None
        # play a track then save offline
        await page.fill('#searchInput', 'земфира искала'); await page.click('#searchGo'); await page.wait_for_timeout(8000)
        rows2 = page.locator('#resultsList .trow'); n2 = await rows2.count()
        if n2:
            await rows2.nth(0).click(); await page.wait_for_timeout(4000)
            off = await page.evaluate("() => { document.querySelector('#pOffline').click(); return 0; }")
            await page.wait_for_timeout(12000)
            off2 = await page.evaluate("() => ({ n: parseInt((document.querySelector('#offInfo')||{textContent:''}).textContent) || 0, toasts: (document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent) })")
            print('offline:', off2, flush=True)
            if off2['n'] < 1: bug('offline-save', 'P1', 'offline save', off2)
            await back(page)
        # favorites toggle
        print('--- FAV', flush=True)
        await page.click('[data-tab="profile"]'); await page.wait_for_timeout(1200)
        await page.evaluate("() => document.querySelector('#libFavs') && document.querySelector('#libFavs').click()")
        await page.wait_for_timeout(2500)
        n_fav = await page.locator('#resultsList .trow').count()
        print('fav rows:', n_fav, flush=True)
        await back(page)
        # errors summary
        print('--- ERRORS', flush=True)
        uniq_errs = sorted(set(e[:160] for e in errs if 'favicon' not in e and 'avatar' not in e))[:14]
        for e in uniq_errs: print('ERR:', e, flush=True)
        if uniq_errs: bug('console-errors', 'P2', 'console/http errors during session', uniq_errs)
        Path('/home/user/mirai/qa/deep30_result.json').write_text(json.dumps(F, ensure_ascii=False, indent=1))
        print(f'DONE findings={len(F)}', flush=True)
        await b.close()

asyncio.run(main())
