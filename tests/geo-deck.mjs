import assert from 'node:assert/strict';
import { drawQuestion, QUESTION_COUNT, restoreQuestionId } from '../src/geo-questions.js';
import { GEO_ART } from '../src/geo-art.js';
import { GeoRoom } from '../src/geo-room.js';

assert.equal(QUESTION_COUNT, 300);
const seen = [];
const levels = ['facil', 'medio', 'dificil'];
for (let index = 0; index < QUESTION_COUNT; index++) {
  const level = index < 150 ? 'facil' : levels[index % levels.length];
  const { question, wrapped } = drawQuestion(level, seen, []);
  assert.equal(wrapped, false);
  assert(!seen.includes(question.id), 'Question cannot repeat before deck is exhausted');
  assert(question.choices.includes(question.answer));
  assert.equal(question.choices.length, new Set(question.choices).size);
  assert.equal(question.choices.length, level === 'facil' ? 3 : 4);
  if (question.image) {
    const [kind, code] = question.image.split('/');
    assert(GEO_ART[kind][code].startsWith('<svg'));
  }
  seen.push(question.id);
}
const next = drawQuestion('facil', seen, []);
assert.equal(next.wrapped, true);
assert(seen.includes(next.question.id));
assert.notEqual(next.question.id, seen.at(-1));
assert.equal(restoreQuestionId({ image: 'outline/br' }), 'outline/br');
assert.equal(restoreQuestionId({ prompt: 'Em qual continente fica Portugal?', answer: 'Europa' }), 'continent/pt');

function loadRoom(saved) {
  let ready;
  const storage = {
    get: async () => saved,
    put: async (_, data) => { saved = structuredClone(data); },
    setAlarm: async () => {},
  };
  const room = new GeoRoom({ storage, blockConcurrencyWhile(fn) { ready = fn(); } });
  return ready.then(() => ({ room, saved: () => saved }));
}

const old = await loadRoom({
  phase: 'finished', players: [{ id: 1, token: 'a'.repeat(32), name: 'Dani', score: 100 }, { id: 2, token: 'b'.repeat(32), name: 'Márcia', score: 0 }],
  difficulty: 'facil', index: 0, answers: {}, deadline: null,
  questions: [{ prompt: 'Em qual continente fica Portugal?', answer: 'Europa', choices: ['Europa', 'Ásia'], image: null }],
});
assert.deepEqual(old.room.game.seen, ['continent/pt']);
assert.equal((await old.room.action({ type: 'replay', token: 'b'.repeat(32) })).status, 403);
assert.equal((await old.room.action({ type: 'replay', token: 'a'.repeat(32) })).status, 200);
assert.equal(old.room.game.phase, 'lobby');
assert.equal(old.room.game.players.length, 2);
assert(old.room.game.players.every(player => player.score === 0));
const resumed = await loadRoom(old.saved());
assert.deepEqual(resumed.room.game.seen, ['continent/pt']);
const started = await resumed.room.action({ type: 'start', count: 4, difficulty: 'medio', token: 'a'.repeat(32) });
assert.equal(started.status, 200);
assert.equal(resumed.room.game.seen.length, 2);
assert.equal(resumed.room.game.match, 2);
assert.equal((await resumed.room.action({ type: 'answer', token: 'a'.repeat(32), match: 1, round: 1, choice: 'Europa' })).status, 409);
console.log('OK: 300 perguntas únicas, reinício do baralho, sala antiga, replay e histórico persistente.');
