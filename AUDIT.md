# AUDIT.md — Master Build Мирай (G1, 2026-12-03)

База: v29 (прод mirai-ach.pages.dev, бот @MiraiMus_bot id 9220794717, владелец TG 7458935193).
Форензик-аудит v29 целиком: `qa/audit.md` (архитектура, владение состоянием, async-потоки, перф). Здесь — дельта для Master Build.

## 0. Резерв/безопасность (выполнено ДО изменений)
- git: базовый коммит `9a55673` на master, рабочая ветка **master-build**.
- Дамп прод D1 `mirai-db`: `backups/d1_prod_2026-12-03.sql` (2.29 МБ, 11 таблиц).
- Тест-рестор: `/tmp/restore_test.db` — все 11 таблиц совпали по COUNT с продом (users 15, pro 3, rate 341, cache 1617, counters 46, favs 2, history 168, kvstore 37, progress 102, qrstate 1, settings 4). ✓
- Секреты: только в env (`.dev.vars`, `/home/user/.mirai.env`); в код не печатаются. TG-аккаунт юзера не трогаем; управление ботом только через Bot API.

## 1. Что уже работает (БЕРЕЧЬ, не ломать)
- Поиск 5 источников (SC full-length HLS→fMP4, Audius, Archive; itunes/deezer — метаданные), health/breaker, dedupe, варианты запросов (раскладка/транслит), квоты FREE 15/день.
- Аудио-машина: state machine 9 состояний, reqId+AbortController, stalled 12с, prefetch на pointerdown, очередь, repeat/shuffle, качество 160k/96k, EQ 10 полос, crossfade 0/3/6/12.
- Лирика: LRCLIB → Grok → approx (честный NOT_FOUND), интро-стейт, tap-line seek, 5 стилей.
- 19 FX-эффектов (движок 1 canvas+loop, DPR-cap, beat-attack), FX QA 57/57.
- Профиль v3, модерка (isMod), аватар-зеркало ТГ, Pro-планы, администрирование.
- TG-бот хуки: /start, стартовые ссылки, broadcast.

## 2. Разрывы против новой спеки (Master Build) — план работ
| # | Требование промпта | Статус v29 | Работа |
|---|---|---|---|
| 1 | Палитра base #02040A/navy #071433/royal #1746C7/electric #3B82F6/ice #7DD3FC | ч/б + #0A5CFF→#4D7BFF | G3 tokens |
| 2 | Liquid glass + настройка Simple/Liquid | фикс «дешёвый» glass | G3 glass.css + переключатель |
| 3 | WebGL-фон + CSS-fallback | fx-каталог есть, фона-слоя НЕТ | G3 bg-слой + fallback |
| 4 | Шрифты: script (Marck Script cyr), serif (Cormorant/EB Garamond), sans (Onest/Manrope) | Unbounded/Onest | G3 self-host cyr-подмножества |
| 5 | SVG-иконки 24px/1.75px | эмодзи/частично | G3 sprite |
| 6 | Лирика 4 режима (verse/line/word-by-word/constellations) | 5 стилей, word-by-word нет | G4/G5 лирик-движок |
| 7 | Чарты ТОЛЬКО реальные + снапшоты 09:00/18:00 МСК с локом + движение/new/источник/время | кэш 1800с из sources.js, истории нет | G5 charts v2 + cron-worker |
| 8 | «Удиви меня» 70/30, «Пульс настроения» | есть похожее, точных нет | G5 |
| 9 | Офлайн Cache API/IndexedDB/SW | server-side limit 15, SW НЕТ | G6 service worker |
| 10 | Обои: 1 своё фото без искажений | нет | G6 |
| 11 | Лого Mirai cursive+pixel-glitch, маскот-капля без рта | нет | G3/G4 бренд |
| 12 | Бот-флоу до/после /start, custom emoji (Premium, сине-белые) | минимальный | G7 |
| 13 | Платежи: Stars в TG; сайт — карта + чеки | pro/invoice есть (не Stars) | G8 |
| 14 | «Выбор Мирай» (5 YT-компиляций) отдельным блоком | нет | G5 идентификация |
| 15 | Аналоговый циферблат-плеер (реф 415), ореол артиста (410), колода-карусель (images), cover-as-background (412), karaoke-подсветка (414) | нет | G4 signature M1–M10 |

## 3. Известные дефекты v29 → в G2
- app.js search: нет отмены предыдущего запроса (гонка результатов) — qa/audit.md §3.
- lib/provider.js — мёртвый stub (2 стр.) — удалить.
- __mockdev.html — нейтрализован ранее; проверить отсутствие.
- charts-кэш 1800с не проходит валидацию снапшотов — переделка в G5.
- Полный список: BUGS.md.

## 4. Ограничения платформы (честно)
- CF Pages не имеет cron → джоба снапшотов = отдельный Worker с cron-триггером (06:00/15:00 UTC = 09:00/18:00 МСК) + D1-лок; lazy-фолбэк на первый запрос после срока.
- TikTok-чарт: публичного надёжного API нет → блок «Вирусное» строится на реальных данных прослушиваний Мирай с указанием источника в UI.
- Яндекс Музыка: публичного API чарта нет → Россия = Apple Music RU (fallback-цепочка по промпту), источник подписывается в UI.
- Карточные платежи на сайте без платёжного шлюза невозможны → G8 даёт реальные альтернативы (Stars-инвойсы в боте; ручная карта настраивается владельцем в админке, по умолчанию скрыта).
