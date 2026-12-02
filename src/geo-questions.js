import { shuffle } from './party.js';

// Os três níveis usam conjuntos de países. As capitais seguem os nomes em português.
const COUNTRIES = {
  facil: [
    ['br', 'Brasil', 'Brasília', 'América do Sul'],
    ['ar', 'Argentina', 'Buenos Aires', 'América do Sul'],
    ['us', 'Estados Unidos', 'Washington, D.C.', 'América do Norte'],
    ['ca', 'Canadá', 'Ottawa', 'América do Norte'],
    ['jp', 'Japão', 'Tóquio', 'Ásia'],
    ['it', 'Itália', 'Roma', 'Europa'],
    ['pt', 'Portugal', 'Lisboa', 'Europa'],
    ['au', 'Austrália', 'Camberra', 'Oceania'],
  ],
  medio: [
    ['mx', 'México', 'Cidade do México', 'América do Norte'],
    ['cl', 'Chile', 'Santiago', 'América do Sul'],
    ['pt', 'Portugal', 'Lisboa', 'Europa'],
    ['no', 'Noruega', 'Oslo', 'Europa'],
    ['eg', 'Egito', 'Cairo', 'África'],
    ['in', 'Índia', 'Nova Délhi', 'Ásia'],
    ['kr', 'Coreia do Sul', 'Seul', 'Ásia'],
    ['nz', 'Nova Zelândia', 'Wellington', 'Oceania'],
  ],
  dificil: [
    ['ee', 'Estônia', 'Tallinn', 'Europa'],
    ['si', 'Eslovênia', 'Liubliana', 'Europa'],
    ['sn', 'Senegal', 'Dacar', 'África'],
    ['bw', 'Botsuana', 'Gaborone', 'África'],
    ['mn', 'Mongólia', 'Ulã Bator', 'Ásia'],
    ['kg', 'Quirguistão', 'Bisqueque', 'Ásia'],
    ['sr', 'Suriname', 'Paramaribo', 'América do Sul'],
    ['uy', 'Uruguai', 'Montevidéu', 'América do Sul'],
  ],
};

export const LEVELS = {
  facil: { label: 'Fácil', seconds: 30, choices: 3 },
  medio: { label: 'Médio', seconds: 22, choices: 4 },
  dificil: { label: 'Difícil', seconds: 15, choices: 4 },
};

const TYPES = ['flag', 'outline', 'capital', 'continent'];
const CONTINENTS = ['América do Sul', 'América do Norte', 'Europa', 'África', 'Ásia', 'Oceania'];

export function makeQuestions(difficulty, count) {
  const countries = shuffle(COUNTRIES[difficulty]);
  const level = LEVELS[difficulty];
  const types = shuffle(TYPES);
  return countries.slice(0, count).map(([code, name, capital, continent], index) => {
    const type = types[index % types.length];
    const countryChoices = countries.filter(country => country[0] !== code);
    const otherCountries = shuffle(countryChoices);
    const field = type === 'capital' ? 2 : 1;
    let prompt = 'De qual país é esta bandeira?';
    if (type === 'outline') prompt = 'Qual país tem este contorno?';
    if (type === 'capital') prompt = `Qual é a capital de ${name}?`;
    if (type === 'continent') prompt = `Em qual continente fica ${name}?`;
    const answer = type === 'continent' ? continent : type === 'capital' ? capital : name;
    const alternatives = type === 'continent'
      ? shuffle(CONTINENTS.filter(item => item !== answer))
      : otherCountries.map(country => country[field]);
    const image = type === 'flag' || type === 'outline' ? `${type}/${code}` : null;
    return { prompt, choices: shuffle([answer, ...alternatives.slice(0, level.choices - 1)]), answer, image };
  });
}
