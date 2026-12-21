# MIRAI — ПОЛНЫЙ HANDOFF ДЛЯ ИИ
_Документ самодостаточен: содержит все секреты, команды, архитектуру, состояние и правила. Составлен 2026-12-16. Проверь `git log` в /home/user/mirai, если читаешь позже._

⚠️ **Все токены в этом файле — живые продакшен-секреты.** Не публиковать в публичных URL, не коммитить в git. При утечке — ротация: Telegram через @BotFather (/revoke), Cloudflare в dash.cloudflare.com (API Tokens).

---

## 1. ЧТО ЭТО ЗА ПРОЕКТ

**Mirai** — музыкальный мини-апп в Telegram (WebApp) + бот: поиск и прослушивание музыки из нескольких источников, лирика с караоке, чарты, визуальные эффекты (19 FX), оффлайн-режим, Pro-подписка за Telegram Stars (XTR).

- **Прод WebApp:** https://mirai-ach.pages.dev (Cloudflare Pages, проект `mirai`, ветка main)
- **Бот:** @MirasApp_bot (id **9130526007**), кнопка WebApp открывает мини-апп
- **Владелец (owner):** Telegram id **7458935193**, username **@artizzdz** (зашит через env `TELEGRAM_OWNER_ID` + проверка username в админ-роуте)
- **Модератор:** id **8304189375** (записан в D1, управление через admin/mods)
- **Стек:** Cloudflare Pages Functions (serverless) + D1 (SQLite) + KV-паттерн через таблицу kvstore + Workers AI binding + ванильный JS-клиент без фреймворков
- **Локальный воркспейс:** `/home/user/mirai` (git-репо), референсы в `/home/user/mirai_refs/`

---

## 2. СЕКРЕТЫ И ДОСТУПЫ (ВСЁ В ОДНОМ МЕСТЕ)

Файл-источник: `/home/user/.mirai.env` (формат `export KEY="value"`).

```
CF_TOKEN=[CF-API-TOKEN → SECRETS.enc]
TG_TOKEN=[BOT-TOKEN → см. SECRETS.b64]
TG_OWNER=7458935193
STREAM_SECRET=1075f1774197893b8d002515f9be90d86bcfe5a83713baec77181ecc86ef08d6
WEBHOOK_SECRET=6240fad6e29cde5c4645a3f8f24d76ee82c11bb803520095
SOUNDCLOUD_CLIENT_ID=AIHZZjzO6rIdedSyW65nc3VZfwnq6n8n
```

**Cloudflare:**
- Account ID: `8ec6c273f5ff797a884116b598b899d2`
- Pages project: `mirai` (prod URL mirai-ach.pages.dev)
- D1 database: имя `mirai-db`, id `127e0aec-25ea-4cff-9ed8-d9dad61b8264`, binding `DB`
- AI binding: `AI` (Workers AI, используется для лирики при LYRICS_GROK_ENABLED=true)
- **Переменные окружения Pages (зашифрованные, уже установлены в дашборде, НЕ в wrangler.toml):** `STREAM_SECRET`, `WEBHOOK_SECRET`, `SOUNDCLOUD_CLIENT_ID` + все ключи из .mirai.env (`CF_TOKEN` не нужен в Pages, он только для wrangler CLI)
- **wrangler.toml `[vars]`** (публичные): `MINI_APP_URL=https://mirai-ach.pages.dev`, `BOT_USERNAME=MirasApp_bot`, `TELEGRAM_OWNER_ID=7458935193`, `LYRICS_GROK_ENABLED=true`

**Telegram:**
- Bot API: `https://api.telegram.org/bot<TG_TOKEN>/<method>`
- Webhook: установлен на `https://mirai-ach.pages.dev/tg/webhook` (secret_token = WEBHOOK_SECRET)
- Проверка подписи initData: Bot API 2026 — hash покрывает все поля кроме `hash` (см. lib/auth.js)

---

## 3. КАК ДЕПЛОИТЬ (ТОЧНЫЕ КОМАНДЫ)

