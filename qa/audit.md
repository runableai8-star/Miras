# Mirai Forensic Audit (Phase 0) — 15.12, деплой #20 (281037c1)

## 1. Карта архитектуры

### Клиент (public/)
- **index.html (441 стр.)**: экраны — #scrHome (bento: чарты, голос, настроение, тикток, продолжить, удиви, избранное, офлайн, трек дня, недавнее), #scrCharts (+#scrChartsSub список), #scrProfile (v3-реворк: аватар-зеркало ТГ, ник-pencil, EQ-плитки, Кривая, sleep/speed/lyrics-настройки, эффекты-карточка, темы Pro, библиотека 2×2, Pro-планы, О приложении), #track (плеер: hero-обложка, контролы, снап: страница 2 = эффекты-галерея), #lyrIntro/#lyrRetry, hdraw (мод-кнопка + mark), scrAdmin (мод-панель), confirmSheet, лимит-щит #limitSheet, bottombar 2 таба, QA-оверлей (#qaov, localStorage.mirai_qa=1).
- **app.js (1499→~1510 стр.)**: S — единый стор (state машина idle→resolving→loading→ready→playing/paused/buffering/ended/error; reqId + AbortController-политика через api()); ОДИН audio + ОДИН AudioContext (жест), hardResetAudio (pause→removeSrc→load→clear stallTimer); stalled 12с → handleStreamFailure; ended-фолбэк ≤0.3с; очередь S.queue/S.qIndex + startRun; paintAvatar (tg→avatar/tg→avatar/get→monogram, S._avaTried, visibilitychange сброс); buildProfileControls v3; bindAdmin/renderAdmin (isMod); lyrics-пайплайн (lyrIntro-точки+кольцо, /api/lyrics, synced-рендер, tap-line seek, retry); FX: window.MiraiFX (17 эффектов, 1 canvas+loop, reduced DPR, стоп при невидимости, FREE aurora/softglow, Pro trial 10с).
- **styles.css (486+3 стр.)**: тёмная ч/б тема, liquid glass (glass, дёшево: полупрозр. + blur + noise base64-тайл, ПОЧИНЕН ERR_INVALID_URL), редкий синий градиент #0A5CFF→#4D7BFF на ключевых кнопках, bottombar фикс (44px хиты), safe-area.

