// Game rules for shared rooms. Pure functions: no storage and no HTTP in here.
import { randomInt, randomUUID } from 'node:crypto';

export const MAX_PLAYERS = 15;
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

const isOut = (room, p) => p.ball != null && room.sunk.includes(p.ball);
const playing = room => room.players.filter(p => p.in);
const toTableIfReady = room => {
  const ps = playing(room);
  if (room.phase === 'draw' && ps.length > 1 && ps.every(p => p.ball != null)) room.phase = 'table';
};

export function winnerOf(room) {
  if (room.phase !== 'table') return null;
  const ps = playing(room), alive = ps.filter(p => !isOut(room, p));
  if (alive.length === 1) return alive[0];
  if (alive.length) return null;
  // Every ball is down: the winner is whoever went last.
  return ps.sort((a, b) => room.sunk.indexOf(b.ball) - room.sunk.indexOf(a.ball))[0] ?? null;
}

export function createRoom(code, name, token) {
  const room = { code, v: 0, g: 1, phase: 'lobby', host: null, players: [], sunk: [] };
  return act(room, { type: 'join', name }, token);
}

export const member = (room, token) => room.players.find(p => p.token === token);

// Changes the room in place and returns it. Every action is safe to repeat,
// because a phone on bad Wi-Fi may send the same one twice.
export function act(room, a, token) {
  cleanToken(token);
  const me = member(room, token);

  if (a.type === 'join') {
    if (me) return room;
    const name = cleanName(a.name);
    if (room.players.length >= MAX_PLAYERS) throw new GameError(409, 'This game is full. Kelly pool only has 15 balls.');
    if (room.players.some(p => p.name.toLowerCase() === name.toLowerCase()))
      throw new GameError(409, `Someone in this game is already called ${name}. Add an initial so people can tell you apart.`);
    const p = { id: randomUUID().slice(0, 8), token, name, ball: null, in: room.phase !== 'table' };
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
      if (room.host === id) room.host = room.players[0]?.id ?? null;
      toTableIfReady(room);
      return room;
    }
    case 'start':
    case 'again':
      if (a.type === 'start' && room.phase !== 'lobby') return room;
      if (room.players.length < 2) throw new GameError(409, 'You need at least two players.');
      room.phase = 'draw';
      room.sunk = [];
      room.g++;
      for (const p of room.players) { p.ball = null; p.in = true; }
      return room;
    case 'spin': {
      if (room.phase !== 'draw' || me.ball != null) return room;
      const taken = new Set(room.players.map(p => p.ball));
      const free = Array.from({ length: 15 }, (_, i) => i + 1).filter(n => !taken.has(n));
      me.ball = free[randomInt(free.length)];
      toTableIfReady(room);
      return room;
    }
    case 'sink':
      if (!Number.isInteger(a.ball) || a.ball < 1 || a.ball > 15) throw new GameError(400, 'That is not a ball.');
      if (room.phase === 'table' && !room.sunk.includes(a.ball)) room.sunk.push(a.ball);
      return room;
    case 'undo':
      room.sunk = room.sunk.filter(n => n !== a.ball);
      return room;
    default:
      throw new GameError(400, 'Unknown action.');
  }
}

// What one player is allowed to see. Other people's balls stay out of it until they drop.
export function viewFor(room, token) {
  const me = member(room, token);
  if (!me) throw new GameError(403, 'You are not in this game.');
  const win = winnerOf(room);
  return {
    code: room.code, v: room.v, g: room.g, phase: room.phase, sunk: room.sunk,
    winner: win?.id ?? null,
    you: { id: me.id, ball: me.ball, in: me.in, host: room.host === me.id },
    players: room.players.map(p => ({
      id: p.id, name: p.name, in: p.in, spun: p.ball != null, out: isOut(room, p), host: room.host === p.id,
      ...(isOut(room, p) || p === win ? { ball: p.ball } : {}),
    })),
  };
}