```bash
# Деплой Mirai (из любой точки, токен из .mirai.env):
cd /home/user/mirai
export CLOUDFLARE_API_TOKEN=$(grep -oP 'CF_TOKEN="\K[^"]+' /home/user/.mirai.env | head -1)
export CLOUDFLARE_ACCOUNT_ID=8ec6c273f5ff797a884116b598b899d2
export XDG_CONFIG_HOME=/tmp
npx wrangler pages deploy public --branch main --commit-dirty=true
```

**КРИТИЧЕСКОЕ ПРАВИЛО версий статики:** клиент кешируется жёстко. После ЛЮБОГО изменения `public/app.js`, `public/styles.css`, `public/fx/*.js` — обязан поднять версию в `public/index.html`:
- сейчас: `app.js?v=49`, `styles.css?v=38`, `bg.js?v=42`; `offline-db.js?v=36` захардкожен в import внутри app.js
- без bump пользователи и QA-прокси получают стухшую статику (это уже дважды приводило к «фантомным» багам)

**Git:** репо /home/user/mirai, ветка master. Последние коммиты: `d3f93aa` (доки B9–B14) → `608c4ae` (полировка v49) → `13c8fb9` (крит-фикс версий v43) → `43c8e67` → `6fcadd4` → … `9a55673` (baseline).

---

## 4. КАРТА ФАЙЛОВ

```
/home/user/mirai/
├── wrangler.toml              # конфиг Pages: D1, AI, vars
├── functions/
│   ├── config.js              # КОНСТАНТЫ: FREE_SEARCH_LIMIT=15, FREE_OFFLINE_LIMIT=15, FREE_EFFECTS, ALL_EFFECTS (19), PRO_PLANS (месяц 250⭐/30д payload pro_month, год 2000⭐/365д pro_year), TTL {search:900, lyrics:604800, lyricsMiss:21600, hosts:3600, trending:86400}, NICK_RE, PL_LIMITS {30 пл/500 тр}, SENDTRACK_RATE=40, COVER_SIZES [112,320,640,1000]
│   ├── api/[[route]].js       # ВСЕ API-роуты (~1141 строк), switch по route
│   ├── tg/webhook.js          # Telegram-бот webhook (~310 строк)
│   └── lib/
│       ├── auth.js            # верификация initData (HMAC WebAppData, 86400с окно)
│       ├── db.js              # D1-хелперы, схема (10 таблиц)
│       ├── charts.js          # чарты v2: chartsV2, chartSlot, slotLabel, buildRu/World/New/Country, appleChart, appleNew, lazy-lock
│       ├── lrc.js             # LRCLIB-клиент: candidates × duration ±8s, language guard, synced-first
│       ├── provider.js        # поиск-агрегатор (используется и ботом)
│       ├── rank.js            # рейтинг треков
│       ├── sc.js              # SoundCloud: HLS→fMP4 с moov-патчем, CLIENT_ID
│       └── sources.js         # источники: SoundCloud (полный трек), Audius, Archive.org (полные); iTunes/Deezer (только мета+превью30)
├── public/
│   ├── index.html             # ~542 строки: dial v2 SVG (#tDial: 60 тиков, дуга #dialArc, стрелка #dialHand с CSS-glow), #constSvg, SW-регистрация
│   ├── app.js                 # ~2452 строки, IIFE, вся логика клиента (v49)
│   ├── styles.css             # ~895 строк (v38): glass Simple/Liquid, halo, deck, dial, karaoke, constsvg
│   ├── fx/                    # engine.js + 19 эффектов (aurora, softglow FREE; остальные PRO) + glyph.js + bg.js (WebGL фон v2, domain-warped fbm)
│   ├── offline-db.js          # IndexedDB mirai_offline: store tracks + wallpaper v2 key main
│   ├── sw.js                  # ServiceWorker: SHELL mirai-shell-v1, network-first для charts/lyrics/trackday/trending, /api/stream НИКОГДА не кешировать
│   ├── fonts/                 # Onest 400/600, Unbounded 500/700, Cormorant, Marck Script (self-hosted cyr)
│   ├── icons.svg              # спрайт иконок (i-heart, i-mood, i-shuffle, i-repeat, i-clock, …)
│   ├── manifest.webmanifest, icons/, _headers, qr.html, licenses.txt
├── qa/
│   ├── serve.py               # прокси :6780 → импортирует swarm.py (запуск: TG_TOKEN=… python3 qa/serve.py)
│   ├── swarm.py               # QA-харнесс: sign(uid,uname), STUB_TMPL (Telegram WebApp стаб), QAProxy (API→прод, /api/stream passthrough), build_stub_page
│   ├── REPORT.md, bugs.json, effects/, shots30/…
├── доки: AUDIT.md, REQUIREMENTS.md (R1–R6, M1–M10), PROGRESS.md, BUGS.md (B1–B14), REPORT_MASTER.md, DECISIONS в qa/
└── backups/d1_prod_2026-12-03.sql   # полный экспорт прод-базы (рестор-тест пройден)
```

