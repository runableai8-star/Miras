const stub = () => ({ on() { return this; }, once() { return this; }, write() { return this; }, end() { return this; }, destroy() {}, connect() {}, setTimeout() { return this; } });
export default { Socket: stub, connect: stub, createConnection: stub };
export const Socket = stub; export const connect = stub; export const createConnection = stub;
