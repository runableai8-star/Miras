// Search provider bridge for the Telegram bot webhook.
// Delegates to the same federated registry the Mini App uses.
import { searchAll } from './sources.js';
export async function search(env, query, limit = 12) {
  try {
    const items = await searchAll(env, query, { limit, perSource: 10 });
    return items.map(({ streamHint, sid, _src, _w, _score, ...rest }) => rest);
  } catch { return []; }
}