---

## 5. БАЗА D1 (mirai-db)

Таблицы: `users (id TEXT PK, nickname, nick_lc UNIQUE, tg_name, tg_photo, created, updated)`, `pro (uid PK, until)`, `rate (uid,k,n)`, `counters`, `settings (uid PK, json)`, `history (uid, kind, ref, json, at)`, `favs (uid, track_id, json, at)`, `cache (k PK, json, exp)`, `kvstore (k PK, v)`, `progress (uid, track_id, sec, at)`.

Текущие цифры (03.12.2026): users 15, pro 3, rate 341 строка, cache 1617, history 168, kvstore 37.

**kvstore-ключи:** `chartsnap:{tab}:{country}:{slot}` — снапшоты чартов (lazy-lock при первом чтении слота).

**Лимиты D1 (грабли):** compound SELECT больше 11 terms → SQLITE_ERROR; системные таблицы `_cf_KV` → SQLITE_AUTH. Обход длинных списков — скалярные подзапросы.

---

## 6. СЕРВЕР: API-РОУТЫ (functions/api/[[route]].js)

Все запросы клиента: `fetch('/api/' + route)` с заголовком `X-Init-Data` (верификация через lib/auth.js → 401 «Сессия недействительна» при провале; auth_date старше 86400с = невалид).

Роуты: `me, register, settings, search, track, stream(через /api/stream?id=…&uid=…&s=подпись), play, timing, lyrics, charts, trending, trending_set, trackday, mood, link, linktok, favorites, history, history/clear, pl, progress, progress-get, sendtrack, avatar, pro/invoice (XTR-инвойс), pro/status, admin/broadcast, admin/mods, admin/overview, admin/pro, admin/user, admin/users, log`.

- **/api/track** → резолв источника → `{stream: '/api/stream?id=…&uid=…&s=<HMAC STREAM_SECRET>', track}`; стрим-URL подписан и время-зависим
- **/api/lyrics** → кэш D1 (TTL.lyrics/lyricsMiss) → LRCLIB (synced → approx → plain); `force=1` сбрасывает кэш; прод-тест: Blinding Lights = synced, 37 строк
- **/api/search** → квота FREE 15/день (rate), агрегат SC+Audius+Archive (полные) + iTunes/Deezer (мета, badge «30 сек», track.unavailable для playFromList-тоста)
- **/api/charts** → charts v2 (см. §8)
- **/api/cover/:id?s=112|320|640|1000** → прокси обложек

---

## 7. ЧАРТЫ v2 (lib/charts.js)

- Слоты: `chartSlot(date) = YYYY-MM-DD:{am|pm}` — граница 06:00 UTC (09:00 МСК) и 15:00 UTC (18:00 МСК); h<6 → вчерашний pm. prevSlot: pm→am, am→вчера pm. slotLabel = «д 09:00 МСК».
- Таблицы: buildRu (Deezer chart/ru/tracks 50), buildWorld (Deezer /chart/0), buildCountry (Deezer chart/{cc}), buildNew = iTunes topsongs ≤30д + Deezer selection→/album release_date, dedup.
- Движение: withDelta new/up/down/same + move (по сравнению с prevSlot-снапшотом из kvstore; lazy-lock).
- UI: crank (номер), cdelta (NEW/↑N/↓N), #countryRow 8 стран, #chartsSrc (viral/slotText/degraded), блок «Выбор Мирай» (MIRAI_PICKS, 5 youtu.be: fRkrIhJU1bw, -aTkKH9jvU0, XeGt5osm868, SzMtktSUGCQ, eyn7hzKl-QE) в tab=tiktok с подписью «трек-лист не угадываем».

