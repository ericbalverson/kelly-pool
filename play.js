// Everything on screen: the home page, shared games (one phone each) and pass-the-phone.
import { act, createRoom, VARIANTS, viewFor } from './game.js';
import { Rules as R } from './rules.js';

const $ = s => document.querySelector(s);
const app = $('#app'), pop = $('#pop');
const COL = ['#f5bd12', '#1746a8', '#d3222a', '#5b2a86', '#ee6a17', '#0f7a3d', '#7d1a22', '#17171a'];
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const ball = n => `<span class="ball ${n > 8 ? 'st' : ''}" style="--c:${n ? COL[(n - 1) % 8] : '#fffaf0'}">${n ? `<i>${n}</i>` : ''}</span>`;
const on = (id, fn) => { const e = document.getElementById(id); if (e) e.onclick = fn; };
const show = (cls, html) => { pop.className = cls; pop.innerHTML = html; if (!pop.open) pop.showModal(); };
const close = () => { if (pop.open) pop.close(); pop.innerHTML = ''; };
const rules = id => { show('calm rules', R.page(id)); pop.scrollTop = 0; on('back', close); };
const net = $('#net');
const store = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};
const tokenKey = c => 'kelly-room-' + c;
const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), b => b.toString(16).padStart(2, '0')).join('');
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
const link = () => `${location.origin}/?room=${code}`;
const list = names => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1);

let code = '', token = '', view = null;
let pass = null;             // the pass-the-phone game, while that is what we are playing
let timer = 0, polling = false, fails = 0, lastChange = 0;
let held = false;            // a spin or reveal is on screen, so do not redraw under it
let shown = null;            // { g, sunk } as last drawn, to work out what just dropped
let popups = [], popBall = 0;
let popKind = '';            // 'ask5' or 'end' while one of those is on screen

// ---------- talking to the server ----------
async function call(path, opts = {}, useToken = token) {
  let r, data;
  try {
    r = await fetch('/api/room' + path, { ...opts, cache: 'no-store', signal: AbortSignal.timeout(12000),
      headers: { Authorization: 'Bearer ' + useToken, 'Content-Type': 'application/json' } });
    data = await r.json();
  } catch { throw Object.assign(new Error('No connection. Check your signal and try again.'), { status: 0 }); }
  if (!r.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: r.status });
  return data;
}
const post = (body, useToken) => call('', { method: 'POST', body: JSON.stringify(body) }, useToken);

function take(next) {
  if (next.code !== code || (view && next.v < view.v)) return; // a slow reply that is already out of date
  const changed = !view || next.v !== view.v;
  view = next;
  if (changed) { lastChange = Date.now(); if (!held) draw(); }
}
async function send(type, extra = {}) {
  if (pass) return sendPass(type, extra);
  const from = code;
  try { const v = await post({ type, code, g: view.g, ...extra }); if (code === from) { take(v); online(); } return v; }
  catch (e) { if (code === from) trouble(e, true); return null; }
}
function online() { fails = 0; net.hidden = true; }
function trouble(e, loud) {
  if (e.status === 404 || e.status === 403) {
    const c = code; stop(); store.set(tokenKey(c), null);
    if (e.status === 403) return nameScreen(c, 'You are no longer in this game. You can join again.');
    return home(e.message);
  }
  if (++fails > 1 || loud) { net.textContent = e.status ? e.message : 'Connection lost. Trying again.'; net.hidden = false; }
}

function next() {
  clearTimeout(timer);
  if (!code || document.hidden) return;
  const quiet = Date.now() - lastChange;
  timer = setTimeout(poll, fails ? 3000 : quiet < 60e3 ? 1500 : quiet < 600e3 ? 3000 : 8000);
}
async function poll() {
  if (polling || !code) return;
  polling = true;
  const from = code;
  try {
    const r = await call(`?code=${code}&v=${view?.v ?? ''}`);
    if (code === from) { online(); if (!r.same) take(r); }
  } catch (e) { if (code === from) trouble(e); }
  polling = false;
  next();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) clearTimeout(timer); else if (code) poll(); });
addEventListener('online', () => code && poll());
app.addEventListener('pointerdown', () => { if (code && Date.now() - lastChange > 60e3) { lastChange = Date.now() - 30e3; next(); } });

