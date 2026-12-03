(function () {
  'use strict';

  var params = new URLSearchParams(window.location.search);
  var onTV = params.get('tv') === '1';
  var base = window.location.origin;
  if (window.location.protocol === 'file:') base = 'https://tv.jogos.danipaises.com.br';

  var code = (params.get('s') || '').toUpperCase();
  if (!code && onTV && !params.has('nova')) {
    try { code = sessionStorage.getItem('pgt-geo-tv-room') || ''; } catch (error) {}
  }
  if (!/^[A-HJ-NP-Z2-9]{4}$/.test(code)) code = '';
  var state = null;
  var memberId = null;
  var token = null;
  var submitted = null;
  var roundDisplayed = '';
  var renderedPhase = '';
  var pending = false;
  var pollTimer = null;
  var timeOffset = 0;
  var letters = 'ABCD';
  var status = document.getElementById('netStatus');
  function el(id) { return document.getElementById(id); }

  function request(path, data, method) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open(method || (data ? 'POST' : 'GET'), base + path, true);
      xhr.timeout = 8000;
      xhr.onload = function () {
        var body;
        try { body = JSON.parse(xhr.responseText); } catch (err) {}
        if (xhr.status >= 200 && xhr.status < 300 && body && body.ok) resolve(body);
        else {
          var error = new Error(body && body.error || 'Não foi possível conectar ao servidor.');
          error.status = xhr.status;
          reject(error);
        }
      };
      xhr.onerror = xhr.ontimeout = function () { reject(new Error('Conexão indisponível.')); };
      if (data) xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.send(data ? JSON.stringify(data) : null);
    });
  }

  function path(action) { return '/api/geo/' + code + '/' + action; }

  function session() {
    var key = 'geo-player-' + code;
    try {
      var saved = JSON.parse(sessionStorage.getItem(key));
      if (saved && /^[0-9a-f]{32}$/.test(saved.token) && Number.isInteger(saved.id)) {
        memberId = saved.id;
        token = saved.token;
      }
    } catch (err) {}
    if (!token) {
      token = Array.from(crypto.getRandomValues(new Uint8Array(16)), function (n) {
        return ('0' + n.toString(16)).slice(-2);
      }).join('');
    }
  }

  function ranking(id, scores) {
    var list = el(id);
    list.textContent = '';
    var players = state.players.slice();
    if (scores) players.sort(function (a, b) { return b.score - a.score || a.id - b.id; });
    var place = 1;
    players.forEach(function (player, index) {
      if (scores && index > 0 && player.score < players[index - 1].score) place = index + 1;
      var row = document.createElement('li');
      var name = document.createElement('span');
      name.textContent = (scores ? '#' + place + '  ' : '') + player.name;
      if (scores && place === 1) row.className = 'geo-leader';
      row.appendChild(name);
      if (scores) {
        var points = document.createElement('strong');
        points.textContent = player.score + ' pts';
        row.appendChild(points);
      }
      list.appendChild(row);
    });
    return players;
  }

  function render() {
    if (!state) return;
    var registered = state.players.some(function (p) { return p.id === memberId; });
    var ready = onTV || registered;
    var host = registered && state.hostId === memberId;
    var progress = Number.isInteger(state.deckTotal)
      ? state.deckSeen + ' de ' + state.deckTotal + ' perguntas já exibidas nesta sala (ciclo ' + state.cycle + ').' : '';
    el('deckLobby').textContent = progress;
    el('deckFinished').textContent = progress;
    el('joinForm').hidden = ready || state.phase !== 'lobby';
    el('lobby').hidden = state.phase !== 'lobby' || !ready;
    el('geoTvInvite').hidden = !onTV;
    el('question').hidden = !ready || (state.phase !== 'question' && state.phase !== 'result');
    el('finished').hidden = !ready || state.phase !== 'finished';

    if (!ready && state.phase !== 'lobby') {
      status.textContent = 'Essa partida já começou. Peça para abrirem outra sala na TV.';
      return;
    }

    if (state.phase === 'lobby' && ready) {
      ranking('geoPlayers', false);
      el('lobbyTitle').textContent = state.players.length + ' de 12 jogadores';
      el('lobbyDescription').textContent = host ? 'Você é o administrador da sala. Defina as regras quando todos entrarem.' :
        'O primeiro celular configura e inicia a partida.';
      el('startForm').hidden = !host;
      el('geoStart').disabled = state.players.length < 2 || pending;
    }

    if (ready && (state.phase === 'question' || state.phase === 'result')) {
      var questionKey = state.match + ':' + state.round;
      if (roundDisplayed !== questionKey) {
        roundDisplayed = questionKey;
        submitted = null;
        el('geoRound').textContent = 'Pergunta ' + state.round + ' de ' + state.total;
        el('geoQuestionText').textContent = state.question.prompt;
        el('geoClue').hidden = !onTV || !state.question.hasImage;
        if (!el('geoClue').hidden) el('geoClue').src = base + path('clue') + '?round=' + state.round +
          (state.match === undefined ? '' : '&match=' + state.match);
        var options = el('geoOptions');
        options.textContent = '';
        state.question.choices.forEach(function (choice, index) {
          var item = document.createElement(onTV ? 'div' : 'button');
          item.className = 'geo-option';
          item.textContent = letters[index] + '. ' + choice;
          if (!onTV) {
            item.type = 'button';
            item.addEventListener('click', function () {
              submitted = choice;
              act({ type: 'answer', choice: choice, round: state.round }, function () {
                submitted = null;
              });
            });
          }
          options.appendChild(item);
        });
      }

      var result = state.phase === 'result';
      el('question').classList.toggle('is-result', result);
      var answered = state.answered.indexOf(memberId) !== -1;
      Array.prototype.forEach.call(el('geoOptions').children, function (item, index) {
        var choice = state.question.choices[index];
        if (!onTV) item.disabled = answered || result || pending;
        item.classList.toggle('selected', choice === submitted);
        item.classList.toggle('correct', result && choice === state.correct);
      });
      el('geoAnswerStatus').textContent = result ? '' : onTV
        ? state.answered.length + ' de ' + state.players.length + ' responderam'
        : answered ? 'Resposta registrada. Aguarde os outros jogadores.' : 'Escolha sua resposta.';
      el('geoResult').hidden = !result;
      if (result && renderedPhase !== 'result') ranking('roundRank', true);
      el('geoCorrect').textContent = result ? 'Resposta correta: ' + state.correct : '';
      el('geoNext').hidden = !host;
      el('geoNext').disabled = pending;
      if (host && result && renderedPhase !== 'result') el('geoNext').focus();
      el('geoNext').textContent = state.round === state.total ? 'Ver resultado final' : 'Próxima pergunta';
    }

    el('geoReplay').hidden = !host;
    el('geoReplay').disabled = pending;
    el('geoReplayHint').hidden = !onTV;
    if (ready && state.phase === 'finished' && renderedPhase !== 'finished') {
      var ordered = ranking('finalRank', true);
      var winners = ordered.filter(function (p) { return p.score === ordered[0].score; });
      el('geoWinner').textContent = winners.length > 1 ? 'Empate no primeiro lugar com ' + ordered[0].score + ' pontos.' :
        ordered[0].name + ' venceu com ' + ordered[0].score + ' pontos!';
      el('geoPlayAgain').hidden = !onTV;
      if (host) el('geoReplay').focus();
    }
    renderedPhase = state.phase;
    clock();
  }

  function apply(next) {
    if (!state || next.revision >= state.revision) {
      state = next;
      timeOffset = next.serverNow - Date.now();
    }
    render();
  }

  function clock() {
    var seconds = state && state.deadline ? Math.max(0, Math.ceil((state.deadline - Date.now() - timeOffset) / 1000)) : null;
    el('geoClock').textContent = seconds === null ? '' : seconds + ' s';
  }

  function poll() {
    clearTimeout(pollTimer);
    request(path('state')).then(function (data) {
      if (!pending && status.textContent === 'Reconectando à sala…') status.textContent = '';
      apply(data.state);
      pollTimer = setTimeout(poll, data.state.phase === 'question' ? 1100 : 1850);
    }).catch(function (error) {
      if (error.status === 404) {
        status.textContent = error.message;
        el('retry').hidden = !onTV;
        return;
      }
      status.textContent = 'Reconectando à sala…';
      pollTimer = setTimeout(poll, 2500);
    });
  }

  function act(data, onFailure) {
    if (pending) return;
    pending = true;
    status.textContent = '';
    data.token = token;
    if (state && data.type !== 'join') data.match = state.match;
    render();
    request(path('action'), data).then(function (result) {
      pending = false;
      if (result.playerId) {
        memberId = result.playerId;
        try { sessionStorage.setItem('geo-player-' + code, JSON.stringify({ token: token, id: memberId })); } catch (err) {}
      }
      apply(result.state);
    }).catch(function (error) {
      pending = false;
      status.textContent = error.message;
      if (onFailure) onFailure();
      render();
    });
  }

  function showRoom(roomCode, qrUrl) {
    code = roomCode;
    state = null;
    roundDisplayed = '';
    renderedPhase = '';
    el('geoCode').textContent = code;
    var joinUrl = base + '/geo.html?s=' + code;
    window.PaisesInvite.set(el('geoQr'), el('geoJoinHelp'), base + '/geo.html', joinUrl, qrUrl);
    try { sessionStorage.setItem('pgt-geo-tv-room', code); } catch (error) {}
    try { window.history.replaceState(null, '', '?tv=1&s=' + code); } catch (error) {}
    status.textContent = '';
    poll();
  }

  function startTV() {
    if (pending) return;
    pending = true;
    el('retry').hidden = true;
    status.textContent = 'Criando sala…';
    request('/api/geo/room', null, 'POST').then(function (room) {
      pending = false;
      showRoom(room.code, room.qrUrl);
    }).catch(function (error) {
      pending = false;
      status.textContent = error.message;
      el('retry').hidden = false;
    });
  }

  el('roomForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var typed = el('roomInput').value.trim().toUpperCase();
    if (!/^[A-HJ-NP-Z2-9]{4}$/.test(typed)) { status.textContent = 'Confira o código que aparece na TV.'; return; }
    window.location.href = 'geo.html?s=' + typed;
  });
  el('joinForm').addEventListener('submit', function (event) {
    event.preventDefault();
    act({ type: 'join', name: el('playerName').value });
  });
  el('startForm').addEventListener('submit', function (event) {
    event.preventDefault();
    act({ type: 'start', difficulty: el('geoLevel').value, count: Number(el('geoCount').value) });
  });
  el('geoNext').addEventListener('click', function () { act({ type: 'next', round: state.round }); });
  el('geoReplay').addEventListener('click', function () { act({ type: 'replay' }); });
  el('retry').addEventListener('click', startTV);
  setInterval(clock, 250);

  if (onTV) {
    document.body.classList.add('geo-tv');
    el('geoBack').focus();
    document.addEventListener('keydown', function (event) {
      if (event.keyCode === 10009 || event.key === 'Escape') {
        event.preventDefault();
        window.location.replace('index.html');
        return;
      }
      if (event.keyCode === 13 && document.activeElement.tagName === 'A') {
        event.preventDefault();
        document.activeElement.click();
        return;
      }
      var visible = [el('geoBack'), el('retry'), el('geoPlayAgain')].filter(function (item) { return item.offsetWidth > 0; });
      if (event.keyCode >= 37 && event.keyCode <= 40 && visible.length > 1) {
        event.preventDefault();
        var step = event.keyCode <= 38 ? -1 : 1;
        var i = Math.max(0, visible.indexOf(document.activeElement));
        visible[(i + visible.length + step) % visible.length].focus();
      }
    });
    if (code) showRoom(code);
    else startTV();
  } else if (code) {
    session();
    poll();
  } else {
    el('roomForm').hidden = false;
  }
})();
