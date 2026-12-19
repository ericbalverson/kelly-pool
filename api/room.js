import { GameError, act, cleanCode, createRoom, newCode, viewFor } from './_game.js';
import { create, read, tooMany, update } from './_store.js';

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const GONE = 'No game with that code. It may have ended, or the code has a typo.';

const guard = fn => async request => {
  try { return json(await fn(request)); }
  catch (e) {
    if (e instanceof GameError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: 'The game server is not answering. Try again in a moment.' }, 503);
  }
};
const tokenOf = request => (request.headers.get('authorization') ?? '').replace(/^Bearer /, '');

// Phones poll this. `v` is the version they already have.
export const GET = guard(async request => {
  const q = new URL(request.url, 'http://localhost').searchParams;
  const raw = await read(cleanCode(q.get('code')));
  if (!raw) throw new GameError(404, GONE);
  const view = viewFor(JSON.parse(raw), tokenOf(request));
  return String(view.v) === q.get('v') ? { same: true } : view;
});

export const POST = guard(async request => {
  const token = tokenOf(request);
  const text = await request.text();
  if (text.length > 2000) throw new GameError(413, 'Too much data.');
  let a;
  try { a = JSON.parse(text); } catch {}
  if (!a || typeof a !== 'object') throw new GameError(400, 'Bad request.');

  if (a.type === 'create') {
    const ip = (request.headers.get('x-forwarded-for') ?? 'local').split(',')[0].trim();
    if (await tooMany('create:' + ip, 30, 600)) throw new GameError(429, 'Too many new games from here. Wait a few minutes.');
    for (let i = 0; i < 5; i++) {
      const room = createRoom(newCode(), a.name, token);
      if (await create(room)) return viewFor(room, token);
    }
    throw new Error('Could not find a free room code');
  }

  const room = await update(cleanCode(a.code), r => act(r, a, token));
  if (!room) throw new GameError(404, GONE);
  // Leaving means there is no view left to send back.
  return a.type === 'leave' ? { left: true } : viewFor(room, token);
});
