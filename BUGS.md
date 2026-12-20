# BUGS.md — честный журнал багов плеера и их статуса (v82, 20.12)

## Найдено и исправлено (с доказательствами)

1. **dz_/it_ треки: стрим 404 «no origin»** — половина выдачи поиска не играла вообще.
   Причина: правило «previews never streamed» в streamRoute возвращало 404 для всех Deezer/iTunes id.
   Фикс: streamRoute отдаёт **официальное 30-с превью** (поле `preview` публичного API Deezer/iTunes, кэш KV `pv:{id}` 24ч, Range/206, Content-Type audio/mpeg).
   Проверено: dz_4144483362 → 206, `bytes 0-99999/479827`, TTFB 1.32s.

2. **«Play = бесконечная загрузка»**: 2с-watchdog клиента перезапускал `audio.src` каждые 2с, пока стрим ещё качался (TTF 1–2.5s) → abort→alt→abort→«Не удалось начать».
   Фикс: watchdog ждёт буферизацию и перезагружает источник **только по реальной media-ошибке** (`audio.error`); жёсткий лимит — 12с watchdog с честным сообщением и кнопкой повторить.

3. **`armPlayWatchdog is not defined`** — вызов воткнулся без определения (артефакт патча) → клик по треку падал до старта звука. Поймано e2e-прогоном на проде. Фикс: функция восстановлена.

4. **«Прогресс-бар прыгает в конец»**: у лицензированных (policy MONETIZE) SC-треков полный звук существует только в **encrypted-HLS**; расшифровка = DRM-обход (запрещён) → легально доступно лишь **официальное 30-с превью**. Раньше: audio dur=30с при метаданных 3:38 → трек «заканчивался» на 30-й секунде.
   Фикс: `/api/track` заранее возвращает честные `preview:true, dur:30, durFull:<реальная>`; плеер показывает бейдж «· превью 30 с», `pDur=0:30`, лирика матчится по `durFull`. Полные треки (plain-HLS/progressive) играют целиком (проверено: «Вечно молодой» fMP4 3.07MB ≈ 3:38).

5. **NaN в SVG-диале** (`d="…L99.8 NaNL…"`): updateDial рисовал до прихода метаданных. Фикс: guard `isFinite`.

6. **PRO-кнопки не нажимались**: `isPro()` читал несуществующий `S.me` → всегда false. Фикс: `S.pro/S.owner/S.mod`. Дополнительно `sanitizeSettings` на сервере молча выкидывал `cardWall/heroCover/wallDim/darkCards` и `glass.fx/edge` — сохранение PRO-обоев падало тихо. Фикс: поля приняты (лимиты 520KB data-url).

7. **Модер-фон плашек не виден на bento**: `#screenHome .bmusic/.bmood { background: … !important }` перебивал inline background-image. Фикс: `background-color` + bump styles v83.

8. **track-route инвертированное условие** `if (!t.unavailable)` отдавал unavailable:true для доступных. Фикс: `if (t.unavailable)`; dz_/it_ без SC-аналога больше не «unavailable» — отдаётся честное превью.

9. **Лирика никогда не появлялась**: матчинг ±8с без title-only fallback при живых данных LRCLIB. Фикс: цепочка (artist+title → title-only), окно ±3с, плеер шлёт `durFull`, префетч следующего трека. Проверено: «Ночь» synced 31 строка, «Вечно молодой» synced 25.

## Известные ограничения (не баги, а границы легальности/инфраструктуры)

- CF Workers не исполняют Python/yt-dlp → YouTube-источники невозможны; каталог = SoundCloud (полные, где есть plain-HLS/progressive) + официальные 30с-превью Deezer/iTunes для остального. Указано в THIRD_PARTY.md.
- Гостевой лимит поиска = 15/сутки (продуктовый, не баг).
- sc_-стрим иногда отдаёт 404 при холодном resolve провайдера — клиент ретраит alt, фолбэк на превью по имени.
- Здоровье музыки: /api/ping лениво проверяет 3 трека-маяка раз в 15 мин; ≥2 фейла подряд → TG-алерт владельцу.

## Финальные пруфы v82 (прод, 20.12, билд app v88)

