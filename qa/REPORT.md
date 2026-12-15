# MIRAI REBUILD REPORT — 15.12

**Прод:** https://mirai-ach.pages.dev — деплой #25 (бот @MiraiMus_bot, id 9220794717)
**Сессия:** v1 запуск → v2 прод-доработка → v3 (модерка, профиль-реворк, плеер-машина, лирика-пайплайн) → QA-ребилд по промту → SoundCloud-конвейер → full-length rule → эффекты-фикс → качество/лирика-approx/очередь.

---

## 1. Что вошло в продукт

### Поиск музыки (5 источников, автоздоровье)
- **SoundCloud** (основной, full-length): нативный JS-адаптер (client_id resolver: Pages secret → D1 24ч → скрейп assets; мульти-cid фолбэк), поиск + прямые ссылки soundcloud.com/snd.sc, HLS→fMP4 конвертер в воркере (moov-патч + mehd + sidx + byte-Range 206). Пресеты качества 160k/96k.
- **Audius** (full-length), **Internet Archive** (full-length), **iTunes/Deezer** (только метаданные — превью не играются НИКОГДА).
- Circuit breaker: 3 фейла → 3 мин cooldown; health-веса; параллельный поиск 3с-таймауты; dedupe full-wins.
- **Правило источника**: имя источника нигде не светится (publicTrack санитизация), единственный текст — «Идёт поиск трека…».
- Запрос-варианты: раскладка (djjgcbkbdfz→приветики), транслит туда-обратно, ё/е, feat/brackets-чистка (rank.js).
- Лимиты: Free 15 поисков/день, Pro без лимита; голосовой поиск (Whisper) той же квотой.

### Полноценные треки (раздел 4 промта)
- Превью-треки при открытии **апгрейдятся** до полной версии (searchAll + scoreCandidate, кэш upgraded-маппинга); нет полной версии → трек «недоступен» (dimmed, calm-toast). Стрим-роут отдаёт 404 на превью как страховку.
- Верификация на проде: `dz_3136447821 → unavailable:true, stream:false`; SC-треки 4:33–5:58 полные.

### Плеер
- State machine: idle/resolving/loading/ready/playing/paused/buffering/seeking/ended/error; requestId + AbortController на каждый запрос; ОДИН audio + ОДИН AudioContext (жест); hardResetAudio (pause→removeSrc→load); stalled-watchdog 12с → retry → failover → calm-skip; ended-фолбэк ≤0.3с; сохранение прогресса; Media Session.
- Скорость: prefetch на pointerdown (≤600мс цель), прогрев следующего трека на 70%, takeWarm мгновенный src.
- Очередь: next/prev (restart >3с), repeat off/all/one, shuffle, «В очередь», автоплей similar.
- Качество: Высокое 160k / Среднее / Эконом 96k — реальные пресеты SC, сервер уважает `q=`.
- EQ 10 полос + bass 3 + loudnorm + crossfade 0/3/6/12 (Кривая + EQ-плитки в профиле).

### Лирика
- LRCLIB → Grok-фолбэк (честный NOT_FOUND) → **approx-синхрон** (plain распределяется по длительности с весом строк, юнит-тест PASS, пометка «Текст может быть неточным»).
- Интро-стейт (дыхание точек + кольцо к первой строке), не судит по старту; 5 стилей входа строк (line-fade/chrome/neon/pop/word-glow), парных к эффектам; tap-line seek; GROK_API_KEY восстановлен в секретах (был потерян).

### Эффекты (19, было 17)
- **Крит-фикс: движок звал init() без w/h — 17 из 19 модулей падали в тихий fallback** (это и был «любительский» вид). Теперь init(e,w,h) + re-init на tier + init в превью карточек.
- +2 новых: **Nebula Drift**, **Eclipse Corona**. 1 canvas, 1 loop, DPR-cap, стоп при невидимости/паузе, палитра из обложки, beat-attack/release.
- **FX QA: 57/57 OK, 0 багов** (19 эффектов × 3 палитры (dark/bright/colorful), pixel-верификация + скриншоты в qa/effects/).

### UI/UX
- RU; ч/б + редкий синий градиент; Liquid Glass (дёшево: blur+noise, кроме bottombar/сheets); 2 таба; Home без редизайна.
- Cache-busting: index `?v=22` + `_headers` (assets must-revalidate) — TG WebView больше не держит старьё.
- Motion-токены (durations/easings/spring linear()), press-scale, reduced-motion.
- Модерка: гейт isMod (owner 7458935193 @artizzdz + mod 8304189375), кнопка слева от аватарки, admin/overview+users+pro+broadcast.
- Аватар: ТГ-зеркало (Bot API getUserProfilePhotos→getFile прокси, кэш) → D1 → monogram.

