import { createClient } from 'redis';

const TTL = 60 * 60 * 24; // rooms vanish a day after the last change
const PREFIX = `kelly:${process.env.VERCEL_ENV ?? 'local'}:`; // keeps preview games away from live ones
const SWAP = "if redis.call('GET',KEYS[1])==ARGV[1] then redis.call('SET',KEYS[1],ARGV[2],'EX',ARGV[3]) return 1 end return 0";

let client;
async function connect() {
  if (!process.env.REDIS_URL) throw new Error('REDIS_URL is not set');
  if (!client) {
    const c = createClient({ url: process.env.REDIS_URL, socket: { connectTimeout: 4000 } });
    c.on('error', e => console.error('redis', e.message));
    client = c.connect().then(() => c);
    client.catch(() => { client = null; c.destroy?.(); });
  }
  return client;
}

// A paused function can wake up holding a dead socket, so time out and retry once on a new one.
async function run(fn) {
  for (let attempt = 0; ; attempt++) {
    let timer, c;
    try {
      const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('Redis timed out')), 4500); });
      return await Promise.race([connect().then(x => fn(c = x)), late]);
    } catch (e) {
      client = null;
      try { c?.destroy(); } catch {}
      if (attempt) throw e;
    } finally { clearTimeout(timer); }
  }
}

const key = code => PREFIX + 'room:' + code;

export const read = code => run(c => c.get(key(code)));
export const create = async room =>
  (await run(c => c.set(key(room.code), JSON.stringify(room), { NX: true, EX: TTL }))) === 'OK';

// Read, change, write back only if nobody else wrote in between. Returns null if there is no such room.
export async function update(code, change) {
  for (let i = 0; i < 40; i++) {
    const before = await read(code);
    if (!before) return null;
    const room = change(JSON.parse(before));
    if (JSON.stringify(room) === before) return room;
    room.v++;
    if (await run(c => c.eval(SWAP, { keys: [key(code)], arguments: [before, JSON.stringify(room), String(TTL)] }))) return room;
    await new Promise(r => setTimeout(r, Math.random() * 15 * (i + 1)));
  }
  throw new Error('Too much contention on room ' + code);
}

export async function tooMany(name, limit, seconds) {
  const k = PREFIX + 'limit:' + name;
  const n = await run(async c => {
    const [count] = await c.multi().incr(k).expire(k, seconds, 'NX').exec();
    return count;
  });
  return Number(n) > limit;
}
