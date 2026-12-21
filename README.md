# Miras (Mirai Mini App) — музыкальный бот + Mini App

Полный исходник продакшн-проекта: Telegram-бот @MirassApp_bot + Mini App (Cloudflare Pages) + API + D1.

**Живой прод:** https://mirai-ach.pages.dev · бот: @MirassApp_bot

## Что здесь
```
functions/        — Pages Functions: api/[[route]].js (весь API: search v2, stream, track, lyrics, bot admin),
                    tg/webhook.js (бот: анимация поиска, mp3 в чат, aud:-варианты), lib/ (sources×6, sc.js SoundCloud, vsb MTProto, db D1, auth, audiosend)
public/           — МиниАпп: index.html, app.js (плеер, поиск, лирика, фоны FlutedBG, liquid-glass), styles.css, fluted.js, anim/search.gif
qa/               — Playwright QA-скрипты (регресс, dead-track, fps, звук)
scripts/, shims/, backups/ — сборка, д1-бэкап
SECRETS.enc (AES)       — base64 всех доступов (декодировать: base64 -d SECRETS.enc (AES))
*.md              — BUGS.md (полная история раундов+результатов), RESTORE.md, MIRAI_CODE.md, AUDIT.md и др.
```

## Восстановление и продолжение работы
1. `npm i` (или без — деплою идёт wrangler'ом из devDeps)
2. Деплой: `CLOUDFLARE_API_TOKEN=<из SECRETS.enc (AES)> npx wrangler pages deploy public --project-name mirai --branch main --commit-dirty=true` (account id тоже в SECRETS.enc (AES))
3. Env (Pages → Settings → Variables): BOT_TOKEN, WEBHOOK_SECRET, STREAM_SECRET, TG_SESSION/TG_API_ID (опц.), D1 binding DB → mirai-db. Названия смотреть в `wrangler.toml` и `functions/` (grep `env.`).
4. Webhook: POST `https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://mirai-ach.pages.dev/tg/webhook&secret_token=<WEBHOOK_SECRET>`
5. Локальная проверка API: `npx wrangler pages dev public`
6. QA: `cd qa && node mirai_reg.mjs` (нужен playwright-core + chromium в /opt/playwright, guest-сессия через POST /api/guest-start)

## Ключевые факты (актуальны на 20.12.2026)
- Поиск v2: параллельные 6 источников + MTProto-race; early-exit; кеш ответа (TTL.search); stream-url в ответе для топ-3.
- Стримы: au_→302 CDN, sc_→прогрессивный mp3 через resolve (PROG_MEM дедуп) + edge-кеш первых 256КБ, ov_/ia_ прямые URL.
- Клиент: primePreload (буфер к тапу → звук 56-178мс), wdTick recovery-чейн, живой фон FlutedBG (cycle + 6 сцен), 30fps-кап, liquid-glass только на 6 видимых стёклах.
- Бот: текст→GIF-анимация поиска→топ mp3 в чат→варианты callback `aud:` тоже mp3 в чат.
- Дефолтные обои: fx:cycle; миграция photo→fx выполнена (m_fxMig).
- Полная история/цифры: BUGS.md; состояние на каждый раунд: PROGRESS.md, qa/STATE.md.
