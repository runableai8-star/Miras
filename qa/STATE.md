# Mirai REBUILD STATE — обновляется после каждого майлстоуна

**Правила юзера (жёстко):** поиск НЕ ломать (SC-конвейер #20 остаётся); треки только полноэканные
(превью никогда не играют); RU UI; источник не называть; ч/б + редкий синий; Liquid Glass дёшево;
Home не редизайнить; секреты только Pages secrets; не обходить DRM/платный доступ; не входить в чужие аккаунты.
**Работа автономная, без остановок. Продолжение — с этого файла.**

## Прод
- Прод = **281037c1** (#20, Pages mirai → https://mirai-ach.pages.dev). Секреты в deployment_configs:
  BOT_TOKEN, STREAM_SECRET, WEBHOOK_SECRET, GROK_API_KEY, SOUNDCLOUD_CLIENT_ID (+ plain BOT_USERNAME, LYRICS_GROK_ENABLED=true, MINI_APP_URL, TELEGRAM_OWNER_ID).
- ⚠️ __mockdev.html УДАЛИТЬ перед финальным деплоем.

## 15.12 ~14:15 (жалоба юзера «ничего не изменилось» → видимые фазы)
- **Root cause жалобы**: #19-#21 меняли серверную логику (полные треки/скорость/upgrade) — в UI не видно. Плюс TG WebView кэшировал ассеты.
- **Cache-busting**: index.html ?v=22 + public/_headers (assets must-revalidate, html 300s).
- **FX engine: найден канонический движок public/fx/engine.js** (не effects.js — осиротевшая копия, удалена; я правил не тот файл). fx/engine.js — lazy-модули /fx/{id}.js + META.
- **КРИТ-фикс (класс багов): движок звал init(e) БЕЗ w/h; 17 из 19 модулей используют w/h в init → throw → тихий fallback → пустые/неверные превью и живые эффекты.** Фикс: init(e,w,h) + re-init на setTier + init в renderFrameInto (превью карточек).
- **+2 эффекта**: Nebula Drift (облака+стардаст, lighter-blend), Eclipse Corona (корона-арки+блеск диска+частицы). Каталог 19 (в UI исправлено «17 эффектов»→«19»).
- **effects_qa.py полностью переписан под реальный API** (engine singleton, setEffect, __pixels полный кадр+nz-счёт). Финал: **57/57 OK, bugs: 0** (3 палитры × 19 эффектов, скриншоты qa/effects/).
- UI-верификация в браузере: __mockdev → поиск → трек SC → Эффекты → галерея показывает Nebula Drift + Eclipse Corona, эффект рендерится (скрин), лирика-интро (точки+кольцо).
- Round 3b роя погиб во фризе (2 бага: onboarding-skipped P3, search-err P2 на fill timeout) — перезапустить.
- GROK_API_KEY восстановлен в секретах (был потерян — лирика-фолбэк молча не работал).

## 15.12 16:20 — ФИНАЛ сессии
- Прод = **3dfee711** (#28: качество/approx/очередь + TimeRanges-фикс + ia-ids + synthPalette + mockdev-нейтрализация).
- Round 5 (CPU-safe sem=3/stagger 15): 0 дефектов ядра. Rapid-switch 60×: PASS (audioEls 0, инварианты 0).
- QA-D1 вычищена (0 qa-юзеров). __mockdev = redirect-стаб.
- Все правила юзера соблюдены: поиск цел, full-length, источник скрыт, секреты в Pages.

## Фазы (из промта-ребилда)
- [x] Раздел 4 (full-length) — реализовано ДО аудита (юзер: «не сломай поиск, все треки полноценные»):
  dedupe full-wins; resolveUnified it_/dz_ → upgrade через searchAll + scoreCandidate (кэш upgraded) → unavailable;
  /api/track unavailable → без stream; streamRoute it_/dz_ → 404; UI: .trow.unavail + «недоступен» + calm toast; tMeta без слова «превью».
- [ ] Phase 0 аудит → qa/audit.md (в процессе)
- [ ] Phase 1 баги 2.1–2.17 → regression-тесты
- [ ] Phase 2 ядро: 3 плеер (v3-основа есть: S.state машина, reqId, hardResetAudio — доп. проверки), 4 full-length verify-углубить, 5 поиск (layout-fix есть в rank.js), 6 лирика (v3-пайплайн есть), 7 эффекты (17 в каталоге, FX API реальный), 8 motion-система (токены+transition manager)
- [ ] Phase 3 экраны по спецификации
- [ ] Phase 4 платформа/бот/платежи
- [ ] Phase 5 перф
- [ ] Phase 6 QA-роны до exit-критериев: 3 чистых круга ×15, registry 100%, invariants 0, 60-track rapid-switch, lyrics ≤300ms, 2h soak, перф 55fps@4x
- [ ] REPORT

## Хвост прошлых сессий (не забыть)
- effects_qa.py — переписать под реальный FX API (renderFrameInto НЕ существует; есть window.MiraiFX {engine, META(17), EFFECT_LIST, DEFAULTS, previewOn/previewOff}).
- qa_* юзеры (uid 900xxxxxxx) в прод-D1 — чистить после круга (диапазонные DELETE uid >= '900000000').
- Round 2 после фриза не собран; round 1 = 6 P0 boot-fail (фиксы: stagger i*8, run_in_executor — в swarm.py 6).
- control_registry 70/70 (v5) — перегнать после правок UI.
- /tmp/real_initdata.txt протухает ~15.12 02:40 → /tmp/getwebview.py регенерит.

## Инфра-заметки
- QA: qa/swarm.py (15 персон, stagger 8s, bugs → qa/bugs.json), serve.py прокси :6780 (same-origin /qa+/api), :6780 убивать по PID из ss -tlnp.
- Groq-ключ: /home/user/algorithm/ai_keys.json['groq'] = GROK_API_KEY (секрет прод восстановлен 15.12).
- SC client_id: секрет SOUNDCLOUD_CLIENT_ID + D1-кэш 24h + скрейп-фолбэк (lib/sc.js).
- HLS→fMP4: sc.js scStreamMeta/scStream — moov-патч+mehd+sidx+Range-206; верифицировано в Chromium (seek 200с ок).

## 15.12 ~21:45 — Визуальный ремонт профиля (по скриншоту юзера) — прод
- **Кольцо аватара**: раньше ринг 132px на 120px-аве БЕЗ обёртки → касался и обрезался (position:absolute без якоря). Теперь .pavawrap 132px, ава inset 7px → кольцо концентричное с зазором, ничего не касается.
- **Pro-раздел наверху** (после статистики, перед Звук): премиум-плита prohero — синий edge + shimmer-свип по диагонали, «Mirai Pro» градиентный текст, benefits 2×2, кнопки месяц/год рядом. При активном Pro кнопки скрываются, «Pro активен — всё доступно» + дата. Старый блок снизу удалён.
- **EQ «Кривая»**: ползунки-слайдеры УДАЛЕНЫ → вертикальные тач-бары 10 полос (drag вверх/вниз, −12..+12, всплывающее значение, haptic). Root cause жалобы «ползунки»: rowlbl+range паттерн.
- **Анимации входа профиля**: .anim каскад phero→stats→карточки (prise 0.42s emph-out, ступени 50-60мс, reduced-motion off) — переигрывается при каждом открытии таба.
- **+2 эффекта-премиума (итого 21)**: Silk Ribbons (flow-field strands, MIT-паттерн) + Halo Spectrum (круговой спектр-нимб, MIT-паттерн). licenses.txt в проде + кредит в «О приложении». Render-test: silk nz 6703 PASS, halo 6446 PASS.
- Деплой = #30-31. Скриншоты верификации: профиль (кольцо зазор, Pro наверх), EQ-бары статусные «62/125/250: 0».

## v25 ночь (прод 04f40202, 23:1x)
- seek/лирика рут-кауз убиты (B31), UI-раунд v25 (B32): морф, ликвид-скраб, action-окно, трек-в-чат, видео-из-чата, обложки eager+preconnect, линк-шит компоновка, плавность.
- Контрольные: CONTINUE 85ms/играет; скраб touch 0.51/тап 0.26; lyrics active=1 lit=4 past=8; link E2E PASS; drift 0.00%; gallery black [].
- Открыто: TT-ссылки из CF лимитируются tikwm (принято); harness ERR_CONTENT_LENGTH_MISMATCH = QA-прокси шум.
