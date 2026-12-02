import { LEVELS, QUESTION_COUNT, drawQuestion, restoreQuestionId } from './geo-questions.js';

const LIFETIME = 45 * 60 * 1000;
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 12;

function reply(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' },
  });
}

const error = (message, status = 400) => reply({ ok: false, error: message }, status);

export class GeoRoom {
  constructor(ctx) {
    this.storage = ctx.storage;
    ctx.blockConcurrencyWhile(async () => {
      this.game = await this.storage.get('game');
      if (this.game && !Array.isArray(this.game.seen)) {
        const game = this.game;
        game.roundCount = game.questions.length;
        game.questions = game.questions.slice(0, game.index + 1);
        game.seen = [...new Set(game.questions.map(restoreQuestionId).filter(Boolean))];
        game.cycle = 1;
        game.match = game.questions.length ? 1 : 0;
      }
    });
  }

  async save() {
    const expiry = Date.now() + LIFETIME;
    this.game.revision = (this.game.revision || 0) + 1;
    await this.storage.put('game', this.game);
    await this.storage.setAlarm(expiry);
  }

  async alarm() {
    this.game = null;
    await this.storage.deleteAll();
  }

  openQuestion() {
    const game = this.game;
    const { wrapped, question } = drawQuestion(game.difficulty, game.seen, game.questions);
    if (wrapped) {
      game.seen = [];
      game.cycle++;
    }
    game.seen.push(question.id);
    game.questions.push(question);
    game.phase = 'question';
    game.answers = {};
    game.deadline = Date.now() + LEVELS[game.difficulty].seconds * 1000;
  }

  reveal() {
    const game = this.game;
    const correct = game.questions[game.index].answer;
    for (const player of game.players) {
      if (game.answers[player.id] === correct) player.score += 100;
    }
    game.phase = 'result';
    game.deadline = null;
  }

  state() {
    const game = this.game;
    const question = game.questions[game.index];
    return {
      phase: game.phase,
      revision: game.revision,
      players: game.players.map(({ id, name, score }) => ({ id, name, score })),
      hostId: game.players[0]?.id ?? null,
      difficulty: game.difficulty,
      round: game.index + 1,
      total: game.roundCount,
      match: game.match,
      deckSeen: game.seen.length,
      deckTotal: QUESTION_COUNT,
      cycle: game.cycle,
      deadline: game.deadline,
      serverNow: Date.now(),
      answered: Object.keys(game.answers).map(Number),
      question: question && { prompt: question.prompt, choices: question.choices, hasImage: Boolean(question.image) },
      correct: game.phase === 'result' ? question.answer : null,
    };
  }

  async action(input) {
    const game = this.game;
    const token = input?.token;
    if (typeof token !== 'string' || !/^[0-9a-f]{32}$/.test(token)) {
      return error('Entre na sala para jogar.', 403);
    }
    let player = game.players.find(person => person.token === token);

    if (input.type === 'join') {
      if (!player) {
        if (game.phase !== 'lobby') return error('A partida já começou.', 409);
        if (game.players.length >= MAX_PLAYERS) return error('A sala está cheia.', 409);
        const name = typeof input.name === 'string' ? input.name.trim().slice(0, 22) : '';
        if (!name) return error('Digite seu nome.');
        player = { id: game.players.length + 1, token, name, score: 0 };
        game.players.push(player);
        await this.save();
      }
      return reply({ ok: true, playerId: player.id, state: this.state() });
    }

    if (!player) return error('Entre na sala para jogar.', 403);

    if (input.match !== undefined && input.match !== game.match) return error('A partida já mudou.', 409);

    if (input.type === 'answer') {
      if (game.phase !== 'question' || input.round !== game.index + 1) return error('Tempo encerrado para esta pergunta.', 409);
      if (Object.hasOwn(game.answers, player.id)) return error('Resposta já registrada.', 409);
      if (!game.questions[game.index].choices.includes(input.choice)) return error('Escolha uma das alternativas.');
      game.answers[player.id] = input.choice;
      if (Object.keys(game.answers).length === game.players.length) this.reveal();
      await this.save();
      return reply({ ok: true, state: this.state() });
    }

    if (player.id !== game.players[0].id) return error('Somente o administrador pode configurar ou avançar.', 403);

    if (input.type === 'start') {
      if (game.phase !== 'lobby') return error('A partida já começou.', 409);
      if (game.players.length < MIN_PLAYERS) return error('Precisamos de pelo menos dois celulares.');
      if (!Object.hasOwn(LEVELS, input.difficulty) || ![4, 6, 8].includes(input.count)) return error('Confira a dificuldade e o número de perguntas.');
      game.difficulty = input.difficulty;
      game.questions = [];
      game.roundCount = input.count;
      game.match++;
      this.openQuestion();
    } else if (input.type === 'next') {
      if (game.phase !== 'result' || input.round !== game.index + 1) return error('Aguarde o resultado da rodada.', 409);
      if (game.index + 1 === game.roundCount) game.phase = 'finished';
      else {
        game.index++;
        this.openQuestion();
      }
    } else if (input.type === 'replay') {
      if (game.phase !== 'finished') return error('A partida ainda está em andamento.', 409);
      game.phase = 'lobby';
      game.index = 0;
      game.questions = [];
      game.roundCount = 0;
      game.answers = {};
      for (const person of game.players) person.score = 0;
    } else {
      return error('Ação desconhecida.');
    }
    await this.save();
    return reply({ ok: true, state: this.state() });
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/init' && request.method === 'POST') {
      if (this.game) return error('Código em uso.', 409);
      this.game = {
        phase: 'lobby', players: [], difficulty: null, questions: [], index: 0,
        roundCount: 0, match: 0, deadline: null, answers: {}, seen: [], cycle: 1,
      };
      await this.save();
      return reply({ ok: true });
    }
    if (!this.game) return error('Sala não encontrada ou encerrada.', 404);

    if (url.pathname.endsWith('/clue') && request.method === 'GET') {
      const game = this.game;
      const round = Number(url.searchParams.get('round'));
      const image = game.questions[game.index]?.image;
      const match = url.searchParams.get('match');
      if (!image || round !== game.index + 1 || (match !== null && Number(match) !== game.match)) return error('Imagem indisponível.', 404);
      return reply({ image });
    }

    if (url.pathname.endsWith('/state') && request.method === 'GET') {
      if (this.game.phase === 'question' && Date.now() >= this.game.deadline) {
        this.reveal();
        await this.save();
      }
      return reply({ ok: true, state: this.state() });
    }

    if (url.pathname.endsWith('/action') && request.method === 'POST') {
      let input;
      try { input = await request.json(); } catch { return error('Ação inválida.'); }
      // Revalida o prazo depois da leitura assíncrona da requisição.
      if (this.game.phase === 'question' && Date.now() >= this.game.deadline) {
        this.reveal();
        await this.save();
      }
      return this.action(input);
    }

    return error('Rota indisponível.', 404);
  }
}