## 8. ЛИРИКА

- Клиент: loadLyrics(t, force) → /api/lyrics → renderSynced: `S._lrcMeta [{t, dur, ws[]}]`, DOM `.lyr-line > .lword`; тик tickLrc(cur) из paintProgress (rAF-цикл): active/past классы, автоскролл `translateY(-target)` (цель = els[idx].offsetTop − fxLyr.clientHeight*.40), слово-подсветка `.lit` + караоке-градиент `.wip` c `--wp%` (frac ВНУТРИ поющегося слова: ws[k] ≤ p < ws[k+1]).
- Режимы (профиль → #lyrDrawChips): verse / line / word / constellations; constellations → drawConstellation(idx): точки по центрам .lword активной строки в #constSvg (r 3.4 lit / 2.2), path-связи rgba(125,211,252,.30), innerHTML заменяется ЦЕЛИКОМ каждый кадр (не +=!).
- Watchdog: armLyrWatchdog 15с + AbortSignal.timeout(12000) — защита от вечного интро.
- **ГВАРД СВЕЖЕСТИ: только `S.cur?.id !== t.id`. НЕ гвардить по S.reqId** (startRun делает ++S.reqId после openTrack — reqId принадлежит стрим-сессии; это уже вызывало P0-баг B10).

## 9. ПЛЕЕР (клиент, app.js)

- Один `S.audio` + AudioContext; reqId-гвварды в stream-пайплайне; prefetch: pointerdown по .trow → warmTrack (api/track заранее, карта S._warm), warmNextOnce на 70% трека; UNLOCK_WAV = data:audio/wav **1.2с тишины** (НЕ нулевой длительности! иначе ended → перескок, баг B9) + `S._unlocking` гвард в onEnded (ended от стаба и от state!=='playing' игнорируется).
- Breaker: 2с не играет → alt-кандидат (`?alt=N&r=rid`), после 3 — «нажми ещё раз»; handleStreamFailure: Range-проба URL → 4xx = track.unavailable (без каскада); stall-watchdog 12с.
- EQ 10-полосный + loudnorm + crossfade, repeat off/all/one, shuffle, прогресс сохраняется (progress/progress-get), resume >5с.
- Диал: updateDial(p,t,dur) → deg = −120 + p*240; `window._dialArcD(a0,a1)` строит дугу R104 на CX150/CY150; dialSeek по клику на циферблат.

## 10. ОФФЛАЙН / ОБОИ

- offline-db.js (IDB `mirai_offline`): треки (blob) + метаданные, usage-учёт, FREE ≤15; sw.js: shell-кеш `mirai-shell-v1` + network-first API; `/api/stream` никогда не кешируется.
- Обои: canvas → MAX 1280px → jpeg .82 → dataURL → IDB `wallpaper/main`; рендер object-fit:cover brightness(.42) без искажений.

## 11. БОТ (@MirasApp_bot, functions/tg/webhook.js)

- Верификация: secret_token header = WEBHOOK_SECRET.
- /start: first-vs-return (новым — приветствие+кнопка WebApp, вернувшимся — короткая); кнопка Menu/launch.
- Колбэки: `about`, `pro_info`, `pro_buy_month`, `pro_buy_year` → createInvoiceLink (currency XTR, payload `${plan.payload}:${uid}`, prices [{label, amount}]) → successful_payment → grantPro (upsert pro.until) + чек-сообщение (plan, сумма ⭐, telegram_payment_charge_id, дата UTC).
- /pro, /stats, /claim_owner, inline_query (поиск прямо из чата через provider.js).
- Custom emoji — честный fallback (Bot API без premium не отдаёт custom_emoji).

## 12. QA: КАК ТЕСТИРОВАТЬ ЛОКАЛЬНО

**Прокси :6780** (qa/serve.py → импорт qa/swarm.py): статика из /home/user/mirai/public + API пробрасывает на прод mirai-ach.pages.dev; страница `/qa?uid=<id>&u=<username>` отдаёт index.html со стабом Telegram WebApp (initData подписывается сервером через sign(uid, uname) тем же TG_TOKEN).

```bash
# рестарт прокси (после КАЖДОЙ правки public/* или qa/swarm.py — кеш _PATCHED живёт до рестарта!):
fuser -k 6780/tcp 2>/dev/null; sleep 1.5
cd /home/user/mirai
export TG_TOKEN=$(grep -oP 'TG_TOKEN="\K[^"]+' /home/user/.mirai.env | head -1)
nohup python3 qa/serve.py > /tmp/serve_mb.log 2>&1 &
```
⚠️ grep-паттерн обязан быть с `\K` (без него в env попадает `TG_TOKEN="9220…` целиком → подпись мусорным ключом → все API 401; в swarm.py теперь defensive-чистка BOT). `pkill -f qa/serve.py` убивает собственный bash — только `fuser -k 6780/tcp` или kill по PID из `ss -tlnp`.

**Подписанный initData (шаблон python):**
```python
import hmac, hashlib, json, time, urllib.parse
pairs = {"auth_date": str(int(time.time())), "query_id": "QASWARM",
         "user": json.dumps({"id": 7458935193, "first_name": "QA", "username": "owner"}, ensure_ascii=False)}
dcs = '\n'.join(f'{k}={v}' for k, v in sorted(pairs.items()))
secret = hmac.new(b'WebAppData', TG_TOKEN.encode(), hashlib.sha256).digest()
init = urllib.parse.urlencode(pairs) + '&hash=' + hmac.new(secret, dcs.encode(), hashlib.sha256).hexdigest()
# заголовок X-Init-Data на каждый /api/*
```

**QA-хук в app.js:** прокси-версия инъектирует `window.__mirai = { S, loadLyrics, openTrack }` внутрь IIFE (перед последним `})();` — s.rfind). app.js — IIFE, наружу ничего не торчит; изнутри доступны S, state, audio и т.д.

**Стаб плеера (headless):** Chromium без AAC/fMP4 — SoundCloud fMP4 не декодирует. Для E2E плеера перехватывать `**/api/stream*` ответом WAV тишины 210с **с поддержкой Range (206)** — без 206 seek даёт media-ошибку → ложный рестарт трека (не баг приложения!). Пример в qa-практике: route.fulfill(status=206, headers={'Content-Range': …}, body=WAV[start:end+1]).

**Грабли headless:** клик по строке результата — только dispatchEvent('click') на .trow (вложенные p перехватывают pointer); .tabbtn[data-tab=profile] переключение вкладок; трек-скрин — ВЕРТИКАЛЬный snap (`trackSnap.scrollTo({top: clientHeight})` — page2 = лирика). view_region y+height ≤ 900.

---

## 13. ТЕКУЩЕЕ СОСТОЯНИЕ (честно)

**Прод v49** (deploy ac49c1f6, коммиты 608c4ae+d3f93aa): закрыты B9–B14 (BUGS.md) — 2×P0: перескок трека при первом тапе сессии (unlock-ended) и отброс валидного ответа лирики (rid-гвард); P1: мёртвый караоке-градиент, накопление полигонов созвездий, невидимые линии стрелки (feDropShadow на нулевом bbox → CSS drop-shadow); P2: центровка активной строки (justify-content:flex-start + margin:auto на интро).

**Самооценка визуала по референсам (скрины, headless): ~7/10 в среднем — dial 8/10, verse 7.5/10, word-караоке 7/10, созвездия 6/10, bg 7/10, halo 6/10.** Требование заказчика ≥9/10 кадр-в-кадр НЕ закрыто.

**Открытые позиции (в порядке приоритета):**
1. Worker-cron 06:00/15:00 UTC (снапшоты чартов 09:00/18:00 МСК) — КОДА НЕТ; lazy-lock в charts.js готов как фолбэк
2. live-темы по цвету обложки (реф 414: палитра из обложки красит фон/halo) — не реализовано (paintHalo сейчас красит fallback #1746C7)
3. halo v2 покадрово (двойные conic-кольца + дым против реф 410)
4. живой Stars-тест оплаты — нужен реальный аккаунт заказчика
5. опознание трек-листов 5 YT-сборников — нельзя угадывать, нужен источник правды
6. полный QA-рой 15 персон (qa/swarm.py) — только на нормальном CPU (в песочнице 17 chrome → launch timeout)

## 14. ПРАВИЛА ЗАКАЗЧИКА (СТРОГО)

1. Не копировать из референсов названия (Aether/ZYX/Mimose/Doppo/Riff/Lumi), логотипы, тексты, артистов, обложки, лица — ТОЛЬКО техники/паттерны. Лого «mia» — только приём cursive + pixel-glitch.
2. 6-й jpg на Google Drive — ЛИЧНОЕ фото заказчика: не подключать. Jar-файлы с Drive не открывать. Drive — только чтение (connector download_file; через curl — логин-стена).
3. Не ломать рабочий прод: без TS-перевода; симптомные фиксы запрещены — только root cause + регресс-проверка.
4. Не называть «проводку функций» выполнением: визуал доводить кадр-в-кадр (≥9/10) итерациями со скринами; самооценки — заниженные/честные.
5. Делать шаги без остановок, по промту и референсам, до полного выполнения.
6. Передавать этот файл только доверенному ИИ/исполнителю — внутри живые прод-секреты.

## 15. РЕФЕРЕНСЫ (13/13, /home/user/mirai_refs/)

- REFERENCES.md — досье. sources/ — 7 mp4 + 5 jpg; sheets/ — 17 шитов.
- 415 Aether = VID_031245.mp4 — ЭТАЛОН: циферблат-плеер, 4 режима лирики, glass Simple/Liquid, crossfade, экспорт-карточка, ч/б-мрамор+акцент.
- 414 ZYX = VID_031236: караоке по словам, live-темы, лава-фон.
- 413 Mimose = VID_030926: агрегатор, лирика на blur. 410 Doppo = VID_030717: TG-бот-фронт, ореол артиста, статистика. 412 Riff = VID_030923: фото-обои за UI. 411 Riff промо = VID_030720: cover-becomes-background. 002304 = Lumi (вне досье).
- jpg: 69a97e карусель-мокап, 442b1793 лого mia (приём cursive+pixel-glitch), fa240d80/8e8d134a/c71fba7a обои (палитра), **a445b5d — ЛИЧНОЕ фото, НЕ ИСПОЛЬЗОВАТЬ**.
- Google Drive file_id для редаунлоада (connector download_file): 69a97e=`1LmDWCeY1RQM6QK939VF880IoUA6HivUS`, a445b5d=`1Eku19Ubv8TxsKv8kdWiCgLnpan94XnkR` (не трогать), 442b1793=`1E3hMZs829llp-f5aU2MKgkzHQznp9jad`, fa240d80=`1oPGpbKD2RAQyy4D6Ulh8l_JRieDlroLg`, 8e8d134a=`1ekEGD4YSN7pA1Z9c362L3gTvZdwRXSw4`, c71fba7a=`1MY03L16ncc6SPDDUVWFXX-B7eOeuBNeZ`; mp4: 031245=`1qOv4Iqzzme-3GH87IkjHPqsIRtalcFzl`, 031236=`1M0GP6QSKw5gQVcVSvbnDWvfQbrqcgXKA`, 030926=`1TtG_iepQHM5wzQl4O5On95DAvTXvTyfl`, 030717=`1BHObVL7yfT4uY7LTlvTwIgObPcSHKu9V`, 030923=`1ZtDPru8_C3hV44vrMI2QhiuioB6ymBlI`, 030720=`184uQjKuYYhOIKCrtLz7IBypShyLqjXV3`, 002304=`1ZnOWZBRa4bWn9i54mGVnCvT9na1VRPga`. Jar (1Kx2AvgI…, 1ynen32h…) — НЕ ОТКРЫВАТЬ.

## 16. ДИЗАЙН-СИСТЕМА

- Палитра: #02040A (фон), #071433 (navy), #1746C7 (royal), #3B82F6 (elec), #7DD3FC (ice/акцент), текст #EAF6FF.
- Glass: Simple/Liquid (html[data-glass]), шрифты self-hosted: Onest (текст), Unbounded (заголовки/цифры), Marck Script (cursive-лого), Cormorant.
- Лого: cursive + pixel-glitch (приём из реф 442b1793, без копирования). Маскот — капля БЕЗ рта (B8 closed).
- FX: 19 эффектов + glyph (10 глифов 16px tx 'chrome'); FREE: aurora, softglow; остальные PRO; fx engine стартует только при видимой странице 2 (page2Visible).
- Экспорт-карточка слушателя: renderCard 720×900 → mirai_card.png (M10, Unbounded не self-hosted в canvas — fallback).

## 17. ВНЕШНИЕ ИСТОЧНИКИ ДАННЫХ (проверено живьём)

- Deezer: `https://api.deezer.com/chart/{cc}/tracks?limit=50` (ru=200), `/chart/0` = global; album: `/album/{id}` (release_date для NEW).
- Apple RSS: `https://rss.applemarketingtools.com/api/v2/{cc}/music/most-played/50/songs.json`, `…/new-releases/50/albums.json` (follow 301→200; ключи entry: artistName, id, name, releaseDate, artwork). Фид newmusicwelove — мёртвый (400, не рефетчить).
- LRCLIB: живой, Blinding Lights synced 37 строк за ~0.6с (кэш-поп) / до 12с холодный.
- SoundCloud HLS→fMP4 moov-патч (lib/sc.js, SOUNDCLOUD_CLIENT_ID), Audius, Archive.org.

## 18. ИНСТРУМЕНТ-ГРАБЛИ ПЕСОЧНИЦЫ (не наступать повторно)

- `pkill -f qa/serve.py` убивает собственный bash → `fuser -k 6780/tcp` / kill по PID.
- Прокси кеширует патчи до рестарта процесса (дважды съел проверку v39/v40 и итерацию полировки).
- generate_image: лимит 10/ход; imageio-ffmpeg ставится pip-ом каждый ход (не персистентен); apt-get без sudo нельзя; sqlite3 CLI есть в /usr/bin.
- QA-рой 15 персон в песочнице не поднять (CPU) — только целевые E2E.
- python-replace без assert портит файлы; browser-клик требует полные аргументы; view_region y+height ≤ 900.

---

_Конец handoff. Следующий шаг нового ИИ: Worker-cron (п.13.1), затем halo/live-темы до 9/10 кадр-в-кадр со скринами на каждой итерации._


## МОСТ МИГРАЦИИ (16.12.2026)
- Старый бот @MiraiMus_bot: webhook → `https://mirai-ach.pages.dev/tg/webhook-old` (тот же WEBHOOK_SECRET); обработчик подменяет env.BOT_TOKEN на env.OLD_BOT_TOKEN (секрет Pages `OLD_BOT_TOKEN`) — отвечает старым токеном, все кнопки/ссылки ведут на @MirasApp_bot. Файл-реэкспорт: functions/tg/webhook-old.js.
- Аватарка нового бота (логотип miras) установлена через Bot API 9.4 setMyProfilePhoto (InputProfilePhoto static + attach://file).

## MINI APP РЕГИСТРАЦИЯ (16.12.2026)
- Root cause «зайдите через Telegram»: у нового бота Mini App не был зарегистрирован в BotFather → TG открывал вкладку без initData → app.js boot() падал и показывал заглушку.
- Зарегистрировано через BotFather /newapp: title «Miras», описание, обложка 640×360 (логотип), URL https://mirai-ach.pages.dev, short_name **miras** → t.me/MirasApp_bot/miras.
- Меню-кнопка бота: web_app «Открыть Miras» → https://mirai-ach.pages.dev/ (теперь валидна).
- Auth: validateInitData принимает initData, подписанный любым из двух токенов (BOT_TOKEN + OLD_BOT_TOKEN, коммит ffcc881) — мост для юзеров старого бота.

## 16.12 (вечер) — РЕДИЗАЙН v3 задеплоен в прод (MV32)
- Прод: деплой **fc695e2f** (ветка main) на mirai-ach.pages.dev — index.html MV32, app.js?v=53, styles.css?v=41, fx/engine.js (MirasFX+MiraiFX alias).
- **ПРАВИЛО ДЕПЛОЯ**: production-ветка проекта Pages = **main**. `wrangler pages deploy public` без `--branch` из git-репо = preview-деплой (алиас redesign-v2.* / master.*). В прод только `--branch main`. Откат: `git checkout master` → `wrangler pages deploy public --branch main`.
- **ЛОВУШКА СЕКРЕТОВ**: в .mirai.env токены исторически `TG_TOKEN`/`OLD_TG_TOKEN`; Pages-секреты `BOT_TOKEN`/`OLD_BOT_TOKEN`. 16.12 вечер: пустой BOT_TOKEN/OLD_BOT_TOKEN уронил прод в 503 «Сервис настраивается» — вылечено re-put + редеплой. В .mirai.env добавлены алиасы BOT_TOKEN/OLD_BOT_TOKEN.
- **Branch-алиасы Pages**: у preview-деплоев секретов НЕТ (env preview пуст кроме plain_text); wrangler3 не умеет preview-секреты non-interactive (REST PATCH deployment_configs.preview.env_vars — no-op для secret_text).
- Редизайн: островок вместо bottombar (#island: 🏠|мини-плеер|👤; barHide/barShow в openSub/closeTrack), плеер = 2 snap-страницы по X (#trackSnap, page2Visible/гейты переписаны на горизонтали), 4 таба текста (lines/const/script/vinyl — setLMode, персист miras_ltab), обои 5 типов (gradient/mono/mosaic/collage/photo, S.settings.wall + IndexedDB, коллаж из обложек canvas), fx-фон = #lyrBg с гейтом .page2on,fx-галерея (scrEffects/openGallery) ВЫРЕЗАНА по спеке (20 фонов-тем удалены), диал-заглушки и tDial/tDeckL/tDeckR# убраны из разметки (guards soft()), чарты: топ-3 «На вершине» + фикс активного таба (.tablink), трек-табы Похожие(/charts?tab=world)/Об альбоме(честные метаданные), Очередь(S.queue), actSheet + «В плейлист» (actPl), карточка слушателя (#cardSheet canvas, «Поделиться» = pactShare), профиль-сетка 2 кол (nth-child 1..16, спейсер скрыт).
- QA-харнесс (в git): scripts/make_qa.js → public/qa_redesign.html (мок TG.WebApp + мок /api; qaerr-оверлей = ошибки+logErr+BIH-ловушка body.innerHTML; SW выключен; cache-bust). Прогон: `node scripts/make_qa.js; busybox httpd -f -p 8123 -h public` → браузер. Файлы qa_*.html в .gitignore, перед прод-деплоем удалять из public/.
- Несовпадения ID после редизайна: только runtime-инъекции (plNewCard/plRename/plDelete/plPlayAll, goSpin, linkPlay/linkAlt) — норма; nickBtn2/nickInput2/nickErr2 (onboarding-дубль), dial* (диал), effCur/galWrap/galDots/fxOpen (галерея удалена), pStatus/stPlayedT (старый профиль) — осознанно отсутствуют.
- Проверено браузером на моках: главная моб+деск, плеер моб+деск (десктоп: текст слева/обложка справа), 4 режима текста, обои (шит+применение), чарты+топ-3, профиль-сетка, плейлисты (мок covers = массивы!), mood-pad, поиск, actSheet, карточка (canvas-скачивание), admin, «Трек из видео», «Об альбоме». НЕ проверено в реальном TG: haptics/BackButton/invoice/аватар с сервера — нужен юзер-тест t.me/MirasApp_bot/miras.
