// Одноразовая авторизация сессии MirasBridge (пользовательский аккаунт Telegram).
// Даёт StringSession для env.TG_SESSION. Два режима:
//   node scripts/vsb_session.js <api_id> <api_hash> --qr      → QR-ссылка (сканировать в Telegram: Настройки → Устройства → Привязать устройство)
//   node scripts/vsb_session.js <api_id> <api_hash> --code    → интерактивный ввод кода
import { TelegramClient, Api } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';

const [apiId, apiHash, mode] = process.argv.slice(2);
if (!apiId || !apiHash) {
  console.log('Использование: node scripts/vsb_session.js <api_id> <api_hash> [--qr|--code]');
  process.exit(1);
}
const client = new TelegramClient(new StringSession(''), Number(apiId), apiHash, {
  connectionRetries: 5, useWSS: true, deviceModel: 'MirasBridge',
});
await client.connect();

if (mode === '--qr') {
  let token = await client.invoke(new Api.account.ExportLoginToken({ apiId: Number(apiId), apiHash, exceptIds: [] }));
  const b64 = (t) => Buffer.from(t).toString('base64url');
  console.log('\nQR-ссылка для привязки (Настройки → Устройства → Привязать устройство):');
  console.log('tg://login?token=' + b64(token.token));
  console.log('Ожидаю подтверждение на телефоне...');
  while (true) {
    await new Promise(r => setTimeout(r, 3000));
    token = await client.invoke(new Api.account.ExportLoginToken({ apiId: Number(apiId), apiHash, exceptIds: [] }));
    const cls = token.className;
    if (cls === 'LoginTokenSuccess') { break; }
    if (cls === 'LoginTokenMigrateTo') {
      await client._switchDC(token.dcId);
      await client.invoke(new Api.auth.ImportLoginToken({ token: token.token }));
      break;
    }
    if (cls === 'LoginTokenAlreadyAuthorized') { break; }
  }
  await client.getMe();
  console.log('AUTHORIZED. SESSION STRING ниже — сохранить в секрет TG_SESSION:');
} else {
  await client.start({
    phone: async () => { process.stdout.write('Телефон (в формате +77...): '); return await new Promise(r => process.stdin.once('data', d => r(d.toString().trim()))); },
    code: async () => { process.stdout.write('Код из Telegram: '); return await new Promise(r => process.stdin.once('data', d => r(d.toString().trim()))); },
    password: async () => { process.stdout.write('Пароль 2FA (если есть, иначе Enter): '); return await new Promise(r => process.stdin.once('data', d => r(d.toString().trim()))); },
    onError: (e) => console.error('ERR', e.message),
  });
  console.log('AUTHORIZED. SESSION STRING ниже — сохранить в секрет TG_SESSION:');
}
console.log(client.session.save());
await client.disconnect();