function enter(v, t) {
  code = v.code; token = t; view = null; held = false; shown = null; popups = []; lastChange = Date.now();
  store.set(tokenKey(code), t);
  history.replaceState(null, '', '/?room=' + code);
  take(v); online(); next();
}
function stop() {
  clearTimeout(timer); code = ''; view = null; held = false; popups = []; net.hidden = true; close();
  history.replaceState(null, '', '/');
}

// ---------- before the game ----------
function home(err) {
  pass = null; view = null;
  app.innerHTML = `<h1>Kelly pool</h1><p class="lead">Everyone gets a secret ball. Five ways to play, and your phones keep track.</p>
  ${err ? `<p class="err" role="alert">${esc(err)}</p>` : ''}
  <div class="col"><button class="go" id="host">Host a game</button>
  <p class="lead">Send a link and everyone plays on their own phone.</p></div>
  <form class="join" id="join"><input id="code" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Game code" placeholder="Game code"><button>Join</button></form>
  <button class="link" id="pass">Pass one phone around instead</button>
  ${R.home()}`;
  on('host', () => nameScreen(''));
  on('pass', resumePass);
  $('#join').onsubmit = e => {
    e.preventDefault();
    const c = $('#code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    c ? open(c) : $('#code').focus();
  };
}

function nameScreen(c, msg = '') {
  const t = newToken(); // made once, so tapping twice cannot add you twice
  app.innerHTML = `<h1>${c ? 'Join the game' : 'Host a game'}</h1>${c ? `<p class="lead">Game ${esc(c)}</p>` : ''}
  <form class="col" id="who"><input class="field" id="name" maxlength="18" autocomplete="given-name" aria-label="Your name" placeholder="Your name" value="${esc(store.get('kelly-name') ?? '')}">
  <p class="err" id="err" role="alert" ${msg ? '' : 'hidden'}>${esc(msg)}</p><button class="go" id="ok">${c ? 'Join' : 'Get a link'}</button></form>
  <button class="link" id="back">Back</button>`;
  on('back', () => { history.replaceState(null, '', '/'); home(); });
  $('#who').onsubmit = async e => {
    e.preventDefault();
    const b = $('#ok'), err = $('#err'), name = $('#name').value.trim();
    const fail = m => { err.textContent = m; err.hidden = false; };
    if (!name) { fail('Enter your name first.'); return $('#name').focus(); }
    b.disabled = true; err.hidden = true;
    try {
      const v = await post(c ? { type: 'join', code: c, name } : { type: 'create', name }, t);
      store.set('kelly-name', name);
      if (b.isConnected) enter(v, t);
    } catch (x) { fail(x.message); b.disabled = false; }
  };
}

// A link was opened, or a code typed in. Go straight back in if this phone is already part of it.
async function open(c) {
  const t = store.get(tokenKey(c));
  if (!t) return nameScreen(c);
  app.innerHTML = '<p class="lead" role="status">Getting back to your game</p>';
  try { enter(await call('?code=' + encodeURIComponent(c), {}, t), t); }
  catch (e) {
    if (e.status === 403) return nameScreen(c, 'You are no longer in this game. You can join again.');
    if (e.status === 404) { store.set(tokenKey(c), null); history.replaceState(null, '', '/'); return home(e.message); }
    app.innerHTML = `<p class="err" role="alert">${esc(e.message)}</p><button class="go" id="retry">Try again</button>`;
    on('retry', () => open(c));
  }
}

// ---------- the game ----------
const me = () => view.players.find(p => p.id === view.you.id);
const inGame = () => view.players.filter(p => p.in);

function draw() {
  if (view.phase !== 'table' || (pass && pass.turn < view.players.length)) { shown = null; popups = []; if (pop.open && (popBall || popKind)) shut(); }
  if (pass) return pass.turn < view.players.length ? passSpin() : table();
  ({ lobby, draw: spin, table })[view.phase]();
}

function shut() { popBall = 0; popKind = ''; close(); }
const bar = () => R.bar(view.variant, view.mult > 1 ? `<span>Points x${view.mult}</span>` : '');
const wireRules = () => on('rules', () => rules(view.variant));
const signed = n => (n > 0 ? '+' : n < 0 ? '\u2212' : '') + Math.abs(n);

async function share() {
  const b = $('#share');
  try {
    if (navigator.share) return await navigator.share({ title: 'Kelly pool', text: 'Join my Kelly pool game', url: link() });
    await navigator.clipboard.writeText(link());
    if (b) b.textContent = 'Link copied';
  } catch (e) {
    if (e.name !== 'AbortError') show('calm', `<h2>Send this link</h2><p style="user-select:all;overflow-wrap:anywhere">${esc(link())}</p><button class="go" id="back">Done</button>`), on('back', close);
  }
}
const qr = () => { const q = qrcode(0, 'M'); q.addData(link()); q.make(); return q.createSvgTag({ cellSize: 4, margin: 12, scalable: true }); };

function people(ps, note) {
  return `<ul class="who people" aria-label="Players">${ps.map(p => `<li><b>${esc(p.name)}</b>${p.id === view.you.id ? ' (you)' : ''}${note ? note(p) : ''}${
    view.you.host && p.id !== view.you.id ? `<button data-rm="${p.id}" aria-label="Remove ${esc(p.name)}">×</button>` : ''}</li>`).join('')}</ul>`;
}
function wirePeople() {
  app.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => {
    const p = view.players.find(x => x.id === b.dataset.rm);
    if (!p) return;
    show('calm', `<h2>Remove ${esc(p.name)}?</h2><button class="go" id="yes">Remove</button><button class="link" id="back">Cancel</button>`);
    on('yes', () => { close(); send('remove', { id: p.id }); }); on('back', close);
  });
}

