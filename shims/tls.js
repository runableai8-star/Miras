const stub = () => ({ on() { return this; }, write() { return this; }, end() { return this; } });
export default { connect: stub }; export const connect = stub;
