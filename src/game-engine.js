'use strict';

const fs = require('fs');
const path = require('path');
const { shuffle } = require('./party');
const { DEFAULT_WORDS, DIFFICULTY_META } = require('./words-data');

const AVATARS = ['🦊', '🐼', '🦁', '🐸', '🐙', '🦄', '🐝', '🐢', '🦉', '🐯', '🐧', '🦖'];
const PLAYER_COLORS = [
  '#F97316', '#0EA5E9', '#10B981', '#EC4899',
  '#8B5CF6', '#EAB308', '#EF4444', '#14B8A6',
  '#6366F1', '#D946EF', '#84CC16', '#F43F5E',
];

const VALID_DIFFICULTIES = ['facil', 'medio', 'dificil'];
const MAX_TIME_BONUS = 150;
const DRAWER_SHARE = 0.75; // Quem desenhou ganha 75% do total; quem adivinhou ganha 100%

function calculateScore(difficulty, remainingMs, totalDurationMs) {
  const meta = DIFFICULTY_META[difficulty] || DIFFICULTY_META.medio;
  const clampedRemaining = Math.max(0, Math.min(remainingMs, totalDurationMs));
  const ratio = totalDurationMs > 0 ? clampedRemaining / totalDurationMs : 0;
  const timeBonus = Math.round(ratio * MAX_TIME_BONUS);
  const guesserPoints = meta.basePoints + timeBonus;
  const drawerPoints = Math.round(guesserPoints * DRAWER_SHARE);

  return {
    difficulty: meta.id,
    difficultyLabel: meta.label,
    basePoints: meta.basePoints,
    timeBonus,
    remainingSec: Math.ceil(clampedRemaining / 1000),
    guesserPoints,
    drawerPoints,
  };
}

class GameEngine {
  constructor(options = {}) {
    this.customWordsFile = options.customWordsFile || null;
    this.nowFn = options.nowFn || (() => Date.now());
    this.onChange = options.onChange || (() => {});

    this.settings = {
      roundDurationSec: 90,
      roundsPerPlayer: 2, // 0 = modo livre (infinito)
      soundEnabled: true,
    };

    this.players = [
      this._makePlayer('Jogador 1', 0),
      this._makePlayer('Jogador 2', 1),
      this._makePlayer('Jogador 3', 2),
    ];
    this._nextPlayerSeq = 4;
    this.teamMode = 'individual';
    this.teamNames = ['Equipe A', 'Equipe B'];
    this.teamByPlayer = {};

    this.customWords = { facil: [], medio: [], dificil: [] };
    this._loadCustomWords();

    this._resetMatchState();
  }

  _makePlayer(name, index) {
    return {
      id: `p_${index + 1}`,
      name: String(name).trim().slice(0, 22),
      avatar: AVATARS[index % AVATARS.length],
      color: PLAYER_COLORS[index % PLAYER_COLORS.length],
      score: 0,
      guessesCount: 0,
      drawnSuccessCount: 0,
    };
  }

  _resetMatchState() {
    this._clearTimer();
    this.phase = 'lobby'; // lobby | choosing | preview | drawing | picking_guesser | round_result | finished
    this.turnIndex = 0;
    this.currentRoundNumber = 1;
    this.totalTurnsPlayed = 0;
    this.currentDifficulty = null;
    this.currentWord = null;
    this.wordSwapUsed = false;
    this.roundStartedAt = null;
    this.roundEndsAt = null;
    this.pausedRemainingMs = null;
    this.strokes = [];
    this.lastResult = null;
    this.usedWords = { facil: new Set(), medio: new Set(), dificil: new Set() };
    this.history = [];
    for (const p of this.players) {
      p.score = 0;
      p.guessesCount = 0;
      p.drawnSuccessCount = 0;
    }
  }

  _loadCustomWords() {
    if (!this.customWordsFile) return;
    try {
      if (fs.existsSync(this.customWordsFile)) {
        const raw = JSON.parse(fs.readFileSync(this.customWordsFile, 'utf8'));
        for (const diff of VALID_DIFFICULTIES) {
          if (Array.isArray(raw[diff])) {
            this.customWords[diff] = raw[diff]
              .map((w) => String(w).trim())
              .filter(Boolean);
          }
        }
      }
    } catch {
      // Ignora arquivo corrompido mantendo lista vazia
    }
  }