function lobby() {
  const enough = view.players.length > 1;
  app.innerHTML = `<h1 class="code" aria-label="Game code ${view.code.split('').join(' ')}">${view.code}</h1>
  <div class="qr" role="img" aria-label="QR code for the link to this game">${qr()}</div>
  <div class="col"><button class="${enough ? '' : 'go'}" id="share">Send the link</button></div>
  ${people(view.players)}
  <div class="pick"><span>${view.you.host ? 'Playing' : 'The host picked'}</span><b>${R.get(view.variant).name}</b><p>${R.get(view.variant).tag}</p>
  <div class="row">${view.you.host ? '<button id="change">Change</button>' : ''}<button id="rules">Rules</button></div></div>
  <div class="col"><button class="go" id="start" ${enough ? '' : 'disabled'}>${enough ? `Start with ${view.players.length} players` : 'Waiting for players'}</button></div>
  <button class="link" id="leave">Leave</button>`;
  on('share', share); on('start', () => send('start')); on('leave', leave); wirePeople(); wireRules(); on('change', () => choose(view.variant, variant => send('variant', { variant })));
}

function choose(current, done) {
  show('calm rules', `<h2>Pick a game</h2><div class="col">${R.all.map(v => `<button data-v="${v.id}" aria-pressed="${v.id === current}"><b>${v.name}</b><span>${v.tag}</span></button>`).join('')}</div><button class="link" id="back">Cancel</button>`);
  on('back', close);
  pop.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { close(); done(b.dataset.v); });
}

function spin() {
  if (view.you.ball != null) {
    const late = inGame().filter(p => !p.spun).map(p => p.name);
    app.innerHTML = `${bar()}<h1>Waiting</h1><p class="lead" role="status">${late.length ? `${esc(list(late))} still ${late.length > 1 ? 'have' : 'has'} to spin.` : 'Waiting for another player to join.'}</p>
    ${people(inGame(), p => p.spun ? ' is ready' : '')}
    <div class="row"><button id="mine">See my ball</button><button id="share">Send the link</button><button id="leave">Leave</button></div>`;
    on('mine', mine); on('share', share); on('leave', leave); wirePeople(); wireRules();
    return;
  }
  if ($('#spin')) return; // already on screen; other people spinning changes nothing here
  app.innerHTML = `${bar()}<h1>${esc(me().name)}</h1><div id="spot" class="big">${ball(0)}</div>
  <p class="lead" id="msg" role="status">Spin to get your secret ball. Keep your screen to yourself.</p>
  <div class="col"><button class="go" id="spin">Spin</button></div>`;
  wireRules();
  on('spin', async () => {
    held = true;
    const ok = await roll(() => send('spin'));
    if (!$('#spin') || !code) { held = false; return; } // left or removed while spinning
    if (!ok || view.you.ball == null) { held = false; $('#spin').remove(); return draw(); }
    landed(view.you.ball, 'Hide it', () => { held = false; draw(); });
  });
}

