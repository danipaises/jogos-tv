(function () {
  'use strict';
  var levels = {
    facil: { label: 'Fácil', start: 3, flash: 850, pause: 300, reverse: false },
    medio: { label: 'Médio', start: 4, flash: 580, pause: 220, reverse: false },
    dificil: { label: 'Difícil', start: 5, flash: 500, pause: 175, reverse: true }
  };
  var maxLength = 30;
  var tiles = Array.prototype.slice.call(document.querySelectorAll('.memory-tile'));
  var modes = Object.keys(levels);
  var modeIndex = 0;
  var playerCount = 1;
  var phase = 'setup';
  var game;
  var timer;
  var pairing;
  var arrows = { Enter: 13, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };
  var phoneButton = document.getElementById('memoryPhone');
  if (window.ArcadeRoomTV) {
    phoneButton.hidden = false;
    phoneButton.addEventListener('click', function () {
      if (pairing) pairing.show();
      else pairing = window.ArcadeRoomTV.open('memoria', {}, { optional: true });
    });
  }
  function el(id) { return document.getElementById(id); }
  function after(delay, callback) {
    clearTimeout(timer);
    timer = setTimeout(callback, delay);
  }
  function show(panel) {
    ['memorySetup', 'memoryPlay', 'memoryResult'].forEach(function (id) { el(id).hidden = id !== panel; });
  }
  function instructions(message) { el('memoryInstruction').textContent = message; }
  function clearTiles() {
    tiles.forEach(function (tile) { tile.classList.remove('flash', 'wrong'); });
  }
  function bestScore(level) {
    try { return Number(localStorage.getItem('pgt-memoria-record-' + level)) || 0; }
    catch (error) { return 0; }
  }
  function recordLabel(level, score) {
    return 'Recorde ' + levels[level].label + ' nesta TV: ' + score + ' símbolos';
  }
  function setRecord() {
    var best = Math.max(bestScore(game.level), Math.max.apply(null, game.scores));
    try { localStorage.setItem('pgt-memoria-record-' + game.level, String(best)); } catch (error) {}
    el('memoryRecord').textContent = recordLabel(game.level, best);
  }
  function progress(position, watching) {
    var meter = el('memoryMeter');
    meter.max = game.sequence.length;
    meter.value = position;
    el('memoryProgress').textContent = (watching ? 'Mostrando ' : 'Acertos: ') + position + ' de ' + game.sequence.length;
  }
  function addSymbol() {
    game.sequence.push(Math.floor(Math.random() * tiles.length));
  }
  function showSequence() {
    phase = 'watch';
    clearTiles();
    tiles.forEach(function (tile) { tile.disabled = true; });
    show('memoryPlay');
    el('memoryBack').focus();
    el('memoryTurn').textContent = 'Jogador ' + (game.player + 1);
    el('memoryLength').textContent = game.sequence.length + ' símbolos';
    progress(0, true);
    instructions('Observe a sequência…');
    var position = 0;
    var level = levels[game.level];
    function flashNext() {
      if (position === game.sequence.length) {
        phase = 'answer';
        game.entered = 0;
        tiles.forEach(function (tile) { tile.disabled = false; });
        instructions(level.reverse ? 'Repita de trás para frente.' : 'Repita na mesma ordem.');
        progress(0, false);
        tiles[0].focus();
        return;
      }
      var tile = tiles[game.sequence[position]];
      tile.classList.add('flash');
      position++;
      progress(position, true);
      after(level.flash, function () {
        tile.classList.remove('flash');
        after(level.pause, flashNext);
      });
    }
    after(650, flashNext);
  }
  function startTurn() {
    game.sequence = [];
    for (var i = 0; i < levels[game.level].start; i++) addSymbol();
    showSequence();
  }
  function showResult() {
    phase = 'result';
    clearTiles();
    show('memoryResult');
    var lastPlayer = game.player + 1 === game.scores.length;
    var currentScore = game.scores[game.player];
    var ranked = game.scores.map(function (score, player) { return { score: score, player: player + 1 }; })
      .slice(0, game.player + 1).sort(function (a, b) { return b.score - a.score; });
    el('memoryResultTitle').textContent = lastPlayer ? 'Resultado final' : 'Fim da vez';
    if (lastPlayer && ranked.length > 1) {
      var leaders = ranked.filter(function (entry) { return entry.score === ranked[0].score; });
      el('memoryResultText').textContent = leaders.length === 1
        ? 'Jogador ' + leaders[0].player + ' venceu com ' + leaders[0].score + ' símbolos.'
        : 'Empate no primeiro lugar com ' + ranked[0].score + ' símbolos.';
    } else {
      el('memoryResultText').textContent = 'Jogador ' + (game.player + 1) + ' completou ' + currentScore + ' símbolos.';
    }
    var ranking = el('memoryRanking');
    ranking.textContent = '';
    ranked.forEach(function (entry) {
      var row = document.createElement('li');
      if (entry.score === ranked[0].score) row.className = 'geo-leader';
      var name = document.createElement('span');
      name.textContent = 'Jogador ' + entry.player;
      var score = document.createElement('strong');
      score.textContent = entry.score + ' símbolos';
      row.appendChild(name);
      row.appendChild(score);
      ranking.appendChild(row);
    });
    setRecord();
    el('memoryContinue').textContent = lastPlayer ? 'Jogar novamente' : 'Passar para o jogador ' + (game.player + 2);
    el('memoryContinue').focus();
  }
  function choose(symbol) {
    if (phase !== 'answer') return;
    var target = levels[game.level].reverse ? game.sequence.length - 1 - game.entered : game.entered;
    clearTiles();
    if (symbol !== game.sequence[target]) {
      phase = 'feedback';
      tiles[symbol].classList.add('wrong');
      instructions('Fim da sequência.');
      after(520, showResult);
      return;
    }
    game.entered++;
    progress(game.entered, false);
    tiles[symbol].classList.add('flash');
    if (game.entered === game.sequence.length) {
      phase = 'feedback';
      game.scores[game.player] = game.sequence.length;
      instructions('Sequência completa!');
      after(600, function () {
        if (game.sequence.length === maxLength) showResult();
        else {
          addSymbol();
          showSequence();
        }
      });
    } else after(150, clearTiles);
  }
  tiles.forEach(function (tile, index) { tile.addEventListener('click', function () { choose(index); }); });
  el('memoryForm').addEventListener('submit', function (event) {
    event.preventDefault();
    game = { level: modes[modeIndex], player: 0, scores: Array(playerCount).fill(0), sequence: [] };
    startTurn();
  });
  el('memoryContinue').addEventListener('click', function () {
    if (game.player + 1 < game.scores.length) {
      game.player++;
      startTurn();
    } else {
      phase = 'setup';
      show('memorySetup');
      showOptions();
      el('memoryLevel').focus();
    }
  });
  document.addEventListener('keydown', function (event) {
    var key = event.keyCode || arrows[event.key];
    var active = document.activeElement;
    if (key === 10009 || key === 27) {
      event.preventDefault();
      window.location.href = 'index.html';
      return;
    }
    if (key === 13 && !event.repeat && (active.tagName === 'A' || active.tagName === 'BUTTON')) {
      event.preventDefault();
      active.click();
      return;
    }
    if (key < 37 || key > 40) return;
    var tileIndex = tiles.indexOf(active);
    if (tileIndex >= 0) {
      event.preventDefault();
      var next = key === 37 || key === 39 ? tileIndex ^ 1 : tileIndex ^ 2;
      tiles[next].focus();
    } else if (phase === 'setup') {
      var controls = [el('memoryBack'), el('memoryLevel'), el('memoryPlayers'), el('memoryForm').querySelector('[type="submit"]'), phoneButton]
        .filter(function (button) { return !button.hidden; });
      var i = controls.indexOf(active);
      if (i >= 0 && (key === 38 || key === 40)) {
        event.preventDefault();
        controls[Math.max(0, Math.min(controls.length - 1, i + (key === 38 ? -1 : 1)))].focus();
      }
    } else if (phase === 'answer' || phase === 'result') {
      event.preventDefault();
      if (active === el('memoryBack')) (phase === 'answer' ? tiles[0] : el('memoryContinue')).focus();
      else el('memoryBack').focus();
    }
  });

  function showOptions() {
    el('memorySetupRecord').textContent = recordLabel(modes[modeIndex], bestScore(modes[modeIndex]));
    el('memoryLevel').textContent = 'Dificuldade · ' + levels[modes[modeIndex]].label;
    el('memoryPlayers').textContent = playerCount === 1 ? 'Jogadores · 1 pessoa' : 'Jogadores · ' + playerCount + ' pessoas';
  }
  el('memoryLevel').addEventListener('click', function () {
    modeIndex = (modeIndex + 1) % modes.length;
    showOptions();
  });
  el('memoryPlayers').addEventListener('click', function () {
    playerCount = playerCount === 6 ? 1 : playerCount + 1;
    showOptions();
  });
  showOptions();
  el('memoryForm').querySelector('[type="submit"]').focus();
})();
