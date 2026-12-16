class Readable { constructor() { this.readable = true; } pipe() { return this; } on() { return this; } once() { return this; } push() {} read() { return null; } pause() { return this; } resume() { return this; } destroy() {} }
class Writable { on() { return this; } write() { return this; } end() { return this; } once() { return this; } }
class Duplex extends Readable {}
class Transform extends Duplex {}
class PassThrough extends Transform {}
export { Readable, Writable, Duplex, Transform, PassThrough };
export default { Readable, Writable, Duplex, Transform, PassThrough };
