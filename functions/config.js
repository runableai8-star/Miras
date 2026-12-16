// Miras — single source of truth for constants (server side)
export const APP_NAME = 'Miras';
export const FREE_SEARCH_LIMIT = 15;
export const FREE_OFFLINE_LIMIT = 15;
export const FREE_EFFECTS = ['aurora', 'softglow'];
export const ALL_EFFECTS = [
  'aurora', 'softglow',                                   // FREE
  'pulse', 'mercury', 'ribbons', 'starfield', 'bloom',    // PRO
  'mountains', 'ink', 'fireflies', 'orbit', 'prism',
  'grid', 'silk', 'veins', 'radial', 'ripple'
];
export const PRO_PLANS = {
  month: { label: 'Miras Pro — месяц', price: 250, days: 30, payload: 'pro_month' },
  year:  { label: 'Miras Pro — год',   price: 2000, days: 365, payload: 'pro_year' },
};
export const NICK_RE = /^[a-zA-Z0-9_.]{3,20}$/;
export const TTL = { search: 900, lyrics: 604800, lyricsMiss: 21600, hosts: 3600, trending: 86400 };
export const OWNER = (env) => (env.TELEGRAM_OWNER_ID || '').trim();

// ── runtime limits (one place, generous, no paywall) ──
export const PL_LIMITS = { playlists: 30, tracks: 500 };
export const SENDTRACK_RATE = 40;      // sends per day per user, owner exempt
export const TIMING_TTL_DAYS = 7;
export const COVER_SIZES = [112, 320, 640, 1000];
