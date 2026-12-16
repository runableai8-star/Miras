#!/usr/bin/env python3
# Mirai QA swarm — 15 personas, mobile emulation, bug collection → /qa/bugs.json
# Runs against prod backend via local proxy (:6780) with signed qa_ initData per persona.
import asyncio, json, os, random, re, signal, subprocess, sys, time, urllib.parse, urllib.request
from pathlib import Path

BOT = os.environ['TG_TOKEN'].strip()
if BOT.startswith('TG_TOKEN'):
    BOT = BOT.split('=', 1)[1].strip().strip('"')
PORT = 6780
ROOT = Path('/home/user/mirai/public')
BUGS = []
LOG = Path('/home/user/mirai/qa/swarm.log')

def sign(uid, username):
    import hashlib, hmac
    pairs = {"auth_date": str(int(time.time())), "query_id": "QASWARM", "user": json.dumps({"id": uid, "first_name": "QA", "username": username}, ensure_ascii=False)}
    dcs = '\n'.join(f'{k}={v}' for k, v in sorted(pairs.items()))
    secret = hmac.new(b'WebAppData', BOT.encode(), hashlib.sha256).digest()
    h = hmac.new(secret, dcs.encode(), hashlib.sha256).hexdigest()
    return urllib.parse.urlencode(pairs) + '&hash=' + h

STUB_TMPL = """<script>
window.Telegram = { WebApp: {
  initData: '__INIT__',
  initDataUnsafe: { user: { id: __UID__, first_name: 'QA', username: '__UNAME__', photo_url: '' } },
  ready(){}, expand(){}, disableVerticalSwipes(){}, requestFullscreen(){},
  setHeaderColor(){}, setBackgroundColor(){}, HapticFeedback: { impactOccurred(){} },
  BackButton: { show(){}, hide(){}, onClick(){} },
  openInvoice(u, cb){ setTimeout(()=>cb('paid'), 300); },
  openTelegramLink(){}, showPopup(o, cb){ cb && cb('0'); },
  onEvent(){}, safeAreaInset: {top: 34, bottom: 12}, contentSafeAreaInset: {top: 24, bottom: 0},
}};
window.__qaUser = '__UNAME__';
localStorage.setItem('mirai_qa', '1');
</script>"""

def _patched_app():
    global _PATCHED
    if _PATCHED is None:
        s = (ROOT / 'app.js').read_text()
        s = s.replace('      if (S.cur?.id !== t.id) return; // stale',
                      '      console.log("[LYR] applied " + (d && d.status) + " lines=" + ((d && d.lines) || []).length);\n      if (S.cur?.id !== t.id) return; // stale')
        s = s.replace('    } catch {\n      clearTimeout(S._lyrWd);',
                      '    } catch (e) {\n      console.log("[LYR] catch: " + (e && e.message));\n      clearTimeout(S._lyrWd);')
        s = s.replace('    const rid = ++S.reqId; // invalidate in-flight stream/lyrics of the previous track',
                      '    console.log("[OT] open " + t.id + " from " + (new Error().stack || "").split(String.fromCharCode(10))[2]);\n    const rid = ++S.reqId; // invalidate in-flight stream/lyrics of the previous track')
        idx = s.rfind('})();')
        hook = 'window.__mirai = { S, loadLyrics, openTrack };'
        s = s[:idx] + hook + s[idx:]
        s = s.replace("fetch('/api", f"fetch('http://localhost:{PORT}/api")
        s = s.replace('S.audio.src = url;', "S.audio.src = url.startsWith('http') ? url : 'http://localhost:%d' + url;" % PORT)
        s = s.replace('S.audio.src = d.stream;', "S.audio.src = d.stream.startsWith('http') ? d.stream : 'http://localhost:%d' + d.stream;" % PORT)
        _PATCHED = s.encode()
    return _PATCHED
_PATCHED = None

