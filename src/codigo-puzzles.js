import { shuffle } from './party.js';

export const SYMBOLS = [
  { id: 'star', glyph: '★', name: 'Estrela' },
  { id: 'moon', glyph: '☾', name: 'Lua' },
  { id: 'sun', glyph: '☀', name: 'Sol' },
  { id: 'diamond', glyph: '◆', name: 'Diamante' },
  { id: 'triangle', glyph: '▲', name: 'Triângulo' },
  { id: 'square', glyph: '■', name: 'Quadrado' },
  { id: 'circle', glyph: '●', name: 'Círculo' },
  { id: 'cross', glyph: '✚', name: 'Cruz' },
];

export const LEVELS = {
  facil: { panels: 1, seconds: 115, minSlots: 3 },
  medio: { panels: 2, seconds: 95, minSlots: 4 },
  dificil: { panels: 3, seconds: 80, minSlots: 5 },
};

const position = (symbol, index) => ({
  type: 'position', symbol: symbol.id, index,
  text: `${symbol.name} fica na posição ${index + 1}.`,
});

function relation(first, second, gap) {
  const text = !gap ? `${first.name} vem antes de ${second.name}.`
    : gap === 1 ? `${second.name} vem logo depois de ${first.name}.`
      : `${second.name} fica duas posições depois de ${first.name}.`;
  return { type: 'relation', first: first.id, second: second.id, gap, text };
}

export function makePanel(difficulty, playerIds, previousSolution = []) {
  const n = Math.max(playerIds.length, LEVELS[difficulty].minSlots);
  let ordered = shuffle(SYMBOLS).slice(0, n);
  if (ordered.map(symbol => symbol.id).join() === previousSolution.join()) {
    ordered = [...ordered.slice(1), ordered[0]];
  }
  let clues;
  if (difficulty === 'facil') {
    clues = ordered.map(position);
  } else if (difficulty === 'medio') {
    clues = ordered.slice(0, -1).map((symbol, i) => relation(symbol, ordered[i + 1], 0));
    clues.push(position(ordered[0], 0));
  } else {
    const middle = Math.floor(n / 2);
    clues = ordered.slice(0, -2).map((symbol, i) => relation(symbol, ordered[i + 2], 2));
    clues.push(relation(ordered[0], ordered[1], 1), position(ordered[middle], middle));
  }
  const shuffled = shuffle(clues);
  const assignments = Object.fromEntries(playerIds.map(id => [id, []]));
  shuffled.forEach((clue, i) => assignments[playerIds[i % playerIds.length]].push(clue.text));

  const solution = ordered.map(symbol => symbol.id);
  let symbols = shuffle(ordered);
  if (symbols.map(symbol => symbol.id).join() === solution.join()) symbols = [...symbols.slice(1), symbols[0]];
  return { symbols, solution, assignments, clues };
}
