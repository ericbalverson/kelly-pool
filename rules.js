// The ways to play: names, rules and player limits shown on the home screen and in games.
// The ids must match VARIANTS in api/_game.js, which does the refereeing.
window.KellyRules = (() => {
  const foul = 'Foul: any ball you sank comes back up on the foot spot, so tap undo. The next player can shoot or make you shoot again.';
  const scratch = 'Scratch: same as a foul, but the cue ball is played from behind the head string.';
  const rack = 'Rack all 15 with the 1 in front, the 2 and 3 in the back corners and the 15 in the middle.';
  const all = [
    { id: 'last', name: 'Last ball standing', players: '2 to 15', tag: 'Keep your ball on the table longer than anyone else.', rules: [
      'Shoot at any ball, in any order.',
      'When your ball drops you are out, no matter who sank it. That includes you.',
      'The last player with a ball on the table wins.',
      'Sunk on a foul or scratch? The ball comes back up, so tap undo.',
    ] },
    { id: 'classic', name: 'Classic Kelly', players: '2 to 15', tag: 'Sink your own secret ball to win.', rules: [
      rack,
      'Every shot has to hit the lowest ball on the table first. Any ball that drops after that counts.',
      'Keep shooting for as long as you sink balls. Playing safe is not allowed.',
      'Sink your own ball and you win on the spot.',
      'If someone else sinks your ball, you cannot win this round.',
      'If nobody sinks their own ball, everyone spins again.',
      foul, scratch,
    ] },
    { id: 'points', name: 'Points Kelly', players: '2 to 15', tag: 'Classic Kelly with a running score.', rules: [
      rack,
      'Every shot has to hit the lowest ball on the table first. Keep shooting for as long as you sink balls.',
      'Sink your own ball: you take 2 points from every other player and the round ends.',
      'Sink someone else\'s ball: you gain 1 point and they lose 1. They keep shooting, but only for points.',
      'If nobody sinks their own ball, the next round is worth double.',
      'A round you abandon early does not count.',
      foul, scratch,
    ] },
    { id: 'redraw', name: 'Redraw', players: '2 to 15', tag: 'Lose your ball and you get a new one.', rules: [
      'Rack all 15. There is no number order: every shot has to hit the ball closest to the cue ball first.',
      'Sink your own ball to win.',
      'If someone else sinks your ball, your phone gives you a new secret ball from the ones left.',
      'If there are no spare balls left to give you, you are out.',
      'Sunk on a foul or scratch? The ball comes back up, so tap undo.',
    ] },
    { id: 'wild', name: 'Wild 10', players: '2 to 9', tag: 'A short rack where the 10 wins for anyone.', rules: [
      'Rack only balls 1 to 10, with the 1 in front, the 2 and 3 in the corners and the 10 in the middle.',
      'Secret balls run from 1 to 9. Nobody gets the 10.',
      'Sink your own ball or the 10 to win.',
      'If someone else sinks your ball, you can still win on the 10.',
      'Agree before you start whether every shot has to hit the lowest ball first.',
      'Sunk on a foul or scratch? The ball comes back up, so tap undo.',
    ] },
  ];
  const get = id => all.find(v => v.id === id) ?? all[0];
  const items = v => `<ul>${v.rules.map(r => `<li>${r}</li>`).join('')}</ul>`;
  return {
    all, get, items,
    bar: (id, extra = '') => `<div class="bar"><b>${get(id).name}</b>${extra}<button id="rules">Rules</button></div>`,
    page: id => `<h2>${get(id).name}</h2><p>${get(id).tag}</p>${items(get(id))}<button class="go" id="back">Got it</button>`,
    home: () => `<section class="ways"><h2>Ways to play</h2>${all.map(v =>
      `<details><summary><b>${v.name}</b><span>${v.tag}</span></summary><p>${v.players} players</p>${items(v)}</details>`).join('')}</section>`,
  };
})();
