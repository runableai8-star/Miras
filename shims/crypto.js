const gc = globalThis.crypto;
export const randomBytes = (n) => { const a = new Uint8Array(n); gc.getRandomValues(a); return a; };
export const createHash = () => { let d = []; return { update(x) { d.push(x instanceof Uint8Array ? x : new TextEncoder().encode(String(x))); return this; }, digest() { let n = 0; for (const b of d) n += b.length; const out = new Uint8Array(n); let o = 0; for (const b of d) { out.set(b, o); o += b.length; } return out; } }; };
export const pbkdf2Sync = (p, s, it, len) => new Uint8Array(len);
export const webcrypto = gc;
export default { randomBytes, createHash, pbkdf2Sync, webcrypto, createHmac: createHash };
