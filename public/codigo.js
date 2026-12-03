(function () {
  'use strict';

  function el(id) { return document.getElementById(id); }
  var params = new URLSearchParams(location.search);
  var tv = params.get('tv') === '1';
  var base = location.protocol === 'file:' ? 'https://tv.jogos.danipaises.com.br' : location.origin;
  var room = (params.get('s') || '').toUpperCase();
  var codePattern = /^[A-HJ-NP-Z2-9]{4}$/;
  if (tv && !room && !params.has('nova')) {
    try { room = sessionStorage.getItem('pgt-codigo-tv') || ''; } catch (error) {}
  }
  if (!codePattern.test(room)) room = '';

  var state = null;
  var player = null;
  var token = null;
  var busy = false;
  var pollTimer;
  var clockOffset = 0;
  var draft = [];
  var bankKey = '';
  var status = el('codigoStatus');

  function api(suffix) { return '/api/codigo/' + room + '/' + suffix; }

  function request(path, method, body) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open(method, base + path, true);
      xhr.timeout = 8000;
      if (body) xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.onload = function () {
        var result;
        try { result = JSON.parse(xhr.responseText); } catch (error) {}
        if (xhr.status >= 200 && xhr.status < 300 && result && result.ok) resolve(result);
        else {
          var error = new Error(result && result.error || 'Não foi possível conectar à sala.');
          error.status = xhr.status;
          reject(error);
        }
      };
      xhr.onerror = xhr.ontimeout = function () { reject(new Error('Conexão indisponível.')); };
      xhr.send(body ? JSON.stringify(body) : null);
    });
  }

  function loadPlayer() {
    try {
      var saved = JSON.parse(sessionStorage.getItem('pgt-codigo-' + room));
      if (saved && /^[0-9a-f]{32}$/.test(saved.token) && Number.isInteger(saved.id)) {
        player = saved.id;
        token = saved.token;
      }
    } catch (error) {}
    if (!token) {
      token = Array.from(crypto.getRandomValues(new Uint8Array(16)), function (n) {
        return ('0' + n.toString(16)).slice(-2);
      }).join('');
    }
  }

  function host() { return player !== null && state && state.hostId === player; }

  function symbolTile(symbol, interactive, showName) {
    var node = document.createElement(interactive ? 'button' : 'div');
    node.className = 'code-symbol';
    var icon = document.createElement('span');
    icon.className = 'code-symbol-icon';
    icon.textContent = symbol ? symbol.glyph : '–';
    node.appendChild(icon);
    if (interactive) {
      node.type = 'button';
      node.setAttribute('data-id', symbol.id);
    }
    if (!symbol) node.classList.add('empty');
    else if (showName) node.appendChild(document.createTextNode(symbol.name));
    else node.setAttribute('aria-label', symbol.name);
    return node;
  }

  function drawDraft() {
    var node = el('codigoDraft');
    node.textContent = '';
    state.symbols.forEach(function (_, i) {
      var item = state.symbols.find(function (symbol) { return symbol.id === draft[i]; });
      node.appendChild(symbolTile(item, false, false));
    });
    el('codigoUndo').disabled = busy || draft.length === 0;
    el('codigoSend').disabled = busy || draft.length !== state.symbols.length;
    Array.prototype.forEach.call(el('codigoSymbolBank').querySelectorAll('button'), function (button) {
      button.disabled = busy || draft.indexOf(button.dataset.id) !== -1;
    });
  }

  function renderBank(interactive) {
    var key = [state.match, state.round, interactive].join(':');
    if (bankKey === key) return;
    bankKey = key;
    var bank = el('codigoSymbolBank');
    bank.textContent = '';
    state.symbols.forEach(function (symbol) {
      var tile = symbolTile(symbol, interactive, true);
      if (interactive) tile.addEventListener('click', function () {
        if (draft.indexOf(symbol.id) === -1 && draft.length < state.symbols.length) {
          draft.push(symbol.id);
          drawDraft();
        }
      });
      bank.appendChild(tile);
    });
  }

  function renderLobby() {
    el('codigoLobbyTitle').textContent = 'Tripulação · ' + state.players.length + ' de 6';
    var team = el('codigoTeam');
    team.textContent = '';
    state.players.forEach(function (person) {
      var row = document.createElement('li');
      row.textContent = person.name + (person.id === state.hostId ? ' · Administrador' : '');
      team.appendChild(row);
    });
    el('codigoStart').hidden = !host();
    el('codigoLobbyWait').hidden = host();
    el('codigoLaunch').disabled = busy || state.players.length < 2;
  }

  function renderActive() {
    var playing = state.phase === 'playing';
    el('codigoRound').textContent = 'Painel ' + state.round + ' de ' + state.total;
    el('codigoSymbolBank').hidden = !playing;
    el('codigoSecret').hidden = !playing || tv;
    el('codigoSubmit').hidden = !playing || !host();
    el('codigoSolution').hidden = playing;
    el('codigoNext').hidden = !host() || state.phase !== 'cleared';
    el('codigoReplay').hidden = !host() || state.phase !== 'finished';
    el('codigoNew').hidden = !tv || state.phase !== 'finished';
    el('codigoNext').disabled = busy;
    el('codigoReplay').disabled = busy;

    if (playing) {
      el('codigoHeadline').textContent = 'Descubram a ordem dos símbolos';
      el('codigoMessage').textContent = tv ? 'Cada celular tem pistas diferentes. Conversem e montem o código.' :
        host() ? 'Ouça as pistas da equipe e selecione os símbolos na ordem certa.' : 'Leia suas pistas para a tripulação.';
      el('codigoAttempts').textContent = state.attempts + (state.attempts === 1 ? ' tentativa restante' : ' tentativas restantes');
      if (!tv) {
        var list = el('codigoClues');
        list.textContent = '';
        (state.clues || []).forEach(function (clue) {
          var row = document.createElement('li');
          row.textContent = clue;
          list.appendChild(row);
        });
      }
      renderBank(host());
      if (host()) drawDraft();
    } else {
      var success = state.outcome === 'cleared';
      el('codigoHeadline').textContent = state.phase === 'cleared' ? 'Painel aberto!' :
        success ? 'Missão cumprida!' : 'Fim da missão';
      var details = state.completed + ' de ' + state.total + ' painéis abertos.';
      if (state.outcome === 'timeout') details = 'O tempo acabou. ' + details;
      if (state.outcome === 'out_of_attempts') details = 'As tentativas acabaram. ' + details;
      if (state.phase === 'cleared' && tv) details += ' O administrador pode abrir o próximo painel.';
      el('codigoMessage').textContent = details;
      el('codigoAttempts').textContent = '';
      el('codigoSolution').textContent = '';
      (state.solution || []).forEach(function (id) {
        var symbol = state.symbols.find(function (item) { return item.id === id; });
        if (symbol) el('codigoSolution').appendChild(symbolTile(symbol, false, true));
      });
    }
  }

  function render() {
    if (!state) return;
    var joined = player !== null && state.players.some(function (person) { return person.id === player; });
    var ready = tv || joined;
    el('codigoJoin').hidden = ready || state.phase !== 'lobby';
    el('codigoLobby').hidden = !ready || state.phase !== 'lobby';
    el('codigoPanel').hidden = !ready || state.phase === 'lobby';
    if (!ready) {
      if (state.phase !== 'lobby') status.textContent = 'A missão já começou. Entre na próxima sala ou partida.';
      return;
    }
    if (state.phase === 'lobby') renderLobby();
    else renderActive();
    clock();
  }

  function apply(updated) {
    if (!state || updated.revision >= state.revision) {
      if (!state || updated.match !== state.match || updated.round !== state.round) draft = [];
      state = updated;
      clockOffset = updated.serverNow - Date.now();
    }
    render();
  }

  function clock() {
    var value = state && state.deadline ? Math.max(0, Math.ceil((state.deadline - Date.now() - clockOffset) / 1000)) : null;
    el('codigoClock').textContent = value === null ? '' : value + ' s';
  }

  function poll() {
    clearTimeout(pollTimer);
    var fetching = player === null ? request(api('state'), 'GET') :
      request(api('action'), 'POST', { type: 'sync', token: token });
    fetching.then(function (response) {
      if (status.textContent === 'Reconectando à sala…') status.textContent = '';
      apply(response.state);
      pollTimer = setTimeout(poll, state.phase === 'playing' ? 1400 : 2400);
    }).catch(function (error) {
      if (error.status === 404) {
        status.textContent = error.message;
        el('codigoRetry').hidden = !tv;
        return;
      }
      if (error.status === 403 && player !== null) {
        player = null;
        try { sessionStorage.removeItem('pgt-codigo-' + room); } catch (failure) {}
      }
      status.textContent = 'Reconectando à sala…';
      pollTimer = setTimeout(poll, 2600);
    });
  }

  function act(data, callback) {
    if (busy) return;
    busy = true;
    render();
    status.textContent = '';
    data.token = token;
    if (state) data.match = state.match;
    request(api('action'), 'POST', data).then(function (response) {
      busy = false;
      if (response.playerId) {
        player = response.playerId;
        try { sessionStorage.setItem('pgt-codigo-' + room, JSON.stringify({ token: token, id: player })); } catch (error) {}
      }
      if (callback) callback(response.state);
      apply(response.state);
    }).catch(function (error) {
      busy = false;
      status.textContent = error.message;
      render();
    });
  }

  function displayRoom(code, qrUrl) {
    room = code;
    state = null;
    bankKey = '';
    el('codigoRoom').textContent = room;
    window.PaisesInvite.set(el('codigoQr'), el('codigoJoinHelp'), base + '/codigo.html', base + '/codigo.html?s=' + room, qrUrl);
    try { sessionStorage.setItem('pgt-codigo-tv', room); } catch (error) {}
    try { history.replaceState(null, '', '?tv=1&s=' + room); } catch (error) {}
    status.textContent = '';
    poll();
  }

  function startTV() {
    if (busy) return;
    busy = true;
    el('codigoRetry').hidden = true;
    status.textContent = 'Criando sala…';
    request('/api/codigo/room', 'POST').then(function (response) {
      busy = false;
      displayRoom(response.code, response.qrUrl);
    }).catch(function (error) {
      busy = false;
      status.textContent = error.message;
      el('codigoRetry').hidden = false;
      el('codigoRetry').focus();
    });
  }

  el('codigoOpen').addEventListener('submit', function (event) {
    event.preventDefault();
    var typed = el('codigoRoomCode').value.trim().toUpperCase();
    if (codePattern.test(typed)) location.href = 'codigo.html?s=' + typed;
    else status.textContent = 'Confira o código exibido na TV.';
  });
  el('codigoJoin').addEventListener('submit', function (event) {
    event.preventDefault();
    act({ type: 'join', name: el('codigoName').value });
  });
  el('codigoStart').addEventListener('submit', function (event) {
    event.preventDefault();
    act({ type: 'start', difficulty: el('codigoLevel').value });
  });
  el('codigoSubmit').addEventListener('submit', function (event) {
    event.preventDefault();
    act({ type: 'submit', round: state.round, code: draft.slice() }, function (next) {
      if (next.phase === 'playing') {
        draft = [];
        status.textContent = 'Código incorreto. Confira as pistas e tente outra ordem.';
      }
    });
  });
  el('codigoUndo').addEventListener('click', function () { draft.pop(); drawDraft(); });
  el('codigoNext').addEventListener('click', function () { act({ type: 'next', round: state.round }); });
  el('codigoReplay').addEventListener('click', function () { act({ type: 'replay' }); });
  el('codigoRetry').addEventListener('click', startTV);
  setInterval(clock, 250);

  if (tv) {
    document.body.classList.add('geo-tv');
    el('codigoInvite').hidden = false;
    el('codigoBack').focus();
    document.addEventListener('keydown', function (event) {
      var key = event.keyCode;
      if (key === 10009 || key === 27) {
        event.preventDefault();
        location.href = 'index.html';
        return;
      }
      if (key === 13 && ['A', 'BUTTON'].indexOf(document.activeElement.tagName) !== -1) {
        event.preventDefault();
        document.activeElement.click();
        return;
      }
      var links = [el('codigoBack'), el('codigoRetry'), el('codigoNew')].filter(function (item) { return item.offsetWidth > 0; });
      if (key >= 37 && key <= 40 && links.length > 1) {
        event.preventDefault();
        var index = links.indexOf(document.activeElement);
        links[(index + links.length + 1) % links.length].focus();
      }
    });
    if (room) displayRoom(room);
    else startTV();
  } else if (room) {
    loadPlayer();
    poll();
  } else el('codigoOpen').hidden = false;
})();
