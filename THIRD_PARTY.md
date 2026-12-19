# THIRD_PARTY.md — источники музыки, компоненты и лицензии (v82)

## Музыкальные источники (все — официальные публичные API, без DRM-обхода)

| Источник | Что даёт | Доступ | Правовой статус |
|---|---|---|---|
| SoundCloud api-v2 | каталог/поиск; полные треки там, где есть plain-HLS/progressive | публичный client_id (скрапится раз в 24ч + env SOUNDCLOUD_CLIENT_ID) | ToS SoundCloud; зашифрованные потоки (cbc/ctr-HLS) НЕ расшифровываем — только официальные 30с-превью |
| Deezer public API | каталог/поиск + официальное 30с превью (`preview`) | публичный, без ключа | поле preview предназначено для публичного использования |
| iTunes Search API | каталог/поиск + официальное 30с превью (`previewUrl`) | публичный, без ключа | аналогично |
| Audius | каталог + полные стримы discoveryprovider | публичный app_name=mirai | открытый протокол Audius |
| LRCLIB (lrclib.net) | синхронизированные тексты (строки+тайминги) | публичный API | CC; используется через get/search |
| Internet Archive | каталог ia_ | публичный | открытый контент |

**Принцип**: расшифровка DRM/encrypted-HLS не выполняется и не будет; если у трека полный звук закрыт шифрованием — честно отдаём официальное 30-с превью с бейджем в UI.

## Сервис/инфраструктура

| Компонент | Версия | Назначение |
|---|---|---|
| Cloudflare Pages Functions | runtime 2024-12-01 | API `/api/*`, стрим-прокси с Range/206 |
| Cloudflare D1 | — | users/settings/pro/cache/kvstore |
| Wrangler (deploy) | 3.114.17 | CI деплой ветки main |

## Клиентские библиотеки

| Файл | Роль | Лицензия |
|---|---|---|
| собственный код (app.js, styles.css, bar.js, liquid-glass.js, sw.js) | весь UI/стекло/плеер | проект Miras |
| Telegram WebApp SDK (external) | авторизация MiniApp | Telegram ToS |
| Шрифт Onest (self-hosted woff2) | UI-типографика | OFL |

Внешние CDN не используются; все ассеты self-hosted.
