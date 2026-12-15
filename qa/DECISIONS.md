# Decision Log
- 15.12: SC-интеграция (юзер-промт bot.py) — реализована нативно JS (yt-dlp/Python невозможен на CF), правило: источник нигде не светится.
- 15.12: Full-length rule (раздел 4): превью никогда не играют; it_/dz_ — только метаданные/апгрейд-кандидаты; нет полной версии → «недоступен» (dimmed). Причина: юзер «все треки в полноценном варианте».
- 15.12: TS-перевод отменён — риск для рабочего прода (правило: не сломать поиск/прод).
- 15.12: search-abort (раздел 5) — сделать через S.reqId-подобный счётчик на бэкенд-вызовы UI, БЕЗ изменения бэкенд-контрактов поиска.

## 2026-12-14 вечер — seek/lyrics root cause + инфра
- SEEK/ЛИРИКА БАГ: root cause двойной — битый sidx (offset refcount) + CF strip Content-Length → Chromium streaming-mode. Фикс: sidx v2 (34B header, refcount u16 @32), 206+Content-Range при любом Range, meta-кэш `sc:meta2:`. Деплой-цепочка: b9919043 (18:30) → 77c67b6b (18:37) → cebf5991 (18:47) → **7240effd (18:49, живой)**.
- QA-прокси :6780 переписан на стриминг-пайстры (было: буфер целого файла + 200-chunked) — фейковые 'столлы' больше не артефакт QA.
- MINI_APP_URL: НЕ через `wrangler pages secret put` (создаёт дубликат биндинга → 'Binding name already in use' → deploy stage failure 18:43/18:47). Только PATCH project env_vars. Значение: `https://mirai-ach.pages.dev/?v=31&startapp=v31`.
- public/qa/fxharness.html + public/__mockdev.html удалены из public (в деплое их нет; прод-URL отдаёт SPA-fallback + старый edge-кэш s-maxage 7d истечёт сам, purge pages.dev зоны недоступен).
- index.html ассеты ?v=24. /tmp/final_verify.py: seek 0.51 PASS, drag 0.26 PASS, lyrics active=1/lit=4/past=8, gallery black:[], drift 0.00%.

## 2026-12-14 ночь — UI-раунд v25 (прод 04f40202)
- Action-меню = своё окно (actSheet) вместо showPopup; ТОЛЬКО зациклить/избранное/трек-в-чат. Обратная связь — inline (tNotice внутри плеера, actStatus внутри шита), тосты в плеере убраны.
- /api/sendtrack: sendAudio по fileUrl=стрим-токену; 'chat not found' → «Сначала напиши боту /start».
- Видео-линк из чата: webhook → linktok:<tok> KV (1ч) → deep link startapp=<tok> → app.js opens link sheet и авто-linkSearch. Токен-префикс 'lt' ( lt+8 альфанумериков).
- Прогресс: fill=scaleX, knob=translateX*scale(var(--knobS)); measureBar на open/resize; тест-харнессам читать transform (style.width больше не используется).
- Морф play/pause: классы .playing/.morph на #pPlay; syncPlayIcon больше не инлайтит SVG.
- Ликвид-скраб: тап ≠ драг (порог 30px от ручки), slide-класс для spring-переезда ручки.
- QA-proxy: стримы пайпятся с Content-Range/CL (см. B31); ERR_CONTENT_LENGTH_MISMATCH в логах — редкий обрыв пайсты прокси, не прод (HTTP/2 CF стабилен).

## 2026-12-14 ночь — v27 (прод ecd5d0ca)
- ГЛАВНОЕ: краш 'setting onclick of null' с реального устройства = смешанный кэш WebView. $() теперь null-safe + self-heal по window.__MV (index ставит тег, app.js сверяет; не совпало → один reload через sessionStorage mvHeal).
- TikTok: единственный живой путь — КЛИЕНТСКИЙ резолв (tikwm CORS *, oembed CORS * работают с телефона; всё через CF-egress закрыто антиботом: app-api 530, прокси-релеи 521/522/401/403). /api/link при !meta возвращает {needClient,url}; клиент дерняет tikwm/oembed у себя и присылает q. Денки: 'original sound - X' стрипается.
- Кинематик: #track.cinema анимации (cover/мета/кнопки каскад), снимается через 1.9с; openTrack(t,fromRun,streamUrl,cinema=false) — cinema по умолчанию.
- Градиент body::after под панелью удалён по просьбе юзера.

## 2026-12-15 ночь — v28-конфиг (прод 15af3108)
- TT СЕРВЕРНО: мобильный UA (Android Chrome) на каноничную страницу видео → <script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"> (два подчёркивания в конце id!) → webapp.video-detail.itemInfo.itemStruct: music.title (junk 'original sound' → desc), music.authorName, author.uniqueId. CF-egress страницу отдаёт (432KB) — раньше видели только пустой og:.
- Порядок в isTt videoMeta: oembed → tikwm (ретраи) → mobile-page UNIVERSAL_DATA (новый, без лимитов) → generic ogParse → {needClient} → клиентский tikwm/oembed.
- Проверено E2E на 3 реальных ссылках: точный трек #1 у real-music И у original-sound кейсов.
