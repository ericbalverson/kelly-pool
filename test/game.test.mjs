import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { act, createRoom, viewFor, winnerOf } from '../api/_game.js';

const T = i => 'token-for-player-number-' + i;
const full = n => {
  const r = createRoom('TEST2', 'P0', T(0));
  for (let i = 1; i < n; i++) act(r, { type: 'join', name: 'P' + i }, T(i));
  act(r, { type: 'start' }, T(0));
  for (let i = 0; i < n; i++) act(r, { type: 'spin' }, T(i));
  return r;
};

test('15 players each get a different ball, and a 16th is refused', () => {
  const r = full(15);
  assert.equal(r.phase, 'table');
  assert.equal(new Set(r.players.map(p => p.ball)).size, 15);
  assert.throws(() => act(r, { type: 'join', name: 'Extra' }, T(99)), /full/);
});

test('nobody is sent another player\'s ball or token', () => {
  const r = full(5);
  const v = viewFor(r, T(0));
  assert.equal(v.you.ball, r.players[0].ball);
  assert.ok(v.players.every(p => !('ball' in p)));
  assert.ok(!JSON.stringify(v).includes('token-for'));
  act(r, { type: 'sink', ball: r.players[3].ball }, T(0));
  assert.deepEqual(viewFor(r, T(0)).players.filter(p => 'ball' in p).map(p => p.name), ['P3']);
});

test('repeated actions do nothing extra', () => {
  const r = full(3), before = r.players.map(p => p.ball);
  act(r, { type: 'spin' }, T(1)); act(r, { type: 'join', name: 'P1' }, T(1));
  act(r, { type: 'sink', ball: 4 }, T(1)); act(r, { type: 'sink', ball: 4 }, T(2));
  assert.deepEqual(r.players.map(p => p.ball), before);
  assert.deepEqual(r.sunk, [4]);
  act(r, { type: 'undo', ball: 4 }, T(1)); act(r, { type: 'undo', ball: 4 }, T(2));
  assert.deepEqual(r.sunk, []);
  const g = r.g;
  act(r, { type: 'again', g }, T(1)); act(r, { type: 'again', g }, T(2));
  assert.equal(r.g, g + 1);
  act(r, { type: 'sink', ball: 4, g }, T(1));
  assert.deepEqual(r.sunk, []);
});

test('last ball standing wins, even after the table is cleared', () => {
  const r = full(3);
  act(r, { type: 'sink', ball: r.players[0].ball }, T(0));
  assert.equal(winnerOf(r), null);
  act(r, { type: 'sink', ball: r.players[2].ball }, T(0));
  assert.equal(winnerOf(r).name, 'P1');
  for (let b = 1; b < 16; b++) act(r, { type: 'sink', ball: b }, T(0));
  assert.equal(winnerOf(r).name, 'P1');
});

test('latecomers wait for the next game; only the host removes people', () => {
  const r = full(3);
  act(r, { type: 'join', name: 'Late' }, T(9));
  assert.equal(viewFor(r, T(9)).you.in, false);
  assert.throws(() => act(r, { type: 'remove', id: r.players[0].id }, T(1)), /host/);
  act(r, { type: 'leave' }, T(0));
  assert.equal(r.host, r.players[0].id);
  act(r, { type: 'again' }, T(9));
  assert.ok(r.players.every(p => p.in && p.ball === null));
});

test('a no-show can be removed so the rest can play', () => {
  const r = createRoom('TEST2', 'A', T(0));
  for (const i of [1, 2]) act(r, { type: 'join', name: 'P' + i }, T(i));
  act(r, { type: 'start' }, T(0)); act(r, { type: 'spin' }, T(0)); act(r, { type: 'spin' }, T(1));
  assert.equal(r.phase, 'draw');
  act(r, { type: 'remove', id: r.players[2].id }, T(0));
  assert.equal(r.phase, 'table');
});

test('15 phones spinning at the same instant', { skip: !process.env.REDIS_URL }, async () => {
  const { GET, POST } = await import('../api/room.js');
  const post = async (i, b) => (await POST(new Request('http://x/api/room', { method: 'POST', headers: { authorization: 'Bearer ' + T(i) }, body: JSON.stringify(b) }))).json();
  const { code } = await post(0, { type: 'create', name: 'P0' });
  await Promise.all(Array.from({ length: 14 }, (_, i) => post(i + 1, { type: 'join', code, name: 'P' + (i + 1) })));
  await post(0, { type: 'start', code });
  const views = await Promise.all(Array.from({ length: 15 }, (_, i) => post(i, { type: 'spin', code })));
  assert.equal(new Set(views.map(v => v.you.ball)).size, 15);
  const r = await GET(new Request(`http://x/api/room?code=${code}`, { headers: { authorization: 'Bearer ' + T(3) } }));
  assert.equal((await r.json()).phase, 'table');
  const missing = await GET(new Request('http://x/api/room?code=ZZZZZ', { headers: { authorization: 'Bearer ' + T(3) } }));
  assert.equal(missing.status, 404);
});
after(() => { if (process.env.REDIS_URL) setTimeout(() => process.exit(), 200); });
