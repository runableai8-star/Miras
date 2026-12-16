export const inspect = (o) => { try { return JSON.stringify(o); } catch { return String(o); } };
export const deprecate = (f) => f;
export const promisify = (f) => (...a) => new Promise((res, rej) => f(...a, (e, r) => (e ? rej(e) : res(r))));
export const types = { isPromise: (v) => v instanceof Promise };
export const inherits = (a, b) => { Object.setPrototypeOf(a.prototype, b.prototype); };
export const debuglog = () => () => {};
export const format = (f, ...a) => f;
export const TextDecoder = globalThis.TextDecoder; export const TextEncoder = globalThis.TextEncoder;
export default { inspect, deprecate, promisify, types, inherits, debuglog, format, TextDecoder, TextEncoder };
