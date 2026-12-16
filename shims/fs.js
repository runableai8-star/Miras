// заглушка fs (в browser-сборке gramjs fs не используется)
const noop = () => {};
export default { readFile: noop, readFileSync: '', writeFile: noop, writeFileSync: noop, existsSync: () => false, mkdirSync: noop, createReadStream: noop, createWriteStream: noop, promises: {} };