// Rolls random balls on screen while `work` runs. They are any of the 15, so it never hints at what is taken.
async function roll(work) {
  const b = $('#spin'), spot = $('#spot'), stopAt = calm() ? 0 : Date.now() + 2400;
  b.disabled = true; b.textContent = 'Spinning'; $('#msg').textContent = 'Round and round';
  const result = work();
  if (stopAt) spot.classList.add('rolling');
  for (let wait = 45, prev = 0, n; Date.now() < stopAt; wait *= 1.1) {
    do n = 1 + Math.floor(Math.random() * 15); while (n === prev);
    spot.innerHTML = ball(prev = n);
    await new Promise(r => setTimeout(r, wait));
  }
  return result;
}
function landed(n, label, next) {
  const b = $('#spin');
  $('#spot').className = 'big'; $('#spot').innerHTML = ball(n);
  $('#msg').textContent = `You are the ${n}. Remember it and keep it quiet.`;
  b.disabled = false; b.textContent = label; b.onclick = next;
}

function table() {
  const first = !shown || shown.g !== view.g;
  const before = first ? view.sunk : shown.sunk;
  const added = view.sunk.filter(n => !before.includes(n));
  const back = before.filter(n => !view.sunk.includes(n));
  const was = first ? null : shown;
  shown = { g: view.g, sunk: view.sunk, mine: view.you.ball, balls: pass?.room.players.map(p => p.ball), over: !!view.winner || view.nobody };
  const simple = view.variant === 'last';

  const ps = inGame(), alive = ps.filter(p => !p.out), last = view.sunk.at(-1);
  const win = view.players.find(p => p.id === view.winner);
  let n = 0;
  const rows = (view.balls === 10 ? [1, 2, 3, 4] : [1, 2, 3, 4, 5]).map(r => `<div>${Array.from({ length: r }, () => {
    n++; const d = view.sunk.includes(n);
    return `<button data-b="${n}" aria-label="Sink ball ${n}" class="${d ? (added.includes(n) ? 'drop' : 'gone') : ''}" ${d ? 'disabled style="opacity:1"' : ''}>${ball(n)}</button>`;
  }).join('')}</div>`).join('');
  app.innerHTML = `${bar()}<h1>${win ? esc(win.name) + ' wins' : view.nobody ? 'Nobody wins' : 'Tap a ball when it drops'}</h1>
  ${view.you.in ? '' : '<p class="lead"><b>This game started without you. You are in the next one.</b></p>'}
  <div class="rack">${rows}</div>
  <p class="lead" role="status">${last ? `Last sunk: the ${last}. ${view.balls - view.sunk.length} on the table.` : `All ${view.balls} on the table.`}</p>
  <ul class="who" aria-label="Players">${ps.map(p => `<li class="${p.out ? 'out' : ''}"><b>${esc(p.name)}</b>${p.score != null ? ` <i>${signed(p.score)}</i>` : ''}${p.lost.length ? ' had the ' + list(p.lost.map(String)) : ''}</li>`).join('')}</ul>
  <div class="row"><button id="undo" ${last ? '' : 'disabled'}>Undo last ball</button>${view.you.ball != null ? '<button id="mine">See my ball</button>' : ''}${pass ? '<button id="peek">Forgot your number?</button>' : ''}<button id="new">New game</button>${pass ? '' : '<button id="share">Send the link</button><button id="leave">Leave</button>'}</div>`;
  app.querySelectorAll('[data-b]').forEach(b => b.onclick = () => { b.disabled = true; b.style.opacity = .5; send('sink', { ball: +b.dataset.b }).then(v => { if (!v && b.isConnected) { b.disabled = false; b.style.opacity = ''; } }); });
  on('undo', () => send('undo', { ball: last }));
  on('mine', mine); on('share', share); on('leave', leave); wireRules();
  on('peek', peek);
  on('new', () => {
    if (pass) show('calm', '<h2>New game?</h2><p>This clears the table.</p><button class="go" id="again">Same players, same game</button><button id="setup">Change the players or the game</button><button class="link" id="back">Cancel</button>');
    else show('calm', `<h2>New game?</h2><p>This clears the table for everyone. Everybody in the room spins again.</p><button class="go" id="again">New game</button>${view.you.host ? '<button id="setup">Change the game type</button>' : ''}<button class="link" id="back">Cancel</button>`);
    on('again', () => { close(); send('again'); }); on('setup', () => { close(); send('setup'); }); on('back', close);
  });
  if (!simple) return moments(was);

  // Full-screen moments, shown on every phone.
  if (back.length) {
    popups = popups.filter(p => p.win ? win : !back.includes(p.ball));
    if (pop.open && (back.includes(popBall) || (popBall === -1 && !win))) nextPopup();
  }
  const fallen = added.map(b => ps.find(p => p.ball === b && p.out)).filter(Boolean);
  if (fallen.length && alive.length) {
    popups.push(...fallen.map(p => ({ ball: p.ball, name: p.name, you: p.id === view.you.id })));
    if (win) popups.push({ win: true });
    if (!pop.open || !popBall) setTimeout(() => { if (popups.length && (!pop.open || !popBall)) nextPopup(); }, 450);
  }
}

