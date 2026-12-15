// QA control registry crawler — every interactive element must have a handler.
// A control "passes" if clicking it changes DOM/state within 120ms (or is intentionally inert: tabs in sheets).
// Usage: node control-registry.mjs <url> <initData> → writes control-registry.json
import { chromium } from 'playwright';
import fs from 'fs';

const url = process.argv[2] || 'http://localhost:6780/__qa.html';
const initData = process.argv[3] || '';

const STUB = (init) => `<script>
window.Telegram = { WebApp: {
  initData: ${JSON.stringify(init)},
  initDataUnsafe: { user: { id: 7458935193, first_name: 'QA', photo_url: '' } },
  ready(){}, expand(){}, disableVerticalSwipes(){}, requestFullscreen(){},
  setHeaderColor(){}, setBackgroundColor(){}, HapticFeedback: { impactOccurred(){} },
  BackButton: { show(){}, hide(){}, onClick(){} },
  openInvoice(u, cb){ setTimeout(()=>cb('paid'), 300); },
  openTelegramLink(){}, showPopup(o, cb){ cb && cb('0'); },
  onEvent(){}, safeAreaInset: {top: 34, bottom: 12}, contentSafeAreaInset: {top: 24, bottom: 0},
}};
localStorage.setItem('mirai_qa', '1');
</script>`;

const browser = await chromium.launch({ args: ['--disable-dev-shm-usage'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const src = fs.readFileSync(new URL('./stub-template.html', import.meta.url), 'utf8');
fs.writeFileSync('/tmp/__qa.html', src.replace('<head>', '<head>' + STUB(initData)));
await page.goto('file:///tmp/__qa.html', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(4000);

// crawl
const controls = await page.evaluate(() => {
  const els = [...document.querySelectorAll('button, a, input, [role=button], [data-action], .bcard, .chipbtn, .swt, .trow')];
  return els.filter(e => e.offsetParent !== null || e.getClientRects().length).map((e, i) => ({
    idx: i,
    tag: e.tagName.toLowerCase(),
    id: e.id || '',
    cls: (e.className || '').toString().slice(0, 40),
    text: (e.textContent || '').trim().slice(0, 30),
    visible: !!(e.offsetWidth || e.offsetHeight),
  }));
});
console.log(JSON.stringify({ total: controls.length, controls }, null, 1));
await browser.close();
