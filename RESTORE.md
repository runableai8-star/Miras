# MIRAS — полный проект в одном файле

Это **всё** по проекту Miras: код, git-история, секреты, ключи API, инструкция публикации.
Версия на проде на момент упаковки: **v74-20261218** (https://mirai-ach.pages.dev).

> ⚠️ **В файле полный доступ к проекту**: токен Cloudflare (деплой), токен бота,
> секреты стрима и webhook. Не публикуй и не пересылай посторонним.

---

## 1. Что это за проект

**Miras** — музыкальный Telegram Mini App:
- фронт: `public/` (vanilla HTML/CSS/JS, без сборки), публикуется как статика Cloudflare Pages;
- бэкенд: Cloudflare Pages Functions — `functions/api/[[route]].js` (все `/api/*`), `functions/tg/webhook.js` (`/tg/webhook`);
- БД: Cloudflare **D1** `mirai-db`;
- бот: Telegram **@MirassApp_bot** (webhook + mini app кнопка);
- музыка: SoundCloud через `functions/lib/sc.js` (только progressive mp3; DRM-потоки cbc/ctr **не обходятся** — честная ошибка, так и должно быть);
- AI-binding Workers AI (`[ai]` в wrangler.toml), лирика через GROK (ключ опционален).

**Инфраструктура (текущий аккаунт):**
| Что | Значение |
|---|---|
| Cloudflare account id | `8ec6c273f5ff797a884116b598b899d2` |
| Pages проект | `mirai-ach` → https://mirai-ach.pages.dev |
| D1 | `mirai-db` / `127e0aec-25ea-4cff-9ed8-d9dad61b8264` (уже в wrangler.toml) |
| Бот | @MirassApp_bot (TG_TOKEN), владелец-логика TELEGRAM_OWNER_ID=`7458935193` |
| Кнопка «Miras обновлён» | уходит в chat `8304189375` через `POST /api/tgadmin?k=WEBHOOK_SECRET` |

---

## 2. Состав архива

```
MIRAS_FULL/
├── RESTORE.md                ← этот файл
├── .mirai.env                ← ВСЕ СЕКРЕТЫ (см. §3)
├── mirai/                    ← сам проект (git-репозиторий с полной историей)
│   ├── deploy.sh             ← деплой одной командой (./deploy.sh)
│   ├── wrangler.toml         ← конфиг Pages: vars, D1, AI binding
│   ├── .dev.vars             ← секреты для локального запуска
│   ├── public/               ← фронт: index.html, app.js, styles.css, brand/knot.jpg, build.json…
│   ├── functions/            ← бэкенд: api/[[route]].js, tg/webhook.js, lib/{db,auth,sc,provider,charts,lrc,rank,sources,vsb}.js
│   ├── backups/d1_prod_2026-12-03.sql   ← дамп БД на 03.12
│   ├── REPORT_1712.md        ← отчёты по дням (17.12 + 18.12, v73/v74, замеры скорости)
│   ├── MIRAI_BRIEF.md / MIRAI_CODE.md / MIRAI_HANDOFF.md / REQUIREMENTS.md
│   ├── AUDIT.md / BUGS.md / PROGRESS.md / REPORT_MASTER.md
│   └── qa/                   ← QA-скрипты прошлых итераций
├── qa_tools/mock_api.mjs     ← локальный мок API (:8124) для визуальной проверки без прода
└── docs/
    ├── VIDEO_ANALYSIS.md     ← разбор видео юзера (122.77с, 810×1800, БЕЗ аудио, таблица багов)
    ├── refs_new/             ← превью 9 реферансов
    └── references_original/  ← исходные фото-референсы (главная 174823, профиль 174909)
```

НЕ включено (не нужно для запуска): `node_modules`, `.wrangler` (кэш), кадры из видео
(`/home/user/vid/`, само видео 45 МБ), `mirai_code_v50.zip` (устарел).

---

## 3. Секреты (`.mirai.env` в корне архива)

| Ключ | Что это | Куда |
|---|---|---|
| `CF_TOKEN` | Cloudflare API token — деплой Pages | `export CLOUDFLARE_API_TOKEN=$CF_TOKEN` перед wrangler |
| `TG_TOKEN` | токен бота @MirassApp_bot | Pages secret `BOT_TOKEN` (уже стоит на проде) |
| `STREAM_SECRET` | подпись стрима (`/api/stream`) | Pages secret `STREAM_SECRET` |
| `WEBHOOK_SECRET` | секрет webhook Telegram + tgadmin | Pages secret `WEBHOOK_SECRET` |
| `SOUNDCLOUD_CLIENT_ID` | клиент SC | Pages secret `SOUNDCLOUD_CLIENT_ID` |
| `BOT_TOKEN`, `OLD_BOT_TOKEN`, `OLD_TG_TOKEN` | текущий/старые боты | Pages secret `BOT_TOKEN`, `OLD_BOT_TOKEN` |
| `TG_OWNER` | твой chat id (8304189375) | справочно |

Функции читают env: `DB`, `BOT_TOKEN`, `OLD_BOT_TOKEN`, `STREAM_SECRET`, `WEBHOOK_SECRET`,
`SOUNDCLOUD_CLIENT_ID`, `TELEGRAM_OWNER_ID`, `MINI_APP_URL`, `BOT_USERNAME`,
`GROK_API_KEY` (опц.), `TG_SESSION/TG_API_ID/TG_API_HASH/TG_VSB_PEER` (опц., для vsb).
Vars (`MINI_APP_URL`, `BOT_USERNAME`, `TELEGRAM_OWNER_ID`, `LYRICS_GROK_ENABLED`) уже в wrangler.toml.

---

## 4. Быстрый старт в новом чате / на новой машине

```bash
unzip MIRAS_FULL_v74.zip && cd MIRAS_FULL/mirai
npm install                        # нужен только wrangler/esbuild, functions не зависят от node_modules
source ../.mirai.env               # секреты в окружение
export CLOUDFLARE_API_TOKEN="$CF_TOKEN"

./deploy.sh                        # деплой прода + кнопка «Miras обновлён» тебе в Telegram
# эквивалент вручную:
npx wrangler pages deploy public --project-name mirai-ach --branch main --commit-dirty=true
curl -s "https://mirai-ach.pages.dev/api/tgadmin?k=$WEBHOOK_SECRET" \
     -X POST -H 'Content-Type: application/json' \
     -d '{"url":"https://mirai-ach.pages.dev"}'     # кнопка владельцу (sent:true)
```

Проверка, что прод живой: `curl https://mirai-ach.pages.dev/build.json` → `{"v":"v74-20261218"}`.

### Если поднимаешь в ДРУГОМ аккаунте Cloudflare с нуля
```bash
npx wrangler d1 create mirai-db            # возьми новый database_id → замени в wrangler.toml
npx wrangler d1 execute mirai-db --remote --file backups/d1_prod_2026-12-03.sql   # схема/данные
for k in BOT_TOKEN OLD_BOT_TOKEN STREAM_SECRET WEBHOOK_SECRET SOUNDCLOUD_CLIENT_ID; do
  npx wrangler pages secret put $k --project-name mirai-ach
done
npx wrangler pages project create mirai-ach --production-branch main
# webhook бота (после первого деплоя):
curl "https://api.telegram.org/bot$TG_TOKEN/setWebhook?url=https://mirai-ach.pages.dev/tg/webhook&secret_token=$WEBHOOK_SECRET"
```
В том же аккаунте ничего из этого не нужно — всё уже привязано.

---

## 5. Правила работы с кодом (важно, выработано на багах)

1. **Любая правка UI = версионирование**, иначе кеш убивает изменения:
   - `public/index.html`: поднять `?v=` у `app.js` и/или `styles.css`;
   - `functions/tg/webhook.js`: `APP_BUILD = 'vNN-YYYYMMDD'`;
   - `public/build.json`: `{"v":"vNN-YYYYMMDD"}`.
2. После деплоя всегда слать кнопку: `POST /api/tgadmin?k=$WEBHOOK_SECRET` — старые кнопки в чате открывают старый URL.
3. **Анимированные фоны НЕ возвращать** — выпилены по требованию владельца (fx/ удалён полностью).
4. Фон-фото должно отображаться и в плеере, не только на главной.
5. Начало музыки = момент фактического звука (watchdog по currentTime), не появление pause-иконки.
6. Цель скорости: готовность звука ≤2с (замер v73: resolve 0.41с + TTFB 206 1.19с ≈ 1.6с).
7. Нижняя панель — ровно 3 таба: Главная / Мини-плеер / Профиль; смена таба закрывает плеер.
8. Проверять всё самому в песочнице/браузере; «сделано» говорить только после живой проверки.

---

## 6. Локальная проверка без прода

```bash
# вариант A — настоящий Functions-стек (.dev.vars подхватится сам):
cd mirai && npx wrangler pages dev public --port 8788

# вариант B — лёгкий мок API для визуальной QA:
node ../qa_tools/mock_api.mjs        # :8124, роуты /__qa/compare-home, /__qa/music, /__qa/walldim, /__qa/phone…
```

Скрин прода (мобильный вид): любой headless-хром, окно **405×879**, ждать ≥12с (иначе чёрный кадр).

---

## 7. Карта ключевых файлов

| Файл | Что внутри |
|---|---|
| `public/index.html` | разметка, hero-карточка «Моя музыка» (knot + dotted-wave), версии `?v=` |
| `public/app.js` | вся логика (плеер, поиск, «Моя музыка», фон/IDB, `__miraiQA`, buildDotwave в конце) |
| `public/styles.css` | все стили, `.bmusic` (hero-карточка), тема |
| `public/brand/knot.jpg` | knot-обложка, вырезанная из фото-референса владельца |
| `functions/api/[[route]].js` | все `/api/*` (search, track, stream, favorites, history/del, admin, tgadmin…) |
| `functions/tg/webhook.js` | `/tg/webhook` (проверка `X-Telegram-Bot-Api-Secret-Token`), кнопки, pro-логика |
| `functions/lib/db.js` | D1-слой (kv, users, history `delHistoryOne`, covers…) |
| `functions/lib/sc.js` | SoundCloud: fast-path `sc:prog:{id}` → 302 progressive, DRM → честный 404 |
| `functions/config.js` | лимиты, OWNER(env), PRO_PLANS |

Git: история полная (`git log --oneline`), рабочее дерево чистое, последний коммит — v74.
Часть секретов (`.dev.vars`) лежит в рабочем дереве, но исключена из git — в архиве она есть.