// Full-screen moments for every game where it matters who sank the ball.
function moments(was) {
  const a = view.ask[0];
  if (a) { if (!pop.open || popKind !== 'ask' + a.ball) ask(a); return; }
  if (popKind.startsWith('ask')) shut();
  const over = view.winner || view.nobody;
  if (!over && popKind === 'end') shut();
  if (over) { if (was && !was.over) end(); return; }
  if (pass && was) { // redraw: somebody has to be handed the phone to see their new ball
    const p = pass.room.players.find((x, i) => x.ball !== was.balls[i]);
    if (p) {
      show('calm', `<h2>${esc(p.name)}</h2><p>Your ball changed. Take the phone somewhere private to see your new one.</p><button class="go" id="see">Show my ball</button>`);
      on('see', () => reveal(p.ball));
    }
    return;
  }
  if (was?.mine && view.you.ball !== was.mine) {
    show('calm', '<h2>Your ball changed</h2><p>Make sure nobody is looking, then check your new number.</p><button class="go" id="see">Show my ball</button>');
    on('see', () => reveal());
  }
}
function ask(a) {
  const owner = view.players.find(p => p.id === a.owner), who = view.variant === 'points' || !owner;
  const name = owner && esc(owner.name);
  popKind = 'ask' + a.ball;
  show(owner ? '' : 'win', `${ball(a.ball)}<h2>${owner ? name : 'The ' + a.ball}</h2>
  <p>${owner ? `${owner.id === view.you.id ? 'This was your ball' : `The ${a.ball} was ${name}'s ball`}. ` : 'This one wins for anyone. '}Who sank it?</p>
  <div class="col">${who ? inGame().map(p => `<button data-by="${p.id}">${esc(p.name)}</button>`).join('')
    : `<button class="go" data-by="${owner.id}">${name} did, and wins</button><button data-by="other">Someone else</button>`}</div>
  <button id="oops">Wrong ball or a foul, undo</button>`);
  const tap = fn => () => { pop.querySelectorAll('button').forEach(b => b.disabled = true); fn().then(v => { if (!v && view && pop.open) { pop.querySelectorAll('button').forEach(b => b.disabled = false); } }); };
  pop.querySelectorAll('[data-by]').forEach(b => b.onclick = tap(() => send('answer', { ball: a.ball, by: b.dataset.by })));
  on('oops', tap(() => send('undo', { ball: a.ball })));
}
function end() {
  const w = view.players.find(p => p.id === view.winner), last = view.sunk.at(-1);
  popKind = 'end';
  show(w ? 'win' : 'calm', `${w ? ball(last) : ''}<h2>${w ? esc(w.name) + ' wins' : 'Nobody wins'}</h2>
  <p>${w ? `${w.id === view.you.id ? 'You' : esc(w.name)} sank the ${last}.` : `Every secret ball was sunk by somebody else.${view.variant === 'points' ? ' The next round is worth double.' : ''}`}</p>
  ${view.variant === 'points' ? `<ul class="who">${[...inGame()].sort((a, b) => b.score - a.score).map(p => `<li><b>${esc(p.name)}</b> ${signed(p.score)}</li>`).join('')}</ul>` : ''}
  <button class="go" id="again">Play again</button><button id="back">Back to the table</button>`);
  on('again', () => { shut(); send('again'); }); on('back', shut);
}
pop.addEventListener('cancel', e => { if (popKind.startsWith('ask')) e.preventDefault(); });

