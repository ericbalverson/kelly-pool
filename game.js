// The referee. The server runs this for shared games and the browser runs it for pass-the-phone,
// so there is one set of rules. Pure functions: no storage, no HTTP, nothing Node-only.
const randomInt = n => {
  const a = new Uint32Array(1), limit = 2 ** 32 - 2 ** 32 % n;
  do crypto.getRandomValues(a); while (a[0] >= limit);
  return a[0] % n;
};
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), b => b.toString(16).padStart(2, '0')).join('');

// `ask`: what the phones must ask when a secret ball drops. Nothing for 'last', because it does not matter who sank it.
export const VARIANTS = {
  last: { balls: 15, max: 15 },
  classic: { balls: 15, max: 15, ask: 'self' },
  points: { balls: 15, max: 15, ask: 'who' },
  redraw: { balls: 15, max: 15, ask: 'self' },
  wild: { balls: 10, max: 9, ask: 'self', wild: 10 },
};
const kind = room => VARIANTS[room.variant];
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ23456789'; // no vowels or look-alikes

export class GameError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const newCode = () => Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
export const cleanCode = c => String(c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

const cleanName = n => {
  const name = String(n ?? '').replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 18).trim();
  if (!name) throw new GameError(400, 'Enter your name first.');
  return name;
};
const cleanToken = t => {
  if (typeof t !== 'string' || !/^[\w-]{20,64}$/.test(t)) throw new GameError(400, 'Something went wrong. Reload the page.');
  return t;
};

// Rooms made before variants existed have none of these fields.
const upgrade = room => { room.variant ??= 'last'; room.hits ??= []; room.mult ??= 1; return room; };

// A hit is a sunk ball that means something: { ball, owner, by, next }.
// owner is null for the wild ball. by is null until somebody says who sank it, then a player id or 'other'.
const lost = (room, p) => room.hits.filter(h => h.owner === p.id && h.by && h.by !== p.id);
const isOut = (room, p) => kind(room).ask
  ? lost(room, p).some(h => h.next == null)
  : p.ball != null && room.sunk.includes(p.ball);
const playing = room => room.players.filter(p => p.in);
const toTableIfReady = room => {
  const ps = playing(room);
  if (room.phase === 'draw' && ps.length > 1 && ps.every(p => p.ball != null)) room.phase = 'table';
};

export function winnerOf(room) {
  if (room.phase !== 'table') return null;
  if (kind(room).ask) {
    const h = room.hits.find(h => h.by && (h.owner === null || h.by === h.owner));
    return room.players.find(p => p.id === h?.by) ?? null;
  }
  const ps = playing(room), alive = ps.filter(p => !isOut(room, p));
  if (alive.length === 1) return alive[0];
  if (alive.length) return null;
  // Every ball is down: the winner is whoever went last.
  return ps.sort((a, b) => room.sunk.indexOf(b.ball) - room.sunk.indexOf(a.ball))[0] ?? null;
}

// Every secret ball went down to somebody else. (With a wild ball there is always something left to win on.)
export const nobodyWon = room => room.phase === 'table' && !!kind(room).ask && !kind(room).wild
  && !winnerOf(room) && !room.hits.some(h => !h.by) && playing(room).every(p => isOut(room, p));

// Points from the round on the table, worked out fresh each time so that undo just works.
function roundPoints(room) {
  const pts = Object.fromEntries(room.players.map(p => [p.id, 0]));
  if (room.variant !== 'points') return pts;
  const add = (id, n) => { if (id in pts) pts[id] += n * room.mult; };
  for (const h of room.hits) {
    if (!h.by) continue;
    if (h.by === h.owner) for (const p of playing(room)) { if (p.id !== h.by) { add(p.id, -2); add(h.by, 2); } }
    else { add(h.by, 1); add(h.owner, -1); }
  }
  return pts;
}

// Clears the table, banking the score if the round was played to an end.
function clearTable(room) {
  const nobody = nobodyWon(room);
  if (nobody || winnerOf(room)) {
    const pts = roundPoints(room);
    for (const p of room.players) p.score = (p.score ?? 0) + pts[p.id];
    room.mult = nobody && room.variant === 'points' ? room.mult * 2 : 1;
  }
  room.sunk = []; room.hits = []; room.g++;
  for (const p of room.players) { p.ball = null; p.in = true; }
}

const freeBalls = room => {
  const gone = new Set([...room.sunk, ...room.players.map(p => p.ball), kind(room).wild]);
  return Array.from({ length: kind(room).balls }, (_, i) => i + 1).filter(n => !gone.has(n));
};

export function createRoom(code, name, token) {
  const room = { code, v: 0, g: 1, phase: 'lobby', host: null, players: [], sunk: [], variant: 'last', hits: [], mult: 1 };
  return act(room, { type: 'join', name }, token);
}

export const member = (room, token) => room.players.find(p => p.token === token);