  _saveCustomWords() {
    if (!this.customWordsFile) return;
    try {
      const dir = path.dirname(this.customWordsFile);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.customWordsFile, JSON.stringify(this.customWords, null, 2), 'utf8');
    } catch {
      // Sem falha fatal caso nao consiga gravar
    }
  }

  _clearTimer() {
    if (this._timeoutHandle) {
      clearTimeout(this._timeoutHandle);
      this._timeoutHandle = null;
    }
  }

  _scheduleTimer(ms) {
    this._clearTimer();
    this._timeoutHandle = setTimeout(() => {
      this.handleTimeUp();
    }, Math.max(0, ms));
    if (typeof this._timeoutHandle.unref === 'function') {
      this._timeoutHandle.unref();
    }
  }

  getCurrentDrawer() {
    if (this.players.length === 0) return null;
    return this.players[this.turnIndex % this.players.length];
  }

  getNextDrawer() {
    if (this.players.length === 0) return null;
    if (this.isLastTurnOfMatch()) return null;
    return this.players[(this.turnIndex + 1) % this.players.length];
  }

  getTotalPlannedTurns() {
    if (this.settings.roundsPerPlayer <= 0) return 0; // modo livre
    return this.players.length * this.settings.roundsPerPlayer;
  }

  isLastTurnOfMatch() {
    const total = this.getTotalPlannedTurns();
    if (total === 0) return false;
    return this.totalTurnsPlayed + 1 >= total;
  }

  getRemainingMs() {
    if (this.phase === 'drawing' && this.roundEndsAt) {
      return Math.max(0, this.roundEndsAt - this.nowFn());
    }
    if (this.phase === 'picking_guesser' && this.pausedRemainingMs !== null) {
      return Math.max(0, this.pausedRemainingMs);
    }
    return this.settings.roundDurationSec * 1000;
  }

  // --- Gerenciamento de Jogadores e Configuracoes ---

  addPlayer(name) {
    if (this.phase !== 'lobby') {
      return { ok: false, error: 'Só é possível editar jogadores antes de iniciar.' };
    }
    const trimmed = String(name || '').trim().slice(0, 22);
    if (!trimmed) {
      return { ok: false, error: 'Digite um nome para o jogador.' };
    }
    if (this.players.length >= 12) {
      return { ok: false, error: 'Máximo de 12 jogadores.' };
    }
    const idx = this._nextPlayerSeq - 1;
    const player = {
      id: `p_${this._nextPlayerSeq++}`,
      name: trimmed,
      avatar: AVATARS[idx % AVATARS.length],
      color: PLAYER_COLORS[idx % PLAYER_COLORS.length],
      score: 0,
      guessesCount: 0,
      drawnSuccessCount: 0,
    };
    this.players.push(player);
    this.onChange('state');
    return { ok: true, player };
  }

  renamePlayer(playerId, newName) {
    const player = this.players.find((p) => p.id === playerId);
    if (!player) return { ok: false, error: 'Jogador não encontrado.' };
    const trimmed = String(newName || '').trim().slice(0, 22);
    if (!trimmed) return { ok: false, error: 'Nome inválido.' };
    player.name = trimmed;
    this.onChange('state');
    return { ok: true, player };
  }

  removePlayer(playerId) {
    if (this.phase !== 'lobby') {
      return { ok: false, error: 'Só é possível remover jogadores no lobby.' };
    }
    if (this.players.length <= 2) {
      return { ok: false, error: 'O jogo precisa de pelo menos 2 jogadores.' };
    }
    const idx = this.players.findIndex((p) => p.id === playerId);
    if (idx === -1) return { ok: false, error: 'Jogador não encontrado.' };
    this.players.splice(idx, 1);
    delete this.teamByPlayer[playerId];
    this.onChange('state');
    return { ok: true };
  }

  updateSettings(patch = {}) {
    if (patch.roundDurationSec !== undefined) {
      const sec = Number(patch.roundDurationSec);
      if ([45, 60, 90, 120, 150, 180].includes(sec)) {
        this.settings.roundDurationSec = sec;
      }
    }
    if (patch.roundsPerPlayer !== undefined) {
      const rounds = Number(patch.roundsPerPlayer);
      if ([0, 1, 2, 3, 4, 5].includes(rounds)) {
        this.settings.roundsPerPlayer = rounds;
      }
    }
    if (patch.soundEnabled !== undefined) {
      this.settings.soundEnabled = Boolean(patch.soundEnabled);
    }
    this.onChange('state');
    return { ok: true, settings: this.settings };
  }

  configureTeams(mode, names) {
    if (this.phase !== 'lobby') return { ok: false, error: 'Configure equipes no lobby.' };
    const cleaned = Array.isArray(names) ? names.map((name) => typeof name === 'string' ? name.trim().slice(0, 24) : '') : [];
    if (!['individual', 'manual', 'random'].includes(mode) || cleaned.length < 2 || cleaned.length > 4 ||
        cleaned.some((name) => !name) || new Set(cleaned.map((name) => name.toLowerCase())).size !== cleaned.length) {
      return { ok: false, error: 'Informe de duas a quatro equipes com nomes distintos.' };
    }
    this.teamMode = mode;
    this.teamNames = cleaned;
    this.teamByPlayer = {};
    this.onChange('state');
    return { ok: true };
  }

  chooseTeam(playerId, team) {
    if (this.phase !== 'lobby' || this.teamMode !== 'manual' || !this.players.some((p) => p.id === playerId) ||
        !Number.isInteger(team) || team < -1 || team >= this.teamNames.length) {
      return { ok: false, error: 'Escolha uma equipe válida no lobby.' };
    }
    if (team < 0) delete this.teamByPlayer[playerId];
    else this.teamByPlayer[playerId] = team;
    this.onChange('state');
    return { ok: true };
  }

  getTeams() {
    return this.teamNames.map((name, index) => ({
      name,
      score: this.players.reduce((score, player) => score + (this.teamByPlayer[player.id] === index ? player.score : 0), 0),
    }));
  }

  // --- Palavras Personalizadas ---

  addCustomWord(word, difficulty) {
    const clean = String(word || '').trim().slice(0, 40);
    if (!clean) return { ok: false, error: 'Digite uma palavra.' };
    if (!VALID_DIFFICULTIES.includes(difficulty)) {
      return { ok: false, error: 'Dificuldade inválida.' };
    }
    const lower = clean.toLowerCase();
    const exists = this.customWords[difficulty].some((w) => w.toLowerCase() === lower);
    if (exists) return { ok: false, error: 'Essa palavra já está cadastrada nessa dificuldade.' };

    this.customWords[difficulty].unshift(clean);
    this._saveCustomWords();
    this.onChange('state');
    return { ok: true };
  }

  removeCustomWord(word, difficulty) {
    if (!VALID_DIFFICULTIES.includes(difficulty)) return { ok: false, error: 'Dificuldade inválida.' };
    const idx = this.customWords[difficulty].findIndex((w) => w === word);
    if (idx === -1) return { ok: false, error: 'Palavra não encontrada.' };
    this.customWords[difficulty].splice(idx, 1);
    this._saveCustomWords();
    this.onChange('state');
    return { ok: true };
  }

  _drawRandomWord(difficulty) {
    const pool = [
      ...this.customWords[difficulty],
      ...DEFAULT_WORDS[difficulty],
    ];
    let available = pool.filter((w) => !this.usedWords[difficulty].has(w));
    if (available.length === 0) {
      this.usedWords[difficulty].clear();
      available = pool;
    }
    const chosen = available[Math.floor(Math.random() * available.length)];
    this.usedWords[difficulty].add(chosen);
    return chosen;
  }

  // --- Fluxo da Partida ---

  startPhoneGame({ names, duration, rounds }) {
    if (this.phase !== 'lobby') return { ok: false, error: 'A partida já começou.' };
    if (!Array.isArray(names) || names.length < 2 || names.length > 12 ||
        names.some((name) => typeof name !== 'string' || !name.trim() || name.trim().length > 22)) {
      return { ok: false, error: 'Informe de 2 a 12 nomes, com até 22 caracteres cada.' };
    }
    if (![45, 60, 90, 120, 150, 180].includes(duration) || ![0, 1, 2, 3, 4, 5].includes(rounds)) {
      return { ok: false, error: 'Confira o tempo e o número de rodadas.' };
    }
    this.players = names.map((name, i) => this._makePlayer(name, i));
    this._nextPlayerSeq = names.length + 1;
    this.teamMode = 'individual';
    this.teamByPlayer = {};
    this.settings.roundDurationSec = duration;
    this.settings.roundsPerPlayer = rounds;
    return this.startGame();
  }

  startGame() {
    if (this.players.length < 2) {
      return { ok: false, error: 'Adicione pelo menos 2 jogadores.' };
    }
    if (this.teamMode === 'manual' && (this.players.some((p) => this.teamByPlayer[p.id] === undefined) ||
        this.teamNames.some((_, team) => !this.players.some((p) => this.teamByPlayer[p.id] === team)))) {
      return { ok: false, error: 'Cada jogador deve escolher uma equipe, com pelo menos uma pessoa em cada.' };
    }
    if (this.teamMode === 'random') {
      if (this.players.length < this.teamNames.length) {
        return { ok: false, error: 'Adicione pelo menos um jogador por equipe.' };
      }
      shuffle(this.players).forEach((p, index) => { this.teamByPlayer[p.id] = index % this.teamNames.length; });
    }
    this._resetMatchState();
    this.phase = 'choosing';
    this.onChange('state');
    return { ok: true };
  }

  chooseDifficulty(difficulty) {
    if (this.phase !== 'choosing') {
      return { ok: false, error: 'Não está na etapa de escolher dificuldade.' };
    }
    let chosenDiff = difficulty;
    if (difficulty === 'aleatorio') {
      chosenDiff = VALID_DIFFICULTIES[Math.floor(Math.random() * VALID_DIFFICULTIES.length)];
    }
    if (!VALID_DIFFICULTIES.includes(chosenDiff)) {
      return { ok: false, error: 'Dificuldade inválida.' };
    }

    this.currentDifficulty = chosenDiff;
    this.currentWord = this._drawRandomWord(chosenDiff);
    this.wordSwapUsed = false;
    this.strokes = [];
    this.phase = 'preview';
    this.onChange('state');
    return { ok: true, difficulty: chosenDiff, word: this.currentWord };
  }

  swapWord() {
    if (this.phase !== 'preview') {
      return { ok: false, error: 'Só é possível trocar a palavra antes de começar.' };
    }
    if (this.wordSwapUsed) {
      return { ok: false, error: 'Você já trocou a palavra nesta rodada.' };
    }
    this.wordSwapUsed = true;
    this.currentWord = this._drawRandomWord(this.currentDifficulty);
    this.onChange('state');
    return { ok: true, word: this.currentWord };
  }

  beginDrawing() {
    if (this.phase !== 'preview') {
      return { ok: false, error: 'Escolha a dificuldade antes de começar a desenhar.' };
    }
    const now = this.nowFn();
    const durationMs = this.settings.roundDurationSec * 1000;
    this.roundStartedAt = now;
    this.roundEndsAt = now + durationMs;
    this.pausedRemainingMs = null;
    this.strokes = [];
    this.phase = 'drawing';
    this._scheduleTimer(durationMs);
    this.onChange('state');
    return { ok: true };
  }

  // Pausa o relogio imediatamente quando apertam "Adivinhou!"
  triggerGuessed() {
    if (this.phase !== 'drawing') {
      return { ok: false, error: 'O desenho não está em andamento.' };
    }
    this.pausedRemainingMs = this.getRemainingMs();
    this._clearTimer();
    this.phase = 'picking_guesser';
    this.onChange('state');
    return { ok: true, remainingMs: this.pausedRemainingMs };
  }

  cancelGuessed() {
    if (this.phase !== 'picking_guesser') {
      return { ok: false, error: 'Não há confirmação em aberto.' };
    }
    const remaining = Math.max(1000, this.pausedRemainingMs ?? 1000);
    this.roundEndsAt = this.nowFn() + remaining;
    this.pausedRemainingMs = null;
    this.phase = 'drawing';
    this._scheduleTimer(remaining);
    this.onChange('state');
    return { ok: true };
  }

  confirmGuesser(guesserId) {
    if (this.phase !== 'picking_guesser' && this.phase !== 'drawing') {
      return { ok: false, error: 'Não é possível registrar acerto agora.' };
    }
    const drawer = this.getCurrentDrawer();
    const guesser = this.players.find((p) => p.id === guesserId);
    if (!guesser || guesser.id === drawer.id) {
      return { ok: false, error: 'Selecione um jogador que não seja o desenhista.' };
    }

    const remainingMs = this.phase === 'picking_guesser'
      ? (this.pausedRemainingMs ?? 0)
      : this.getRemainingMs();
    const totalMs = this.settings.roundDurationSec * 1000;
    this._clearTimer();

    const breakdown = calculateScore(this.currentDifficulty, remainingMs, totalMs);
    guesser.score += breakdown.guesserPoints;
    guesser.guessesCount += 1;
    drawer.score += breakdown.drawerPoints;
    drawer.drawnSuccessCount += 1;

    this._finishTurn({
      guessed: true,
      word: this.currentWord,
      drawerId: drawer.id,
      drawerName: drawer.name,
      drawerAvatar: drawer.avatar,
      guesserId: guesser.id,
      guesserName: guesser.name,
      guesserAvatar: guesser.avatar,
      ...breakdown,
    });
    return { ok: true, result: this.lastResult };
  }

  skipTurn() {
    if (!['drawing', 'picking_guesser', 'preview'].includes(this.phase)) {
      return { ok: false, error: 'Nenhuma rodada ativa para pular.' };
    }
    this._clearTimer();
    const drawer = this.getCurrentDrawer();
    const meta = DIFFICULTY_META[this.currentDifficulty] || DIFFICULTY_META.medio;
    this._finishTurn({
      guessed: false,
      reason: 'skipped',
      word: this.currentWord,
      drawerId: drawer.id,
      drawerName: drawer.name,
      drawerAvatar: drawer.avatar,
      guesserId: null,
      guesserName: null,
      guesserAvatar: null,
      difficulty: meta.id,
      difficultyLabel: meta.label,
      basePoints: 0,
      timeBonus: 0,
      remainingSec: 0,
      guesserPoints: 0,
      drawerPoints: 0,
    });
    return { ok: true, result: this.lastResult };
  }

  handleTimeUp() {
    if (this.phase !== 'drawing') return;
    this._clearTimer();
    const drawer = this.getCurrentDrawer();
    const meta = DIFFICULTY_META[this.currentDifficulty] || DIFFICULTY_META.medio;
    this._finishTurn({
      guessed: false,
      reason: 'timeout',
      word: this.currentWord,
      drawerId: drawer.id,
      drawerName: drawer.name,
      drawerAvatar: drawer.avatar,
      guesserId: null,
      guesserName: null,
      guesserAvatar: null,
      difficulty: meta.id,
      difficultyLabel: meta.label,
      basePoints: 0,
      timeBonus: 0,
      remainingSec: 0,
      guesserPoints: 0,
      drawerPoints: 0,
    });
  }

  _finishTurn(result) {
    this.lastResult = result;
    this.history.push(result);
    this.totalTurnsPlayed += 1;

    const totalPlanned = this.getTotalPlannedTurns();
    const matchComplete = totalPlanned > 0 && this.totalTurnsPlayed >= totalPlanned;

    if (matchComplete) {
      this.phase = 'finished';
    } else {
      this.phase = 'round_result';
    }
    this.onChange('state');
  }

  nextTurn() {
    if (this.phase !== 'round_result') {
      return { ok: false, error: 'Aguardando fim da rodada.' };
    }
    this.turnIndex = (this.turnIndex + 1) % this.players.length;
    this.currentRoundNumber = Math.floor(this.totalTurnsPlayed / this.players.length) + 1;
    this.currentDifficulty = null;
    this.currentWord = null;
    this.wordSwapUsed = false;
    this.roundStartedAt = null;
    this.roundEndsAt = null;
    this.pausedRemainingMs = null;
    this.strokes = [];
    this.phase = 'choosing';
    this.onChange('state');
    return { ok: true };
  }

  endMatchNow() {
    this._clearTimer();
    this.phase = 'finished';
    this.onChange('state');
    return { ok: true };
  }

  backToLobby() {
    this._resetMatchState();
    this.onChange('state');
    return { ok: true };
  }

  // --- Tracos de Desenho em Tempo Real ---

  startStroke(stroke) {
    if (this.phase !== 'drawing') return null;
    const clean = {
      id: String(stroke.id || `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
      color: String(stroke.color || '#161B2E').slice(0, 20),
      size: Math.max(1, Math.min(60, Number(stroke.size) || 6)),
      tool: stroke.tool === 'eraser' ? 'eraser' : 'pen',
      points: Array.isArray(stroke.points)
        ? stroke.points.slice(0, 10).map((pt) => [Number(pt[0]) || 0, Number(pt[1]) || 0])
        : [],
    };
    this.strokes.push(clean);
    if (this.strokes.length > 600) {
      this.strokes.shift();
    }
    return clean;
  }

  appendStrokePoints(strokeId, points) {
    if (this.phase !== 'drawing' || !Array.isArray(points) || points.length === 0) return null;
    const stroke = this.strokes.find((s) => s.id === strokeId);
    if (!stroke) return null;
    const sanitized = points
      .slice(0, 64)
      .map((pt) => [Math.round((Number(pt[0]) || 0) * 10) / 10, Math.round((Number(pt[1]) || 0) * 10) / 10]);
    stroke.points.push(...sanitized);
    return { strokeId, points: sanitized };
  }

  undoStroke() {
    if (this.phase !== 'drawing') return false;
    if (this.strokes.length === 0) return false;
    this.strokes.pop();
    return true;
  }

  clearCanvas() {
    if (this.phase !== 'drawing') return false;
    this.strokes = [];
    return true;
  }

  // --- Projecao de Estado Segura por Tipo de Tela ---

  getWordCounts() {
    return {
      facil: DEFAULT_WORDS.facil.length + this.customWords.facil.length,
      medio: DEFAULT_WORDS.medio.length + this.customWords.medio.length,
      dificil: DEFAULT_WORDS.dificil.length + this.customWords.dificil.length,
    };
  }

  getRankedPlayers() {
    return [...this.players].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.guessesCount - a.guessesCount;
    });
  }

  getStateForRole(role, meta = {}) {
    const isDrawer = role === 'drawer';
    const drawer = this.getCurrentDrawer();
    const nextDrawer = this.phase === 'round_result'
      ? this.players[(this.turnIndex + 1) % this.players.length]
      : this.getNextDrawer();

    // IMPORTANTE: a Tela Principal (tv) NUNCA recebe a palavra secreta enquanto a rodada esta ativa!
    const revealWordToThisRole =
      isDrawer || this.phase === 'round_result' || this.phase === 'finished';

    return {
      serverNow: this.nowFn(),
      phase: this.phase,
      settings: { ...this.settings },
      players: this.players.map((p) => ({ ...p })),
      ranking: this.getRankedPlayers().map((p) => ({ ...p })),
      teamMode: this.teamMode,
      teams: this.getTeams(),
      teamByPlayer: { ...this.teamByPlayer },
      currentDrawer: drawer ? { ...drawer } : null,
      nextDrawer: nextDrawer ? { ...nextDrawer } : null,
      currentRoundNumber: this.currentRoundNumber,
      totalTurnsPlayed: this.totalTurnsPlayed,
      totalPlannedTurns: this.getTotalPlannedTurns(),
      currentDifficulty: this.currentDifficulty ? DIFFICULTY_META[this.currentDifficulty] : null,
      secretWord: revealWordToThisRole ? this.currentWord : null,
      wordSwapUsed: isDrawer ? this.wordSwapUsed : false,
      roundEndsAt: this.phase === 'drawing' ? this.roundEndsAt : null,
      remainingMs: this.getRemainingMs(),
      lastResult: this.lastResult,
      difficulties: DIFFICULTY_META,
      wordCounts: this.getWordCounts(),
      customWords: this.customWords,
      connectedDrawers: meta.connectedDrawers ?? 0,
      connectedTVs: meta.connectedTVs ?? 0,
      historyCount: this.history.length,
    };
  }
}

module.exports = {
  GameEngine,
  calculateScore,
  DIFFICULTY_META,
};
