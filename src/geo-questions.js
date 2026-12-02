import { shuffle } from './party.js';
import { COUNTRIES } from './geo-countries.js';

export const LEVELS = {
  facil: { label: 'Fácil', seconds: 30, choices: 3 },
  medio: { label: 'Médio', seconds: 22, choices: 4 },
  dificil: { label: 'Difícil', seconds: 15, choices: 4 },
};

const TYPES = ['flag', 'outline', 'capital', 'continent'];
const CONTINENTS = ['América do Sul', 'América do Norte', 'Europa', 'África', 'Ásia', 'Oceania'];
const DIFFICULTIES = Object.keys(LEVELS);
const BANK = DIFFICULTIES.flatMap(difficulty => COUNTRIES[difficulty].flatMap(([code, name, capital, continent]) =>
  TYPES.map(type => ({ id: `${type}/${code}`, type, code, name, capital, continent, difficulty }))
));
const IDS = new Set(BANK.map(question => question.id));
export const QUESTION_COUNT = IDS.size;

function format(entry) {
  switch (entry.type) {
    case 'flag': return { prompt: 'De qual país é esta bandeira?', answer: entry.name, image: entry.id };
    case 'outline': return { prompt: 'Qual país tem este contorno?', answer: entry.name, image: entry.id };
    case 'capital': return { prompt: `Qual é a capital? País: ${entry.name}`, answer: entry.capital, image: null };
    default: return { prompt: `Em qual continente fica a maior parte deste país? ${entry.name}`, answer: entry.continent, image: null };
  }
}

// Salas criadas na versão anterior guardavam o enunciado, a resposta e a arte.
export function restoreQuestionId(question) {
  if (IDS.has(question.id)) return question.id;
  if (IDS.has(question.image)) return question.image;
  return BANK.find(entry => {
    const current = format(entry);
    return current.answer === question.answer && (current.prompt === question.prompt ||
      (entry.type === 'continent' && question.prompt === `Em qual continente fica ${entry.name}?`) ||
      (entry.type === 'capital' && question.prompt === `Qual é a capital de ${entry.name}?`));
  })?.id;
}

export function drawQuestion(difficulty, seen, askedThisMatch) {
  const used = new Set(seen);
  let available = BANK.filter(question => !used.has(question.id));
  const wrapped = available.length === 0;
  if (wrapped) available = BANK.filter(question => question.id !== seen[seen.length - 1]);

  const levels = DIFFICULTIES.slice().sort((a, b) =>
    Math.abs(DIFFICULTIES.indexOf(a) - DIFFICULTIES.indexOf(difficulty)) -
    Math.abs(DIFFICULTIES.indexOf(b) - DIFFICULTIES.indexOf(difficulty))
  );
  const preferred = levels.find(level => available.some(question => question.difficulty === level));
  const candidates = available.filter(question => question.difficulty === preferred);
  const lastType = askedThisMatch[askedThisMatch.length - 1]?.id?.split('/')[0];
  const typeOrder = lastType ? TYPES.indexOf(lastType) + 1 : Math.floor(Math.random() * TYPES.length);
  let entry;
  for (let offset = 0; offset < TYPES.length; offset++) {
    const type = TYPES[(typeOrder + offset) % TYPES.length];
    const matching = candidates.filter(question => question.type === type);
    if (matching.length) {
      entry = shuffle(matching)[0];
      break;
    }
  }

  const question = format(entry);
  const field = entry.type === 'capital' ? 2 : 1;
  const distractors = entry.type === 'continent'
    ? CONTINENTS.filter(continent => continent !== question.answer)
    : COUNTRIES[entry.difficulty].filter(country => country[0] !== entry.code).map(country => country[field]);
  const alternatives = shuffle(distractors).slice(0, LEVELS[difficulty].choices - 1);
  return { wrapped, question: { ...question, id: entry.id, choices: shuffle([question.answer, ...alternatives]) } };
}
