// Мост миграции: тот же обработчик для старого бота (env.OLD_BOT_TOKEN подменяется в webhook.js)
export { onRequest } from './webhook.js';