function nextPopup() {
  const p = popups.shift();
  popBall = 0;
  if (!p || !view) return close();
  const left = inGame().filter(x => !x.out).length;
  if (p.win) {
    const w = view.players.find(x => x.id === view.winner);
    if (!w) return nextPopup();
    popBall = -1;
    show('win', `${ball(w.ball)}<h2>${esc(w.name)} wins</h2><p>Last one standing${view.sunk.includes(w.ball) ? '' : `, with the ${w.ball} still on the table`}.</p>
    <button class="go" id="again">Play again</button><button id="back">Back to the table</button>`);
    on('again', () => { nextPopup(); send('again'); }); on('back', nextPopup);
    return;
  }
  popBall = p.ball;
  show('', `${ball(p.ball)}<h2>${esc(p.name)}</h2><p>${p.you ? `The ${p.ball} was yours. You are out.` : `Had the ${p.ball}, and is out.`} ${left > 1 ? left + ' players left.' : ''}</p>
  <button class="go" id="ok">${left > 1 ? 'Keep playing' : 'See who won'}</button><button id="oops">Wrong ball, undo</button>`);
  on('ok', nextPopup); on('oops', () => { nextPopup(); send('undo', { ball: p.ball }); });
}
pop.addEventListener('close', () => { if (!pop.open) { popBall = 0; popKind = ''; } });

function mine() {
  show('calm', `<h2>Your ball</h2><p>Make sure nobody is looking.</p><button class="go" id="see">Show my ball</button><button class="link" id="back">Cancel</button>`);
  on('back', close);
  on('see', () => reveal());
}
function reveal(n = view.you.ball) {
  show('calm', `${ball(n)}<p>You are the ${n}.</p><button class="go" id="back">Hide it</button>`);
  on('back', close);
}
function leave() {
  show('calm', '<h2>Leave the game?</h2><p>You will lose your ball.</p><button class="go" id="yes">Leave</button><button class="link" id="back">Stay</button>');
  on('back', close);
  on('yes', () => { const c = code, t = token; stop(); store.set(tokenKey(c), null); home(); post({ type: 'leave', code: c }, t).catch(() => {}); });
}

// ---------- passing one phone around ----------
// The same referee as shared games, run here on the phone. Works with no signal once the page is open.
const PASS = 'kelly-pass-1';
const seat = i => 'pass-the-phone-seat-' + i;

function loadPass() {
  try { const p = JSON.parse(store.get(PASS)); if (Array.isArray(p?.names) && VARIANTS[p.variant]) return p; } catch {}
  const p = { names: ['', '', ''], variant: 'last', room: null, turn: 0 };
  try { // a game saved by the first version of this page
    const old = JSON.parse(store.get('cutthroat-v1'));
    if (Array.isArray(old?.names) && old.names.length > 1) {
      p.names = old.names;
      if (old.phase !== 'setup') {
        p.room = deal(p);
        p.room.players.forEach((x, i) => { x.ball = old.nums[i] ?? null; });
        Object.assign(p.room, { phase: old.phase, sunk: old.sunk });
        p.turn = old.phase === 'table' ? p.names.length : old.turn;
      }
    }
  } catch { p.room = null; }
  return p;
}
const inPlay = p => p.room && p.room.phase !== 'lobby';
function resumePass() { pass = loadPass(); inPlay(pass) ? drawPass() : passSetup(); }
const savePass = () => store.set(PASS, JSON.stringify(pass));

function deal({ names, variant }) {
  const room = createRoom('PASS', names[0], seat(0));
  act(room, { type: 'variant', variant }, seat(0));
  names.slice(1).forEach((name, i) => act(room, { type: 'join', name }, seat(i + 1)));
  return act(room, { type: 'start' }, seat(0));
}
function drawPass() {
  savePass();
  // A copy, because the screen compares it with the last one to see what changed.
  // No single player owns this screen, so there is no "you" in the view.
  view = { ...structuredClone(viewFor(pass.room, seat(0))), you: { id: null, ball: null, in: true, host: true } };
  draw();
}
async function sendPass(type, extra) {
  act(pass.room, { type, ...extra }, seat(0));
  if (type === 'again') pass.turn = 0;
  if (type === 'setup') { savePass(); passSetup(); return null; }
  drawPass();
  return view;
}

