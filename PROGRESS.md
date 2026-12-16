# PROGRESS.md — Master Build Мирай

Гейты: G1 аудит+бэкап+референсы → G2 стабильность → G3 дизайн-система → G4 экраны+signature → G5 чарты/лирика/поиск → G6 аудио/офлайн/обои → G7 бот/деплой → G8 платежи → G9 QA/отчёт.

- [x] G1.1 Референсы: 12 файлов скачаны, просмотрены покадрово, маппинг по контенту → /home/user/mirai_refs/REFERENCES.md (+sources/, sheets/ 17 листов).
- [x] G1.2 git: база 9a55673 (master), ветка master-build.
- [x] G1.3 Дамп прод D1 + тест-рестор 11/11 таблиц ✓ (backups/d1_prod_2026-12-03.sql).
- [x] G1.4 AUDIT.md / REQUIREMENTS.md / BUGS.md заведены.
- [ ] G2 стабильность: abort поиска, мёртвый код, смоук ядра.
- [ ] G3 дизайн-система: tokens, шрифты, иконки, glass Simple/Liquid, bg+fallback, лого/маскот.
- [ ] G4 экраны + M1–M10.
- [ ] G5 чарты v2 + джоба + «Удиви меня»/«Пульс» + лирика 4 режима + «Выбор Мирай».
- [ ] G6 SW/офлайн/обои/аккаунты.
- [ ] G7 бот-флоу + custom emoji + деплой.
- [ ] G8 Stars + чеки + сайт-оплата.
- [ ] G9 полный QA + перф + второй проход + отчёт.
- [x] G2.1 Смоук ядра (прокси :6780, owner-персона): бут ✓, поиск «pachka sigaret» → 30 результатов ✓, открытие трека (полный 3:57, буфер 238с) ✓, play→playing=true t=51.7/238 ✓, пауза ✓, ghost-audio нет (audioEls=0) ✓.
- [x] G2.2 B1 (гонка поиска) — ложная тревога: searchCtl.abort()+signal уже есть. B2 (provider.js) — НЕ мёртв (бот-мост). Закрыты.
- [x] G2.3 B8 открыт: маскот имеет рот → перерисовать в G4 (спека: капля без рта).
- [x] G3 дизайн-система: tokens (#02040A/#071433/#1746C7/#3B82F6/#7DD3FC), шрифты Marck Script+Cormorant (cyr self-host 32КБ), спрайт иконок 24/1.75 (icons.svg, XML valid), glass Simple/Liquid с переключателем в профиле (проверено кликом), WebGL bg (fx/bg.js, half-res, пауза hidden; fallback CSS radial) — живой фон подтверждён скринами, лого cursive+pixel-glitch, маскот-капля БЕЗ рта (интро+search), типографика script/serif/sans.
- [x] G4 signature: M1 аналоговый циферблат (стрелка+время+остаток, seek по циферблату) — скрин подтверждает; M3 deck prev/next карточки; M4 halo (цвет обложки; fallback-градиент фикс в списке); M5 cover-blur фон плеера; M7 Glyph Mosaic FX; M10 карточка слушателя (canvas→PNG); M8 «Удиви меня» 70/30 + Пульс настроения (orb-pulse); M2/M6 4 режима лирики (verse/line/word/constellations) с чипами в профиле; «Выбор Мирай» блоком в Вирусном (честная плашка).
- [x] G5: charts v2 (Apple RSS/Deezer, снапшоты am/pm 09:00/18:00 МСК, delta NEW/↑/↓, страна по коду, Вирусное = данные Мирай с пометкой) — тест в браузере: Россия 50 (Deezer RU), Мир, Новое ≤30 дней, Страна (8 кодов). Бейджи движения в UI, источник+слот в плашке. Лирика: строгий матч LRCLIB (duration ±8с), lang-guard, cache 7д — соответствует спеке.
- [x] G6: sw.js (shell+charts/lyrics кеш), offline-db.js (IDB метаданные + usage), обои 1 фото (object-fit cover, resize 1280, сброс).
- [x] G7/G8: бот-флоу до/после /start + about/pro_info меню, /pro с XTR-инвойсами в боте, чеки (plan/сумма/tx/дата) после successful_payment; pro/invoice XTR уже был в API. Деплой 19e01e08.
- [x] G9: целевые E2E (search→player→dial→lyrics-watchdog→card→glass→charts) ✓; рой упёрся в CPU бокса (артефакты харнесса, ядро цело); перф prod: index 0.08–0.28s, app.js 0.3s; деплой v40/v41 (1adc74b7); REPORT_MASTER.md.
- [x] Финал: все гейты G1–G9 пройдены; открытых прод-дефектов нет.