// Changes the room in place and returns it. Every action is safe to repeat,
// because a phone on bad Wi-Fi may send the same one twice.
export function act(room, a, token) {
  cleanToken(token);
  upgrade(room);
  const me = member(room, token);

  if (a.type === 'join') {
    if (me) return room;
    const name = cleanName(a.name);
    if (room.players.length >= kind(room).max) throw new GameError(409, `This game is full. It takes ${kind(room).max} players at most.`);
    if (room.players.some(p => p.name.toLowerCase() === name.toLowerCase()))
      throw new GameError(409, `Someone in this game is already called ${name}. Add an initial so people can tell you apart.`);
    const p = { id: newId(), token, name, ball: null, in: room.phase !== 'table' };
    room.players.push(p);
    room.host ??= p.id;
    return room;
  }

  if (!me) throw new GameError(403, 'You are not in this game.');
  // Ignore taps that belong to a game which has since been restarted.
  if (a.g != null && a.g !== room.g) return room;

  switch (a.type) {
    case 'leave':
    case 'remove': {
      const id = a.type === 'leave' ? me.id : a.id;
      if (id !== me.id && room.host !== me.id) throw new GameError(403, 'Only the host can remove players.');
      room.players = room.players.filter(p => p.id !== id);
      room.hits = room.hits.filter(h => h.owner !== id || h.by); // nobody left to ask about
      if (room.host === id) room.host = room.players[0]?.id ?? null;
      toTableIfReady(room);
      return room;
    }
    case 'start':
    case 'again':
      if (a.type === 'start' && room.phase !== 'lobby') return room;
      if (room.players.length < 2) throw new GameError(409, 'You need at least two players.');
      clearTable(room);
      room.phase = 'draw';
      return room;
    case 'setup': // back to the lobby to pick another way to play
      if (room.host !== me.id) throw new GameError(403, 'Only the host can change the game.');
      if (room.phase === 'lobby') return room;
      clearTable(room);
      room.phase = 'lobby';
      return room;
    case 'variant': {
      if (room.host !== me.id) throw new GameError(403, 'Only the host can change the game.');
      if (!Object.hasOwn(VARIANTS, a.variant)) throw new GameError(400, 'Unknown game.');
      if (room.phase !== 'lobby' || room.variant === a.variant) return room;
      if (room.players.length > VARIANTS[a.variant].max) throw new GameError(409, `That game takes ${VARIANTS[a.variant].max} players at most.`);
      room.variant = a.variant;
      room.mult = 1;
      for (const p of room.players) p.score = 0;
      return room;
    }
    case 'spin': {
      if (room.phase !== 'draw' || me.ball != null) return room;
      const free = freeBalls(room);
      me.ball = free[randomInt(free.length)];
      toTableIfReady(room);
      return room;
    }
    case 'sink': {
      if (!Number.isInteger(a.ball) || a.ball < 1 || a.ball > kind(room).balls) throw new GameError(400, 'That is not a ball.');
      if (room.phase !== 'table' || room.sunk.includes(a.ball)) return room;
      if (kind(room).ask && (winnerOf(room) || nobodyWon(room))) return room;
      room.sunk.push(a.ball);
      const owner = room.players.find(p => p.ball === a.ball);
      if (kind(room).ask && (owner || a.ball === kind(room).wild)) room.hits.push({ ball: a.ball, owner: owner?.id ?? null, by: null });
      return room;
    }
    case 'answer': { // who sank it? The first answer counts; undo fixes a wrong one.
      const h = room.hits.find(h => h.ball === a.ball);
      if (!h || h.by) return room;
      const named = playing(room).some(p => p.id === a.by);
      if (!named && !(a.by === 'other' && h.owner && kind(room).ask === 'self')) throw new GameError(400, 'Pick who sank it.');
      h.by = a.by;
      if (room.variant === 'redraw' && h.by !== h.owner) {
        const free = freeBalls(room), p = room.players.find(p => p.id === h.owner);
        if (free.length) p.ball = h.next = free[randomInt(free.length)];
      }
      return room;
    }
    case 'undo': {
      const h = room.hits.find(h => h.ball === a.ball);
      const p = h?.next && room.players.find(p => p.id === h.owner);
      if (p && p.ball === h.next && !room.sunk.includes(h.next)) p.ball = h.ball; // give the old ball back
      else if (p) return room; // the replacement is already down too: undo that one first
      room.sunk = room.sunk.filter(n => n !== a.ball);
      room.hits = room.hits.filter(x => x !== h);
      return room;
    }
    default:
      throw new GameError(400, 'Unknown action.');
  }
}

// What one player is allowed to see. Other people's balls stay out of it until they drop.
export function viewFor(room, token) {
  upgrade(room);
  const me = member(room, token);
  if (!me) throw new GameError(403, 'You are not in this game.');
  const win = winnerOf(room), pts = roundPoints(room);
  return {
    code: room.code, v: room.v, g: room.g, phase: room.phase, sunk: room.sunk,
    winner: win?.id ?? null, nobody: nobodyWon(room),
    variant: room.variant, balls: kind(room).balls, mult: room.mult,
    // Sunk balls still waiting for somebody to say who sank them.
    ask: room.hits.filter(h => !h.by).map(h => ({ ball: h.ball, owner: h.owner })),
    you: { id: me.id, ball: me.ball, in: me.in, host: room.host === me.id },
    players: room.players.map(p => ({
      id: p.id, name: p.name, in: p.in, spun: p.ball != null, out: isOut(room, p), host: room.host === p.id,
      ...(isOut(room, p) || p === win ? { ball: p.ball } : {}),
      lost: kind(room).ask ? lost(room, p).map(h => h.ball) : isOut(room, p) ? [p.ball] : [],
      ...(room.variant === 'points' ? { score: (p.score ?? 0) + pts[p.id] } : {}),
    })),
  };
}
