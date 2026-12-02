import assert from 'node:assert/strict';
import { LEVELS, makePanel } from '../src/codigo-puzzles.js';
import { CodigoRoom } from '../src/codigo-room.js';

function* orders(values) {
  if (!values.length) return yield [];
  for (const item of values) {
    for (const rest of orders(values.filter(value => value !== item))) yield [item, ...rest];
  }
}
function satisfied(order, clues) {
  return clues.every(clue => clue.type === 'position'
    ? order[clue.index] === clue.symbol
    : clue.gap ? order.indexOf(clue.second) - order.indexOf(clue.first) === clue.gap
      : order.indexOf(clue.first) < order.indexOf(clue.second));
}

for (const difficulty of Object.keys(LEVELS)) {
  for (let count = 2; count <= 6; count++) {
    const ids = Array.from({ length: count }, (_, i) => i + 1);
    const panel = makePanel(difficulty, ids);
    assert.deepEqual([...orders(panel.solution)].filter(order => satisfied(order, panel.clues)), [panel.solution]);
    assert(ids.every(id => panel.assignments[id].length > 0));
    assert.notDeepEqual(panel.symbols.map(s => s.id), panel.solution);
  }
}

let ready;
const storage = { get: async () => null, put: async () => {}, setAlarm: async () => {} };
const game = new CodigoRoom({ storage, blockConcurrencyWhile(fn) { ready = fn(); } });
await ready;
const url = path => 'https://example.test' + path;
assert.equal((await game.fetch(new Request(url('/init'), { method: 'POST' }))).status, 200);
const host = 'a'.repeat(32);
const guest = 'b'.repeat(32);
async function action(type, token, data = {}, status = 200) {
  const response = await game.fetch(new Request(url('/action'), {
    method: 'POST',
    body: JSON.stringify({ type, token, ...data }),
  }));
  assert.equal(response.status, status);
  return response.json();
}

assert.equal((await action('join', host, { name: 'Terra' })).playerId, 1);
await action('start', host, { difficulty: 'dificil', match: 0 }, 400);
assert.equal((await action('join', guest, { name: 'Marte' })).playerId, 2);
await action('start', guest, { difficulty: 'dificil', match: 0 }, 403);
const start = await action('start', host, { difficulty: 'dificil', match: 0 });
assert.equal(start.state.total, 3);
for (let i = 1; i <= 3; i++) {
  const mine = (await action('sync', host)).state;
  const theirs = (await action('sync', guest)).state;
  const tv = (await (await game.fetch(new Request(url('/state')))).json()).state;
  assert(mine.clues.length && theirs.clues.length);
  assert(mine.clues.every(clue => !theirs.clues.includes(clue)));
  assert(!Object.hasOwn(tv, 'clues'));
  assert.equal(tv.solution, null);
  const code = game.game.panel.solution;
  if (i === 1) {
    const wrong = [...code.slice(1), code[0]];
    const updated = await action('submit', host, { match: 1, round: i, code: wrong });
    assert.equal(updated.state.attempts, 2);
    assert.equal(updated.state.phase, 'playing');
    await action('submit', host, { match: 1, round: i, code: [code[0], code[0]] }, 400);
    await action('submit', guest, { match: 1, round: i, code }, 403);
  }
  const updated = await action('submit', host, { match: 1, round: i, code });
  assert.equal(updated.state.phase, i < 3 ? 'cleared' : 'finished');
  assert.equal(updated.state.completed, i);
  if (i < 3) await action('next', host, { match: 1, round: i });
}
const replay = await action('replay', host, { match: 1 });
assert.equal(replay.state.players.length, 2);
assert.equal(replay.state.phase, 'lobby');
await action('start', host, { difficulty: 'medio', match: 1 });
game.game.deadline = Date.now() - 1;
const timed = (await (await game.fetch(new Request(url('/state')))).json()).state;
assert.equal(timed.outcome, 'timeout');
assert.equal(timed.phase, 'finished');
console.log('OK: solução única, pistas privadas, 2 a 6 jogadores, três dificuldades, tentativas, painéis e prazo.');