def build_stub_page(uid, uname):
    src = (ROOT / 'index.html').read_text()
    stub = STUB_TMPL.replace('__INIT__', sign(uid, uname)).replace('__UID__', str(uid)).replace('__UNAME__', uname)
    src = re.sub(r'<script src="https://telegram\.org/js/telegram-web-app\.js"></script>\s*', '', src, count=1)
    src = src.replace('<head>', '<head>\n' + stub, 1)
    src = src.replace('src="/', f'src="http://localhost:{PORT}/')
    src = src.replace('href="/', f'href="http://localhost:{PORT}/')
    src = src.replace("'/api'", f"'http://localhost:{PORT}/api'")
    src = src.replace('S.audio.src = url;', "S.audio.src = url.startsWith('http') ? url : 'http://localhost:%d' + url;" % PORT)
    src = src.replace('S.audio.src = d.stream;', "S.audio.src = d.stream.startsWith('http') ? d.stream : 'http://localhost:%d' + d.stream;" % PORT)
    return src

class QAProxy:
    async def handle(self, reader, writer):
        try:
            req = await reader.read(65536)
            head = req.split(b'\r\n\r\n', 1)[0].decode('latin1', 'replace')
            path = head.split(' ')[1] if ' ' in head else '/'
            if path.startswith('/api/'):
                def fetch_api():
                    url2 = 'https://mirai-ach.pages.dev' + path
                    body = req.split(b'\r\n\r\n', 1)[1] if b'\r\n\r\n' in req else b''
                    mm = re.search(r'(?i)x-init-data:\s*([^\r\n]+)', head)
                    r = urllib.request.Request(url2, data=body if body else None, method='POST' if 'POST' in head.split('\r\n')[0] else 'GET')
                    if mm: r.add_header('X-Init-Data', mm.group(1))
                    if body: r.add_header('Content-Type', 'application/json')
                    r.add_header('User-Agent', 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36')
                    try:
                        resp = urllib.request.urlopen(r, timeout=40)
                        return resp.status, resp.read()
                    except urllib.error.HTTPError as e2:
                        return e2.code, e2.read()
                    except Exception:
                        return 502, b'error'
                if path.startswith('/api/stream'):
                    # streaming passthrough: audio must not buffer whole file (playback/seek stalls)
                    def open_up():
                        url2 = 'https://mirai-ach.pages.dev' + path
                        r = urllib.request.Request(url2)
                        rng = re.search(r'Range: ([^\r\n]+)', head)
                        if rng: r.add_header('Range', rng.group(1))
                        r.add_header('User-Agent', 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36')
                        return urllib.request.urlopen(r, timeout=60)
                    try:
                        loop = asyncio.get_event_loop()
                        resp = await loop.run_in_executor(None, open_up)
                        st = resp.getcode()
                        hdrs = resp.headers or {}
                        ct = hdrs.get('Content-Type', 'audio/mp4')
                        cr = hdrs.get('Content-Range', '')
                        cl = hdrs.get('Content-Length', '')
                        if not cl and cr:
                            mm2 = re.search(r'bytes \d+-\d+/(\d+)', cr)
                            if mm2: cl = str(int(mm2.group(1)))
                        lines = ['HTTP/1.1 ' + str(st) + ' OK', 'Content-Type: ' + ct, 'Access-Control-Allow-Origin: *', 'Accept-Ranges: bytes']
                        if cr: lines.append('Content-Range: ' + cr)
                        chunked = not cl
                        if cl: lines.append('Content-Length: ' + cl)
                        else: lines.append('Transfer-Encoding: chunked')
                        head_out = '\r\n'.join(lines) + '\r\n\r\n'
                        writer.write(head_out.encode())
                        await writer.drain()
                        sent = 0
                        while True:
                            chunk = await loop.run_in_executor(None, resp.read, 65536)
                            if not chunk: break
                            if chunked:
                                writer.write(('%x\r\n' % len(chunk)).encode() + chunk + b'\r\n')
                            else:
                                writer.write(chunk); sent += len(chunk)
                            await writer.drain()
                        if chunked:
                            writer.write(b'0\r\n\r\n')
                        await writer.drain()
                    except Exception:
                        try: writer.write(b'0\r\n\r\n'); await writer.drain()
                        except Exception: pass
                    return
                try:
                    status, data = await asyncio.get_event_loop().run_in_executor(None, fetch_api)
                    writer.write(b'HTTP/1.1 ' + str(status).encode() + b' OK\r\nContent-Type: application/json\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: Content-Type, X-Init-Data\r\nContent-Length: ' + str(len(data)).encode() + b'\r\n\r\n' + data)
                except Exception as e3:
                    writer.write(b'HTTP/1.1 502 \r\nContent-Length: 5\r\n\r\nerror')
                await writer.drain()
            else:
                name = path.split('?')[0]
                if name == '/qa':
                    qs = urllib.parse.parse_qs(urllib.parse.urlparse(path).query)
                    uid = int(qs.get('uid', ['7458935193'])[0])
                    uname = qs.get('u', ['qa'])[0]
                    data = build_stub_page(uid, uname).encode()
                    writer.write(b'HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ' + str(len(data)).encode() + b'\r\n\r\n' + data)
                    await writer.drain()
                elif name == '/' or name == '/index.html':
                    writer.write(b'HTTP/1.1 404\r\nContent-Length: 0\r\n\r\n')
                elif name == '/app.js':
                    data = _patched_app()
                    writer.write(b'HTTP/1.1 200 OK\r\nContent-Type: application/javascript\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: ' + str(len(data)).encode() + b'\r\n\r\n' + data)
                else:
                    f = (ROOT / name.lstrip('/'))
                    if f.is_file():
                        data = f.read_bytes()
                        ct = 'text/html' if name.endswith('.html') else 'application/javascript' if name.endswith('.js') else 'text/css' if name.endswith('.css') else 'image/png' if name.endswith('.png') else 'font/woff2' if name.endswith('.woff2') else 'application/json' if name.endswith('.json') else 'application/octet-stream'
                        writer.write(b'HTTP/1.1 200 OK\r\nContent-Type: ' + ct.encode() + b'\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: ' + str(len(data)).encode() + b'\r\n\r\n' + data)
                    else:
                        writer.write(b'HTTP/1.1 404\r\nContent-Length: 0\r\n\r\n')
                await writer.drain()
        except Exception as e:
            try:
                writer.write(('HTTP/1.1 500 \r\nContent-Type: text/plain\r\nContent-Length: 300\r\n\r\n' + str(e).replace('\n', ' ')).encode()[:400])
                await writer.drain()
            except Exception:
                pass
        finally:
            try: writer.close()
            except: pass

async def serve():
    server = await asyncio.start_server(QAProxy().handle, '0.0.0.0', PORT)
    async with server:
        await server.serve_forever()

# ── personas ──
async def p_search(page, bug, t_end):  # heavy searcher, RU queries, typos, wrong layout
    qs = ['Тает лёд', 'djjgcbkbdfz', 'блиндинг лайтс', 'по губам', 'nhbwf слава', 'Кукла колдуна', 'shape of you', 'Мокрые кроссы', 'гimn стигмата', 'поцелуй меня']
    while time.time() < t_end:
        q = random.choice(qs)
        try:
            await page.fill('#searchInput', q)
            await page.click('#searchGo')
            await page.wait_for_timeout(random.randint(1500, 3500))
            t = await page.text_content('#resultsTitle')
            if not t or 'поиск' in (t or '').lower():
                await page.wait_for_timeout(4000)
                t2 = await page.text_content('#resultsTitle')
                if t2 and 'поиск' in t2.lower():
                    bug('P1', 'search-stuck', f'«{q}»: «Идёт поиск трека…» висит >4с после ответа')
        except Exception as e:
            if 'limit' not in str(e):
                bug('P2', 'search-err', f'«{q}»: {str(e)[:80]}')
        # limit sheet? dismiss it (Free 15/day reached) and rotate user quota note
        if await page.locator('#limitSheet.open').count():
            await page.click('#limitClose')
            bug('P3', 'search-limit', 'достигнут дневной лимит 15 — шит показан, закрыли (ожидаемо)')
        if await page.locator('#scrResults.open').count():
            try: await page.click('[data-back]', timeout=2000)
            except Exception: pass

async def p_rapid(page, bug, t_end):  # rapid tapper: fast track switching
    await page.click('.bcard[data-go="charts"]')
    await page.wait_for_timeout(2500)
    while time.time() < t_end:
        await page.evaluate("() => { const b = document.querySelector('[data-trackback]'); if (b) b.click(); }")
        await page.wait_for_timeout(250)
        rows = page.locator('#chartsList .trow')
        n = await rows.count()
        if n == 0: await page.wait_for_timeout(1500); continue
        i = random.randrange(min(n, 8))
        try:
            await rows.nth(i).click(timeout=2000)
            await page.wait_for_timeout(random.randint(150, 500))  # faster than stream load
        except Exception: pass
        await page.evaluate("() => { const b = document.querySelector('[data-trackback]'); if (b && Math.random()<.4) b.click(); }")
        await page.wait_for_timeout(300)

async def p_pause_seek(page, bug, t_end):  # pause/play/seek abuser
    await page.click('.bcard[data-go="charts"]')
    await page.wait_for_timeout(2500)
    await page.locator('#chartsList .trow').first.click()
    await page.wait_for_timeout(2500)
    while time.time() < t_end:
        await page.click('#pPlay')
        await page.wait_for_timeout(random.randint(300, 900))
        await page.evaluate("""() => { const r = document.querySelector('.pprog-bar'); const rect = r.getBoundingClientRect(); const ev = new PointerEvent('pointerdown', {clientX: rect.left + rect.width*Math.random(), bubbles: true}); r.dispatchEvent(ev); const up = new PointerEvent('pointerup', {bubbles: true}); dispatchEvent(up); }""")
        await page.wait_for_timeout(random.randint(400, 1200))

async def p_queue(page, bug, t_end):  # queue/shuffle/repeat
    await page.click('.bcard[data-go="charts"]')
    await page.wait_for_timeout(2500)
    for i in range(3):
        await page.locator('#chartsList .trow').nth(i).click()
        await page.wait_for_timeout(1200)
    while time.time() < t_end:
        await page.click('#pShuffle'); await page.wait_for_timeout(400)
        await page.click('#pRepeat'); await page.wait_for_timeout(400)
        await page.click('#pNext'); await page.wait_for_timeout(random.randint(800, 2000))
        if random.random() < .3: await page.click('#pPrev')

async def p_lyrics(page, bug, t_end):  # lyrics checker
    await page.click('.bcard[data-go="charts"]')
    await page.wait_for_timeout(2500)
    while time.time() < t_end:
        await page.locator('#chartsList .trow').first.click()
        await page.wait_for_timeout(4000)
        await page.evaluate("() => { document.querySelector('#trackSnap').scrollTo({top: 9999}); }")
        await page.wait_for_timeout(3000)
        none_v = await page.evaluate("() => !document.getElementById('lyrNone').hidden")
        if none_v:
            bug('P3', 'lyr-none-fast', '«Слов не нашли» показано раньше завершения пайплайна? (быстрый прогон)')
        await page.click('[data-trackback]')
        await page.wait_for_timeout(800)

async def p_effects(page, bug, t_end):  # effects collector
    await page.click('.bcard[data-go="effects"]')
    await page.wait_for_timeout(2000)
    while time.time() < t_end:
        try:
            apply = page.locator('.galapply')
            n = await apply.count()
            if n:
                i = random.randrange(n)
                await apply.nth(i).scroll_into_view_if_needed(timeout=2000)
                await apply.nth(i).click(timeout=2000)
        except Exception: pass
        await page.wait_for_timeout(random.randint(800, 1600))
        await page.evaluate("() => { const w = document.getElementById('galWrap'); if (w) w.scrollBy({left: w.clientWidth * (Math.random()<.5?1:-1), behavior: 'smooth'}); }")
        await page.wait_for_timeout(1200)

async def p_profile(page, bug, t_end):  # profile/settings tester: every control
    await page.click('.tabbtn[data-tab="profile"]')
    await page.wait_for_timeout(1000)
    sel = ['#eqChips .chipbtn, #eqChips .eqtile', '#bassChips .chipbtn', '#xfChips .chipbtn', '#qChips .chipbtn', '#speedChips .chipbtn', '#sleepChips .chipbtn', '#smoothChips .chipbtn', '#fontChips .chipbtn, #fontChips .eqtile', '#lyrSizeChips .chipbtn', '#alignChips .chipbtn', '#lyrOffMinus', '#lyrOffPlus', '.swt', '.themetile', '#eqCustomBtn, #eqChips .eqtile:last-child']
    while time.time() < t_end:
        s = random.choice(sel)
        try:
            els = page.locator(s)
            n = await els.count()
            if n:
                i = random.randrange(n)
                await els.nth(i).scroll_into_view_if_needed(timeout=1500)
                await els.nth(i).click(timeout=1500)
        except Exception as e:
            bug('P3', f'profile-ctl-{s.strip("#")[:12]}', str(e)[:80])
        await page.wait_for_timeout(random.randint(400, 1000))

async def p_favs_offline(page, bug, t_end):  # favorites/offline manager
    await page.click('.bcard[data-go="charts"]')
    await page.wait_for_timeout(2500)
    while time.time() < t_end:
        try:
            row = page.locator('#chartsList .trow').first
            await row.click()
            await page.wait_for_timeout(1500)
            await page.click('#pOffline')
            await page.wait_for_timeout(1200)
            await page.click('#pFav')
            await page.wait_for_timeout(800)
            await page.click('[data-trackback]')
        except Exception as e:
            bug('P3', 'fav-off-err', str(e)[:80])
        await page.wait_for_timeout(random.randint(600, 1500))

async def p_slow3g(page, bug, t_end):  # 3G + flaky
    cdp = await page.context.new_cdp_session(page)
    await cdp.send('Network.enable', {})
    await cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': 200, 'downloadThroughput': 0.4 * 125000, 'uploadThroughput': 0.2 * 125000})
    await page.click('.bcard[data-go="charts"]')
    await page.wait_for_timeout(4000)
    while time.time() < t_end:
        if random.random() < .25:
            await cdp.send('Network.emulateNetworkConditions', {'offline': True, 'latency': 0, 'downloadThroughput': 0, 'uploadThroughput': 0})
            await page.wait_for_timeout(2500)
            await cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': 200, 'downloadThroughput': 0.4 * 125000, 'uploadThroughput': 0.2 * 125000})
        try:
            await page.fill('#searchInput', 'хочу на рэп')
            await page.click('#searchGo')
            await page.wait_for_timeout(5000)
            t = await page.text_content('#resultsTitle')
            if t and 'поиск' in (t or '').lower():
                await page.wait_for_timeout(8000)
                t2 = await page.text_content('#resultsTitle')
                if t2 and 'поиск' in t2.lower():
                    bug('P1', 'slow3g-stuck-spinner', 'спиннер висит >8с на 3G без отмены')
        except Exception as e:
            bug('P2', 'slow3g-err', str(e)[:80])
        await page.wait_for_timeout(2000)

async def p_bg_fg(page, bug, t_end):  # background/foreground switcher
    await page.click('.bcard[data-go="charts"]')
    await page.wait_for_timeout(2500)
    await page.locator('#chartsList .trow').first.click()
    await page.wait_for_timeout(3000)
    while time.time() < t_end:
        await page.evaluate("() => { Object.defineProperty(document, 'hidden', {value: true, configurable: true}); document.dispatchEvent(new Event('visibilitychange')); }")
        await page.wait_for_timeout(random.randint(1000, 3000))
        await page.evaluate("() => { Object.defineProperty(document, 'hidden', {value: false, configurable: true}); document.dispatchEvent(new Event('visibilitychange')); }")
        await page.wait_for_timeout(800)
        st = await page.evaluate("() => window.MiraiFX ? 'ok' : 'fx-lost'")
        if st != 'ok': bug('P2', 'bgfg-fx', 'FX потерян после bg/fg')
        await page.wait_for_timeout(1500)

async def p_pro(page, bug, t_end):  # Pro flow (mocked invoice)
    await page.click('.tabbtn[data-tab="profile"]')
    await page.wait_for_timeout(800)
    while time.time() < t_end:
        try:
            b = page.locator('#buyYear')
            await b.scroll_into_view_if_needed(timeout=1500)
            await b.click(timeout=1500)
            await page.wait_for_timeout(2500)  # mock openInvoice → paid
        except Exception as e:
            bug('P2', 'pro-invoice-err', str(e)[:80])
        await page.wait_for_timeout(3000)

async def p_voice(page, bug, t_end):  # voice incl. denied mic
    while time.time() < t_end:
        try:
            await page.evaluate("() => navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error('denied'))")
            await page.click('.bcard[data-go="voice"]')
            await page.wait_for_timeout(1200)
            await page.click('#voiceBtn')
            await page.wait_for_timeout(1500)
            t = await page.text_content('#voiceTitle')
            if not t or 'Микрофон недоступен' not in (t or ''):
                bug('P2', 'voice-denied', f'Отказ микрофона не обработан: «{t}»')
            await page.click('#voiceCancel')
        except Exception as e:
            bug('P2', 'voice-err', str(e)[:80])
        await page.wait_for_timeout(2000)

async def p_monkey(page, bug, t_end):  # pure monkey
    while time.time() < t_end:
        try:
            await page.touchscreen.tap(random.randint(10, 380), random.randint(60, 800))
        except Exception: pass
        if random.random() < .3:
            await page.evaluate("() => { const el = [...document.querySelectorAll('button, .bcard, .chipbtn, .trow, .swt')].filter(e => e.getClientRects().length); const e = el[Math.floor(Math.random()*el.length)]; e && e.click(); }")
        if random.random() < .2:
            await page.evaluate("() => { const v = document.querySelector('.view, #trackSnap, #galWrap'); if (v) v.scrollBy(0, (Math.random()-0.5)*600); }")
        await page.wait_for_timeout(random.randint(150, 600))

async def p_backbtn(page, bug, t_end):  # navigation/back
    while time.time() < t_end:
        try:
            await page.click('.bcard[data-go="mood"]'); await page.wait_for_timeout(600)
            await page.click('[data-back]'); await page.wait_for_timeout(400)
            await page.click('.bcard[data-go="offline"]'); await page.wait_for_timeout(600)
            await page.click('[data-back]'); await page.wait_for_timeout(400)
            await page.click('.bcard[data-go="charts"]'); await page.wait_for_timeout(600)
            await page.click('.tabbtn[data-chart="ru"]'); await page.wait_for_timeout(500)
            await page.click('[data-back]'); await page.wait_for_timeout(400)
            await page.click('.tabbtn[data-tab="profile"]'); await page.wait_for_timeout(500)
            await page.click('.tabbtn[data-tab="home"]'); await page.wait_for_timeout(400)
        except Exception as e:
            bug('P2', 'nav-err', str(e)[:80])

async def p_newuser(page, bug, t_end):  # onboarding
    # qa users have no nickname → onboarding shows
    try:
        vis = await page.locator('#obScreen').count()
        if vis:
            await page.fill('#nickInput2', f'qa_{random.randrange(1000,9999)}')
            await page.click('#nickBtn2')
            await page.wait_for_timeout(2500)
            if not await page.locator('#screenHome').count() and not await page.locator('#obScreen').count():
                bug('P1', 'onboarding-stuck', 'После ника ни экран онбординга, ни Home')
        else:
            bug('P3', 'onboarding-skipped', 'qa-юзер с пустым ником не увидел онбординг')
    except Exception as e:
        bug('P1', 'onboarding-err', str(e)[:100])
    # then normal browsing
    await p_monkey(page, bug, t_end)

PERSONAS = [
    ('onboarder', p_newuser, 1.0),
    ('searcher', p_search, 4.0),
    ('rapid-tapper', p_rapid, 4.0),
    ('pause-seek', p_pause_seek, 2.0),
    ('queue-shuffle', p_queue, 2.0),
    ('lyrics', p_lyrics, 2.0),
    ('effects', p_effects, 2.0),
    ('profile-toucher', p_profile, 2.0),
    ('favs-offline', p_favs_offline, 2.0),
    ('slow-3g', p_slow3g, 1.0),
    ('bg-fg', p_bg_fg, 1.0),
    ('pro-flow', p_pro, 1.0),
    ('voice', p_voice, 1.0),
    ('monkey', p_monkey, 4.0),
    ('nav-back', p_backbtn, 1.0),
]

async def run_persona(name, fn, cpu, minutes, out):
    from playwright.async_api import async_playwright
    uid = 900000000 + PERSONAS.index(next(p for p in PERSONAS if p[0] == name)) + 1
    uname = f'qa_{name.replace("-", "_")}'
    (Path(f'/tmp/qapage_{uname}.html')).write_text(build_stub_page(uid, uname))
    def bug(sev, kind, detail):
        ALL_BUGS.append({'id': f'{uname}-{kind}-{len(ALL_BUGS)+1}', 'severity': sev, 'persona': name, 'kind': kind, 'detail': detail, 'at': time.strftime('%H:%M:%S')})
        try:
            (Path('/home/user/mirai/qa') / 'bugs.json').write_text(json.dumps(ALL_BUGS, ensure_ascii=False, indent=1))
        except Exception:
            pass
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(args=['--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'])
        ctx = await browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        page = await ctx.new_page()
        errors = []
        page.on('console', lambda m: errors.append(('console', m.text)) if m.type == 'error' else None)
        page.on('pageerror', lambda e: errors.append(('pageerror', str(e))))
        page.on('requestfailed', lambda r: errors.append(('reqfail', r.url[-60:] + ' ' + str(r.failure)) if 'api' not in r.url else None))
        # cpu throttle via CDP
        try:
            cdp = await page.context.new_cdp_session(page)
            await cdp.send('Emulation.setCPUThrottlingRate', {'rate': cpu})
        except Exception: pass
        try:
            await page.goto(f'http://localhost:{PORT}/qa?uid={uid}&u={uname}', wait_until='domcontentloaded', timeout=30000)
        except Exception as e:
            bug('P0', 'boot-fail', str(e)[:120])
            await browser.close(); return
        await page.wait_for_timeout(5000)
        if await page.locator('#obScreen').count() == 0 and await page.locator('#screenHome').count() == 0:
            body = (await page.content())[:200]
            bug('P0', 'boot-blank', body[:150])
            await browser.close(); return
        t_end = time.time() + minutes * 60
        watch = asyncio.create_task(watchdog(page, bug, t_end, uname))
        try:
            await asyncio.wait_for(fn(page, bug, t_end), timeout=minutes * 60 + 180)
        except asyncio.TimeoutError:
            bug('P2', 'persona-hang', 'персонa не завершилась сама')
        except Exception as e:
            bug('P2', 'persona-crash', str(e)[:120])
        watch.cancel()
        # flush console errors (dedup, cap 5)
        seen = set()
        for kind, msg in errors[:60]:
            k = msg[:80]
            if k in seen: continue
            seen.add(k)
            if 'favicon' in msg or 'ERR_ABORTED' in msg: continue
            bug('P2' if kind == 'console' else 'P1', f'{kind}', msg[:120])
        try:
            await asyncio.wait_for(browser.close(), timeout=15)
        except Exception:
            pass

async def watchdog(page, bug, t_end, uname):
    # invariant: stuck spinner, horizontal scroll, overlaps
    while True:
        await asyncio.sleep(12)
        try:
            spin = await page.evaluate("() => { const g = document.getElementById('goSpin'); return g && g.getClientRects().length ? (performance.now() - (g._t0||0)) : 0 }")
            t = await page.text_content('#resultsTitle')
            if t and 'Идёт поиск трека…' in t:
                bug('P1', 'stuck-search', 'поиск висит >12с')
            hscroll = await page.evaluate("() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2")
            if hscroll: bug('P2', 'hscroll', 'горизонтальный скролл документа')
            qav = await page.evaluate("() => { const el = document.querySelector('div[style*=\"monospace\"]'); return el ? el.textContent : '' }")
            if '⚠' in qav: bug('P1', 'invariant', qav.strip().split('\n')[-1][:120])
        except Exception:
            return

ALL_BUGS = []

def _flush():
    try:
        (Path('/home/user/mirai/qa') / 'bugs.json').write_text(json.dumps(ALL_BUGS, ensure_ascii=False, indent=1))
    except Exception:
        pass

async def main():
    minutes = float(sys.argv[1]) if len(sys.argv) > 1 else 10
    only = sys.argv[2].split(',') if len(sys.argv) > 2 else None
    Path('/home/user/mirai/qa').mkdir(exist_ok=True)
    for f in Path('/tmp').glob('qapage_*.html'): f.unlink()
    tasks = []
    sem = asyncio.Semaphore(3)
    async def wrap(name, fn, cpu, delay):
        await asyncio.sleep(delay)
        async with sem:
            try:
                await asyncio.wait_for(run_persona(name, fn, cpu, minutes, ALL_BUGS), timeout=minutes * 60 + 420)
            except asyncio.TimeoutError:
                ALL_BUGS.append({'id': f'qa_{name}-outer-hang', 'severity': 'P1', 'persona': name, 'kind': 'persona-hang', 'detail': 'outer guard fired', 'at': time.strftime('%H:%M:%S')})
                _flush()
    for i, (name, fn, cpu) in enumerate(PERSONAS):
        if only and name not in only: continue
        tasks.append(asyncio.create_task(wrap(name, fn, cpu, i * 15)))
    await asyncio.gather(*tasks)
    _flush()
    print(json.dumps({'bugs': len(ALL_BUGS)}, ensure_ascii=False))

if __name__ == '__main__':
    asyncio.run(main())