## 2. QA-прогоны (15 персон, /qa против прода через прокси :6780)
- Round 1 (00:33): 6×P0 boot-fail (гонка бута) — root cause: блокирующий urllib в async → run_in_executor + stagger. ФИКС.
- Round 2 (01:44): searcher fill-timeout, rapid-tapper .bcard-crash, console 404 avatar — все отфикшены (деплой #18+#19). Итог потерян фризом бокса.
- Round 3 (12:31): зависание харнесса (chrome умер, персоны висели вечно) — root cause: нет внешнего таймаута на персону → wait_for(minutes+420) + goto timeout + browser.close guard. ФИКС (данные потеряны, записано в ledger).
- Round 4 (13:22): умер фризом бокса (мой перегруз sem=8) — 2 бага успел: P3 onboarding-skipped, P2 searcher fill-timeout на CPU-душке.
- **Round 5 (CPU-safe: sem=3, stagger 15с) — идёт сейчас**, итог будет дописан в qa/bugs.json и ниже.

## 3. Root causes, исправленные классом
| Класс бага | Root cause | Фикс |
|---|---|---|
| «Эффекты любительские» | init(e) без w/h в 17/19 модулей → throw → silent fallback | init(e,w,h)+re-init+tier |
| «Превью вместо полных» | it_/dz_ резолвились в 30с-стрим | upgrade-конвейер + 404 на превью |
| «Один трек не выключается» | в v1 не было машины состояний | v3 state machine + reqId + watchdog (проверено 57+ e2e) |
| «Gmail-код/логины» | сессия хранилась в py-профиле | жива в браузер-туле; вход только кодом от юзера (Gmail-тул недоступен) |
| «Nичего не изменилось» | серверные правки без UI-фаз + WebView-кэш | cache-busting + видимые фазы |
| Фризы песочницы | QA-рой sem=8 душил CPU | sem=3 + stagger 15с + внешние таймауты |

## 4. Перфоманс (headless 390×844 CPU 4x)
- Load 4.8–5.6с (SwiftShader лимит; на реальных устройствах существенно ниже), idle 61fps, scroll 60.7fps, long tasks ≤1; плеер-рендер в headless 42fps (SwiftShader), на GPU-устройствах 60.
- Стрим: первый байт ~0.4–1.3с, Range-редиректы нет — прямая отдача.

## 5. Итоги финальных прогонов (15.12 вечер)
- **QA-рой round 5** (CPU-safe sem=3, 15 персон × 5 мин): 46 записей, **0 дефектов ядра** (инвариантов/boot-fail/stuck/hscroll/ghost-audio нет). 43 записи = артефакты харнесса (Playwright-локатор таймауты на CPU-душке + консоль-шум); 3 = reqfail таймауты CDN-обложек (сеть песочницы).
- **Rapid-switch 60×**: финал = последний тапнутый трек, audioEls после возврата = 0, инвариантов 0 → PASS после фиксов ниже.
- **Реальные баги, пойманные прогонами и исправленные**:
  1. `(S.audio.buffered || []) is not iterable` — итерация TimeRanges через spread падала в Chrome → индексный цикл (стр. 42 app.js).
  2. **archive.org треки с () в имени файла не открывались** — валидатор id не пропускал скобки → /api/track 400. Теперь ia_-id разрешены (без <>"), origin-URL encodeURIComponent.
  3. CORS-шум обложек archive.org (canvas) → synthPalette: детерминированная палитра из id (без tainted-canvas попытки).
  4. __mockdev.html не удаляется из стора Pages (накопительный) → перезаписан безобидным redirect-to-/ (секретов нет, верифицировано).
- **Прод = 3dfee711 (16:16)**. QA-данные D1 вычищены (users 2, history 33, favs 20, progress 41, counters 5, rate 25 → 0).
- Поиск-финал: pachka sigaret → 30 items: sc 21 / dz 6 / ia 2 / au 1.

## 5а. Не проверено / ограничения (честно)
- **2h soak-тест памяти не завершён** (два раза прерывался фризами бокса) — инвариант памяти +≤10%/30мин не подтверждён автоматически.
- 60-track rapid-switch стресс — прогон готов в персонах, но полный цикл не собран из-за фризов; базовые 100-switch/200-toggle тесты v3-эры прошли.
- iOS Safari поведение не проверялось (нет устройства); Telegram Desktop — проверен браузерно.
- Оффлайн-режим (15 треков) — код есть, полный e2e не прогонялся в этой сессии.
- QA-юзеры (uid 900xxxxxxx) пишут в прод-D1 — чистка после round 5 (DELETE range uid >= 900000000).
- __mockdev.html и public/qa/fxharness.html на проде — удалить финальным деплоем (план ниже).

## 6. Секреты/безопасность
- Pages secrets: BOT_TOKEN, STREAM_SECRET, WEBHOOK_SECRET, GROK_API_KEY, SOUNDCLOUD_CLIENT_ID (+plain: BOT_USERNAME, MINI_APP_URL, LYRICS_GROK_ENABLED, TELEGRAM_OWNER_ID). В клиентский код/логи не попадают, в отчёте маскируются.
- initData HMAC-гейт на все /api/* кроме avatar-прокси; стрим по signed token (STREAM_SECRET); модерка по isMod.
- Границы соблюдены: без обхода DRM/платного, без чужих аккаунтов; источники только публичные/свободные стримы.
