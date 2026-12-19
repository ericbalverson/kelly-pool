import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VARIANTS, act, createRoom, nobodyWon, viewFor, winnerOf } from '../api/_game.js';

const T = i => 'token-for-player-number-' + i;
const full = (n, variant = 'last') => {
  const r = createRoom('TEST2', 'P0', T(0));
  act(r, { type: 'variant', variant }, T(0));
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

const sink = (r, i, by) => { const ball = r.players[i].ball; act(r, { type: 'sink', ball }, T(0)); act(r, { type: 'answer', ball, by: by === 'other' ? by : r.players[by].id }, T(0)); return ball; };
const scores = r => viewFor(r, T(0)).players.map(p => p.score);

test('the rules text covers exactly the games the server referees', () => {
  const w = {}; new Function('window', readFileSync(new URL('../rules.js', import.meta.url), 'utf8'))(w);
  assert.deepEqual(w.KellyRules.all.map(v => v.id).sort(), Object.keys(VARIANTS).sort());
  for (const v of w.KellyRules.all) assert.equal(v.players, '2 to ' + VARIANTS[v.id].max);
});

test('classic: your own ball wins, someone else sinking it does not', () => {
  const r = full(3, 'classic');
  act(r, { type: 'sink', ball: r.players[0].ball }, T(1));
  assert.equal(winnerOf(r), null);
  assert.deepEqual(viewFor(r, T(2)).ask, [{ ball: r.players[0].ball, owner: r.players[0].id }]);
  act(r, { type: 'answer', ball: r.players[0].ball, by: 'other' }, T(1));
  act(r, { type: 'answer', ball: r.players[0].ball, by: r.players[0].id }, T(2)); // too late
  assert.equal(winnerOf(r), null);
  assert.ok(viewFor(r, T(1)).players[0].out);
  const b = sink(r, 1, 1);
  assert.equal(winnerOf(r).name, 'P1');
  act(r, { type: 'sink', ball: r.players[2].ball }, T(0));
  assert.equal(r.sunk.length, 2, 'the table is closed once somebody has won');
  act(r, { type: 'undo', ball: b }, T(0));
  assert.equal(winnerOf(r), null);
});

test('classic: nobody wins when every ball goes to someone else', () => {
  const r = full(2, 'classic');
  sink(r, 0, 'other'); assert.equal(nobodyWon(r), false);
  sink(r, 1, 'other'); assert.equal(nobodyWon(r), true);
});

test('points: scoring, undo, double rounds and abandoned rounds', () => {
  const r = full(3, 'points');
  const b = sink(r, 0, 1); assert.deepEqual(scores(r), [-1, 1, 0]);
  act(r, { type: 'undo', ball: b }, T(0)); assert.deepEqual(scores(r), [0, 0, 0]);
  sink(r, 0, 1); sink(r, 2, 2); assert.deepEqual(scores(r), [-3, -1, 4]);
  const spinAll = () => { act(r, { type: 'again' }, T(0)); for (const i of [0, 1, 2]) act(r, { type: 'spin' }, T(i)); };
  spinAll(); assert.deepEqual(scores(r), [-3, -1, 4]);
  sink(r, 0, 1); spinAll(); assert.deepEqual(scores(r), [-3, -1, 4]);
  sink(r, 0, 1); sink(r, 1, 2); sink(r, 2, 0); assert.ok(nobodyWon(r));
  spinAll(); assert.equal(r.mult, 2);
  const before = scores(r); sink(r, 0, 0);
  assert.deepEqual(scores(r), [before[0] + 8, before[1] - 4, before[2] - 4]);
  spinAll(); assert.equal(r.mult, 1);
  assert.throws(() => act(r, { type: 'answer', ball: (act(r, { type: 'sink', ball: r.players[0].ball }, T(0)), r.players[0].ball), by: 'other' }, T(0)), /who/);
});

test('redraw: a lost ball is replaced with a spare one, and undo gives it back', () => {
  for (let i = 0; i < 200; i++) {
    const r = full(14, 'redraw');
    const b = sink(r, 0, 'other'), now = r.players[0].ball;
    assert.notEqual(now, b);
    assert.equal(new Set(r.players.map(p => p.ball)).size, 14);
    assert.ok(!viewFor(r, T(1)).players[0].out);
    assert.ok(!JSON.stringify(viewFor(r, T(1)).players).includes('next'));
    sink(r, 1, 'other');
    assert.ok(viewFor(r, T(1)).players[1].out, 'no spare balls left');
    act(r, { type: 'undo', ball: b }, T(0));
    assert.equal(r.players[0].ball, b);
  }
});

test('wild 10: nobody is dealt the 10, and anyone can win on it', () => {
  const r = full(9, 'wild');
  assert.ok(r.players.every(p => p.ball < 10));
  assert.throws(() => act(r, { type: 'sink', ball: 11 }, T(0)), /not a ball/);
  assert.throws(() => act(r, { type: 'join', name: 'X' }, T(50)), /full/);
  sink(r, 3, 'other');
  act(r, { type: 'sink', ball: 10 }, T(0));
  act(r, { type: 'answer', ball: 10, by: r.players[3].id }, T(0));
  assert.equal(winnerOf(r).name, 'P3');
});

test('only the host picks the game, and only between rounds', () => {
  const r = full(3);
  assert.throws(() => act(r, { type: 'setup' }, T(1)), /host/);
  act(r, { type: 'variant', variant: 'wild' }, T(0)); assert.equal(r.variant, 'last');
  act(r, { type: 'setup' }, T(0)); assert.equal(r.phase, 'lobby');
  assert.throws(() => act(r, { type: 'variant', variant: 'wild' }, T(1)), /host/);
  assert.throws(() => act(r, { type: 'variant', variant: 'constructor' }, T(0)), /Unknown/);
  act(r, { type: 'variant', variant: 'wild' }, T(0)); assert.equal(r.variant, 'wild');
});

test('if a player leaves while we are asking about their ball, the question goes away', () => {
  const r = full(3, 'classic');
  act(r, { type: 'sink', ball: r.players[1].ball }, T(0));
  act(r, { type: 'leave' }, T(1));
  assert.equal(viewFor(r, T(0)).ask.length, 0);
});

test('a room made before variants existed still works', () => {
  const r = full(3); delete r.variant; delete r.hits; delete r.mult;
  assert.equal(viewFor(r, T(0)).variant, 'last');
  act(r, { type: 'again' }, T(0)); assert.equal(r.phase, 'draw');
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