### Бэкенд (functions/)
- **api/[[route]].js (724 стр.)**: роуты: me, register, avatar(get/tg публичные до auth), search (квота FREE 15/день, D1-кэш 900с), voice (Whisper AI), charts (4 таба, кэш 1800с), mood (mood:config KV), track (streamToken), stream (прокси Range+signed), lyrics (LRCLIB→Grok, кэш 7д/6ч), trending (KV trending:main), play/progress/settings/favorites/history/offline, pro/invoice/status, admin/* (isMod-гейт: overview/users/user/pro/broadcast/mods), trackday. publicTrack() вырезает sid/_src/_w/_score/streamHint — источник не светится. НОВОЕ (15.12): runSearchPipeline dedupe full-wins; resolveUnified it_/dz_ → upgrade→unavailable; streamRoute preview → 404; sc_ ветки (scStream).
- **lib/sources.js**: реестр источников {audius 1.0, sc 1.0, itunes .8, deezer .8, archive .7}; health+breaker (3 фейла → 3мин cooldown); searchAll параллельно с таймаутами; charts.
- **lib/sc.js (291 стр.)**: SoundCloud: client_id resolver (env→D1 24h→скрейп assets, GOOD_CID memo), scSearch/scResolve/scTrackMeta, HLS→fMP4 (aac_160k, moov-патч+mehd+sidx, sizes через Range 0-0), scStream byte-Range 206 ReadableStream; withSlot лимитер ≤4/изолят; мета-кэш D1 1800с + hot memo 15мин.
- **lib/rank.js**: normalize/variants (layout-fix, translit туда-обратно)/scoreCandidate/mergeDedupe.
- **lib/db.js**: D1-таблицы users/pro/rate/counters/settings/history/favs/cache/kvstore/progress; cacheGet/cachePut (TTL-JSON); init env.__dbReady memo.
- **lib/auth.js**: initData HMAC (secret_key=HMAC('WebAppData',BOT_TOKEN)); lib/lrc.js parseLrc; lib/provider.js stub (2 стр. — dead code, кандидат на удаление); config.js: FREE_SEARCH_LIMIT 15, FREE_OFFLINE 15, EFFECTS, PRO_PLANS, TTL, NICK_RE.
- **tg/webhook.js**: бот-хуки (start, стартап-ссылки, broadcast).

### Внешние вызовы
api.audius.co (хосты+поиск+stream), api-v2.soundcloud.com (client_id/поиск/resolve/tracks/media+playback.media-streaming CDN), itunes.apple.com, api.deezer.com, archive.org (advancedsearch+metadata+download), lrclib.net, api.groq.com (лирика/текст-фолбэк), Workers AI (whisper), Bot API (getUserProfilePhotos/getFile, sendMessage).

### KV-семейства (D1 cache/kvstore)
cache: search:*, charts:*, hint:*, track:*, sim:*, lyrics:*, sc:cid, sc:meta:*; kvstore: trending:main, mood:config, mods, avatar:*, tgph:*.

## 2. Таблица владения состоянием
| Состояние | Владелец | Пишут | Читают |
|---|---|---|---|
| Текущий трек | S.cur (app.js) | playFromList/openTrack/startRun | рендеры плеера/рядов |
| isPlaying | S.state/S.audio | аудио-машина (только!) | UI, QA-оверлей |
| Позиция | S.audio.currentTime | аудио | прогресс, lyrics engine |
| Очередь/индекс | S.queue/S.qIndex | startRun, меню трека | next/prev, run |
| Настройки | D1 settings + локальный кэш | buildProfileControls | EQ/FX/lyrics/sleep |
| Избранное/история | D1 favs/history | бэкенд | профиль, продолжить |
| Pro | D1 pro | pro/invoice, admin | /me, гейты |
| Поиск-запрос | локальный input | юзер | searchAll |
Двух владельцев НЕ найдено; дубликат позиции в UI не держится (прогресс читает audio напрямую).

## 3. Async-потоки и отмена
- api(): fetch c X-Init-Data; отмены НЕТ (короткие, неуязвимы для гонок, кроме search).
- search: НЕТ AbortController при новом запросе — риск гонки результатов (дефект, fix: requestId).
- openTrack: rid++ инвалидирует стрим/лирику — ок; openTrackById без rid — ок через openTrack.
- coverPalette/lyrics: слушают rid — ок.
- sc.js: все fetch с AbortSignal.timeout; ReadableStream сегментов — прерывается крашем стрима (норм).
- Дефект: runSearchPipeline Groq-фолбэк 6с + verify-цепочка может подвесить ответ до ~15с (частично mitigate кэшем).

## 4. Таймеры/листенеры — инвентарь
- app.js: stallTimer (clear в hardReset — ок), progress rAF/интервал плеера (один, привязан к open), FX-цикл (останавливается при hidden — ок), visibilitychange (avatar reset), Telegram-события (BackButton — односвязно), lyrics автоскролл (пауза 3с).
- Найтое: resize-листенеры FX — снимаются в previewOff; audio-события навешиваются 1 раз на единственный элемент — ок.
- Дефектов утечек в горячем пути не найдено; остались candidates: toast-таймеры стекуются (2.9 — одноуровневые, поверх не перекрывают).

## 5. Зависимости/мёртвый код
- Внешних библиотек НЕТ (весь код свой; шрифты self-host Unbounded/Onest). Bundle ~150KB JS.
- Мёртвое: lib/provider.js (2 стр. stub) — удалить; __mockdev.html — удалить перед финалом; badge30/превью-ветки UI — очищаются полным переходом на full-length.
- Дубликатов библиотек нет.

## 6. Мёртвые контролы
- control_registry v5: **70/70 живых** (последний прогон после #18). Перепроверить после правок раздела 4 (unavail-ряды).

## 7. Статический анализ
- node --check по всем JS — OK. ESLint/TS: код ES-модули без типов; практично: JSDoc-проверки только для новых модулей (sc.js) — принято, полный TS-перевод НЕ делать (риск сломать рабочий прод — правило юзера).

## 8. Профиль (headless-shell 390×844, CPU 4x — SwiftShader)
- load 4.78–5.57с; idle 61fps; scroll 60.7; player 42.3 (лимит headless, не прод); long tasks ≤1. После #20 SC-стрим: старт воспроизведения ~1.3с sandbox / цель ≤600ms — требует prefetch на pointerdown (в плане 3.6).

## 9. Вердикт: что ломать, что беречь
- БЕРЕЧЬ (работает, верифицировано): аудио-машина, SC-конвейер, dedupe/ранк, лирика-пайплайн, FX-каталог, admin, аватар-цепочка.
- ПЕРЕДЕЛАТЬ: поиск-abort (5), motion-система (8) как единый transition manager, prefetch/старт-скорость (3.6), verify-конвейер 4 (заголовки/первый Range-чтение кандидата), quality levels, results-меню (share/add next).
- Симптомные фиксы запрещены: каждый баг 2.1–2.17 → root cause + regression-тест.