function passSetup(focus) {
  const names = pass.names, max = VARIANTS[pass.variant].max;
  app.innerHTML = `<h1>Pass the phone</h1><p class="lead">Add everyone playing. You will each spin for a secret ball, then pass the phone.</p>
  <div class="pick"><span>Playing</span><b>${R.get(pass.variant).name}</b><p>${R.get(pass.variant).tag}</p>
  <div class="row"><button id="change">Change</button><button id="rules">Rules</button></div></div>
  <div class="names">${names.map((n, i) => `<div><input id="n${i}" maxlength="18" autocomplete="off" aria-label="Player ${i + 1} name" placeholder="Player ${i + 1}" value="${esc(n)}">${names.length > 2 ? `<button data-x="${i}" aria-label="Remove player ${i + 1}">×</button>` : ''}</div>`).join('')}
  ${names.length < max ? '<button id="add" style="width:100%;font-size:17px">Add a player</button>' : ''}</div>
  <p class="err" id="err" role="alert" hidden></p><div class="col"><button class="go" id="start">Start spinning</button></div><button class="link" id="home">Back</button>`;
  names.forEach((_, i) => {
    const e = $('#n' + i);
    e.oninput = () => { names[i] = e.value; savePass(); };
    e.onkeydown = k => { if (k.key === 'Enter') { const x = $('#n' + (i + 1)); x ? x.focus() : e.blur(); } };
  });
  app.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { names.splice(+b.dataset.x, 1); savePass(); passSetup(); });
  on('add', () => { names.push(''); savePass(); passSetup(names.length - 1); });
  on('change', () => choose(pass.variant, v => { pass.variant = v; savePass(); passSetup(); }));
  on('rules', () => rules(pass.variant));
  on('home', () => home());
  on('start', () => {
    const fail = m => { $('#err').textContent = m; $('#err').hidden = false; };
    const players = names.map((n, i) => n.trim() || 'Player ' + (i + 1));
    if (players.length > max) return fail(`${R.get(pass.variant).name} takes ${max} players at most.`);
    try {
      const old = pass.room;
      // Same people, same game: carry on with the score.
      if (old?.phase === 'lobby' && old.variant === pass.variant && old.players.map(p => p.name).join('\n') === players.join('\n')) act(old, { type: 'start' }, seat(0));
      else pass.room = deal({ names: players, variant: pass.variant });
    } catch (e) { return fail(e.message); }
    pass.names = players; pass.turn = 0;
    drawPass();
  });
  if (focus != null) $('#n' + focus).focus();
}

function passSpin() {
  const ps = pass.room.players, p = ps[pass.turn], last = pass.turn === ps.length - 1, has = p.ball != null;
  app.innerHTML = `${bar()}<p class="lead">Player ${pass.turn + 1} of ${ps.length}. Everyone else, look away.</p><h1>${esc(p.name)}</h1>
  <div id="spot" class="big">${ball(0)}</div><p class="lead" id="msg" role="status">${has ? 'You already have a ball.' : 'Spin to get your secret ball.'}</p>
  <div class="col"><button class="go" id="spin">${has ? 'Show my ball' : 'Spin'}</button></div>`;
  wireRules();
  const done = () => landed(p.ball, last ? 'Hide it and rack them up' : 'Hide it and pass the phone', () => { pass.turn++; drawPass(); });
  on('spin', async () => {
    if (has) return done();
    await roll(async () => { act(pass.room, { type: 'spin' }, seat(pass.turn)); savePass(); });
    done();
  });
}

function peek() {
  const ps = pass.room.players.filter(p => !pass.room.sunk.includes(p.ball));
  show('calm', `<h2>Who forgot?</h2><p>Take the phone somewhere private first.</p><div class="col">${ps.map(p => `<button data-p="${p.id}">${esc(p.name)}</button>`).join('')}</div><button class="link" id="back">Cancel</button>`);
  on('back', close);
  pop.querySelectorAll('[data-p]').forEach(b => b.onclick = () => {
    const p = ps.find(x => x.id === b.dataset.p);
    show('calm', `<h2>${esc(p.name)}</h2><p>Only you should be looking.</p><button class="go" id="see">Show my ball</button><button class="link" id="back">Cancel</button>`);
    on('back', close); on('see', () => reveal(p.ball));
  });
}

// ---------- start ----------
const invited = new URLSearchParams(location.search).get('room')?.toUpperCase().replace(/[^A-Z0-9]/g, '');
if (invited) open(invited);
else if (inPlay(loadPass())) resumePass();
else home();