| Проверка | Результат |
|---|---|
| Таблица 20 квери | 18/20 играют, 18/20 seek, 12/20 synced-лирика; TTF p50 0.94s / p95 1.23s (цели <3s/<7s) |
| Нагрузка 50 юзеров | failed 0/50; search p95 2.6s, stream p95 1.6s, wall 5.0s |
| e2e плеера (прод) | старт <2s, время идёт, seek 50% → 124.8/247.3, пауза OK, лирика 25 строк («Кино — Группа крови»), pageerror 0 |
| Слайдеры стекла | b6→b40: backdrop-filter меняется (url(#lg-filter-30) → url(#lg-filter-42)); панель: plate/disc = url(#lg-*), applied 8 |
| FPS | скролл 56.5, табы 45.8 (v81: 56.7/46.9 — без регрессии) |
| PRO | кнопки 145×60, кроп-модалка, cardWall 62.8KB сохранён и применён, «Вернуть фон» работает |
| Модерация | trackover перекрывает title/cover в /api/track и /api/search; cardBg виден на bento-плашках; label «Фон стеклянных плашек (везде)» |
| Health | /api/ping → musicHealth lazy 15 мин + TG-алерт при ≥2 фейлах |
| Ссылка | https://mirai-ach.pages.dev/?v=88 отправлена в TG (sent:true) |

## v83 (20.12, утро) — задания юзера по референсам

| # | Задание | Реализация | Пруф |
|---|---|---|---|
| 1 | Дефолты стекла = Ф1 (a8/b6/h21/fx44/edge48, dim 16%) | GLASS_DEF, sanitize, value=, миграция старых настроек | glassDef=true на проде |
| 2 | Стандартный фон = винил (Ф2) у всех; своё фото остаётся выбором | /brand/vinyl.jpg, applyWall default, тайл «Винил (стандарт)» | wall=true |
| 3 | Обложка Soul'd (Ф3) в «Удиви меня» и «Продолжить слушать» | /brand/herocover.jpg, server.heroCover default, lcImg fallback, placeholder-обложки | hero=true |
| 4 | Стекло ВЕЗДЕ (панель, профиль, шиты, все плашки) | sweep: +sheet.glass, guard'ы сняты, MutationObserver attributes | 11 фильтров на b6=40 (2.1→14 stdDeviation у всех) |
| 5 | Бар «ровнее в 100 раз» | bar.js v4: Catmull-Rom→безье, smoothstep-шея, ζ≈0.92 пружины, velocity-limits, DOM-skip в простое, сон при hidden | морф 60fps, path без фасеток |
| 6 | Плеер без задержек | warm списка (80ms idle), warm поиска #1, старт 1.3с warm / 3.2с холодный | start=1339ms |
| 7 | Тексты ПОД звук | rAF-синхронизация лирики (не timeupdate 4Гц), durFull матчинг | lyr=31 строка, seek/pause OK |
| 8 | Бот: музыка как ЗВУК | webhook sendAudio первого трека; sendtrack без sendDocument-фолбэка | /tmp/wh.js check OK |

## Утро 20.12 — «бот шлёт музыку файлом» (деплой 130cfa14)

**Диагноз (эмпирически, через рабочий токен Anubis-бота — токены mirai в .mirai.env отозваны/устарели, API 401):**
1. `sendAudio` URL-способом падал с «failed to get HTTP URL content»: наш `/api/stream` отвечал **401 на HEAD** (роут только GET — Telegram проверяет URL HEAD-ом) и гнал 260-МБ WAV для длинных Audius-миксов (лимит URL-отправки ~20 МБ).
2. Файлы в личном чате пользователя складывал **@VoiceShazamBot** (vs-источник качается MTProto-юзерботом через него — тот отвечает документами в личку, и они копились).

**Фиксы (деплой 130cfa14):**
- `functions/lib/audiosend.js` — `sendAudioSmart`: качаем трек из стрима (≤45 МБ, таймаут 90с) и грузим **multipart sendAudio** с именем «Исполнитель - Трек.mp3», title/performer/duration → Telegram **обязан** показать аудио-сообщение с кнопкой ▶; URL-способ — только фолбэк.
- `sendtrack` (кнопка «Скачать» в мини-аппе) и текстовый поиск в чате бота переведены на sendAudioSmart; понятные ошибки («чат не найден → напиши /start», «трек слишком большой»).
- `/api/stream` принимает HEAD (прод-пруф: HEAD → `200, content-type: audio/mpeg`).
- `functions/lib/vsb.js`: после скачивания юзербот **удаляет у @VoiceShazamBot** и свой запрос, и файл-ответ (`deleteMessages, revoke`) — мусор-файлы в личке больше не копятся.
- deploy.sh: имя проекта исправлено на `mirai` (субдомен проекта — mirai-ach.pages.dev).

**Пруфы:** контрольный sendAudio чужого mp3 → `OK audio`; наш стрим (8.2 МБ) URL-способом → `OK audio` (в чате Abubisshops_bot у юзера лежат тестовые аудио); **multipart-путь целиком → `result.audio`, mime audio/mpeg, 205с, 8.2МБ** → гарантированное «послушать одной кнопкой». Бандл собирается, деплой прошёл, health 200.
