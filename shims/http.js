const stub = () => ({ on() { return this; }, end() { return this; }, write() { return this; }, setTimeout() {} });
export default { request: stub, get: stub, Agent: class {} };
