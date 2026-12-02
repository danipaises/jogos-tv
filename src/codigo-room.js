import { LEVELS, makePanel } from './codigo-puzzles.js';

const LIFETIME = 45 * 60 * 1000;
const ATTEMPTS = 3;
const TOKEN = /^[0-9a-f]{32}$/;

function reply(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' },
  });
}
const fail = (error, status = 400) => reply({ ok: false, error }, status);

export class CodigoRoom {
  constructor(ctx) {
    this.storage = ctx.storage;
    ctx.blockConcurrencyWhile(async () => {
      this.game = await this.storage.get('game');
    });
  }

  async save() {
    this.game.revision++;
    await this.storage.put('game', this.game);
    await this.storage.setAlarm(Date.now() + LIFETIME);
  }

  async alarm() {
    this.game = null;
    await this.storage.deleteAll();
  }

  state(player) {
    const game = this.game;
    const answerVisible = game.phase === 'cleared' || game.phase === 'finished';
    const state = {
      revision: game.revision,
      phase: game.phase,
      hostId: game.players[0]?.id ?? null,
      players: game.players.map(({ id, name }) => ({ id, name })),
      match: game.match,
      difficulty: game.difficulty,
      round: game.round,
      total: game.difficulty ? LEVELS[game.difficulty].panels : 0,
      completed: game.completed,
      symbols: game.panel?.symbols ?? [],
      attempts: game.attempts,
      deadline: game.deadline,
      serverNow: Date.now(),
      outcome: game.outcome,
      solution: answerVisible ? game.panel?.solution : null,
    };
    if (player && game.phase === 'playing') state.clues = game.panel.assignments[player.id] ?? [];
    return state;
  }

  openPanel() {
    const game = this.game;
    game.panel = makePanel(game.difficulty, game.players.map(player => player.id), game.panel?.solution);
    game.round++;
    game.phase = 'playing';
    game.attempts = ATTEMPTS;
    game.deadline = Date.now() + LEVELS[game.difficulty].seconds * 1000;
    game.outcome = null;
  }

  finishPanel(outcome) {
    const game = this.game;
    game.outcome = outcome;
    game.deadline = null;
    if (outcome === 'cleared') game.completed++;
    game.phase = outcome === 'cleared' && game.round < LEVELS[game.difficulty].panels ? 'cleared' : 'finished';
  }

  expire() {
    const game = this.game;
    if (game.phase !== 'playing' || Date.now() < game.deadline) return false;
    this.finishPanel('timeout');
    return true;
  }

  async action(input) {
    const game = this.game;
    const token = input?.token;
    if (typeof token !== 'string' || !TOKEN.test(token)) return fail('Entre na sala para jogar.', 403);
    let player = game.players.find(person => person.token === token);
    if (input.type === 'join') {
      if (!player) {
        if (game.phase !== 'lobby') return fail('A missão já começou.', 409);
        if (game.players.length >= 6) return fail('A sala está cheia.', 409);
        const name = typeof input.name === 'string' ? input.name.trim().slice(0, 22) : '';
        if (!name) return fail('Digite seu nome.');
        player = { id: game.players.length + 1, token, name };
        game.players.push(player);
        await this.save();
      }
      return reply({ ok: true, playerId: player.id, state: this.state(player) });
    }

    if (!player) return fail('Entre na sala para jogar.', 403);
    if (input.type === 'sync') return reply({ ok: true, state: this.state(player) });
    if (player.id !== game.players[0].id) return fail('Somente o administrador pode fazer isso.', 403);
    if (input.match !== game.match) return fail('A missão já mudou.', 409);

    if (input.type === 'start') {
      if (game.phase !== 'lobby') return fail('A missão já começou.', 409);
      if (game.players.length < 2) return fail('Precisamos de pelo menos dois celulares.');
      if (!Object.hasOwn(LEVELS, input.difficulty)) return fail('Escolha uma dificuldade.');
      game.match++;
      game.difficulty = input.difficulty;
      this.openPanel();
    } else if (input.type === 'submit') {
      if (game.phase !== 'playing' || input.round !== game.round) return fail('Esse painel já foi encerrado.', 409);
      const code = input.code;
      const symbols = game.panel.symbols.map(symbol => symbol.id);
      if (!Array.isArray(code) || code.length !== symbols.length || new Set(code).size !== symbols.length ||
          !code.every(symbol => symbols.includes(symbol))) return fail('Use cada símbolo uma vez.');
      game.attempts--;
      if (code.every((symbol, i) => symbol === game.panel.solution[i])) this.finishPanel('cleared');
      else if (!game.attempts) this.finishPanel('out_of_attempts');
    } else if (input.type === 'next') {
      if (game.phase !== 'cleared' || input.round !== game.round) return fail('Conclua o painel primeiro.', 409);
      this.openPanel();
    } else if (input.type === 'replay') {
      if (game.phase !== 'finished') return fail('A missão ainda está em andamento.', 409);
      Object.assign(game, { phase: 'lobby', round: 0, completed: 0, panel: null, outcome: null, attempts: 0 });
    } else return fail('Ação desconhecida.');

    await this.save();
    return reply({ ok: true, state: this.state(player) });
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/init' && request.method === 'POST') {
      if (this.game) return fail('Código em uso.', 409);
      this.game = {
        phase: 'lobby', players: [], revision: 0, match: 0, round: 0, difficulty: null,
        completed: 0, panel: null, outcome: null, attempts: 0, deadline: null,
      };
      await this.save();
      return reply({ ok: true });
    }
    if (!this.game) return fail('Sala não encontrada ou encerrada.', 404);

    if (path.endsWith('/state') && request.method === 'GET') {
      if (this.expire()) await this.save();
      return reply({ ok: true, state: this.state() });
    }
    if (path.endsWith('/action') && request.method === 'POST') {
      let input;
      try { input = await request.json(); } catch { return fail('Ação inválida.'); }
      if (!this.game) return fail('Sala não encontrada ou encerrada.', 404);
      if (this.expire()) await this.save();
      return this.action(input);
    }
    return fail('Rota indisponível.', 404);
  }
}
