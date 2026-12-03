(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const PALETTE = [
    '#161B2E', '#64748B', '#EF4444', '#F97316', '#EAB308',
    '#10B981', '#0EA5E9', '#6366F1', '#EC4899', '#92400E',
  ];

  let currentState = null;
  let hideWord = false;
  let toastTimer = null;

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 3000);
  }

  function formatTime(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }

  let canvasEngine = null;

  function updateFullscreenUI(isFs) {
    const lobbyBtn = $('btnFullscreenDrawerLobby');
    if (lobbyBtn) {
      lobbyBtn.textContent = isFs ? '⛶ Sair da Tela Cheia' : '⛶ Tela Cheia';
      lobbyBtn.classList.toggle('btn-active', isFs);
      lobbyBtn.setAttribute('aria-pressed', String(isFs));
    }
    const barBtn = $('btnFullscreenDrawerBar');
    if (barBtn) {
      barBtn.textContent = isFs ? '⛶ Sair' : '⛶ Tela Cheia';
      barBtn.title = isFs ? 'Sair da Tela Cheia' : 'Tela Cheia';
      barBtn.classList.toggle('btn-active', isFs);
      barBtn.setAttribute('aria-pressed', String(isFs));
    }
    const drawBtn = $('btnFullscreenDraw');
    if (drawBtn) {
      drawBtn.title = isFs ? 'Sair da Tela Cheia' : 'Tela Cheia';
      drawBtn.classList.toggle('btn-active', isFs);
      drawBtn.setAttribute('aria-pressed', String(isFs));
    }
  }

  function updateKeepAwakeUI(status) {
    const barBtn = $('btnKeepAwakeDrawerBar');
    const drawBtn = $('btnKeepAwakeDraw');
    const isLocked = Boolean(status.enabled && status.active);
    const title = !status.enabled
      ? 'Tela sempre ativa: desativada (toque para ligar)'
      : isLocked
        ? status.mode === 'video-fallback'
          ? 'Tela sempre ativa durante o jogo (modo compatibilidade)'
          : 'Tela sempre ativa durante o jogo'
        : 'Tela sempre ativa (toque para ativar agora)';

    if (barBtn) {
      barBtn.textContent = status.enabled ? '☀️ Tela ativa' : '🌙 Tela auto';
      barBtn.title = title;
      barBtn.classList.toggle('btn-awake-active', isLocked);
      barBtn.classList.toggle('btn-awake-off', !status.enabled);
      barBtn.setAttribute('aria-pressed', String(status.enabled));
    }
    if (drawBtn) {
      drawBtn.textContent = status.enabled ? '☀️' : '🌙';
      drawBtn.title = title;
      drawBtn.classList.toggle('btn-awake-active', isLocked);
      drawBtn.classList.toggle('btn-awake-off', !status.enabled);
      drawBtn.setAttribute('aria-pressed', String(status.enabled));
    }
  }

  const fullscreen = new window.FullscreenHelper({
    onChange(isFs) {
      updateFullscreenUI(isFs);
      if (canvasEngine) {
        requestAnimationFrame(() => canvasEngine._resize());
      }
    },
  });

  const keepAwake = new window.ScreenKeepAwake({
    onChange: updateKeepAwakeUI,
  });

  async function handleToggleFullscreen() {
    const res = await fullscreen.toggle();
    if (!res.supported) {
      showToast('Tela cheia não é suportada neste navegador.');
    }
  }

  async function handleToggleKeepAwake() {
    const res = await keepAwake.toggle();
    if (res.action === 'disabled') {
      showToast('🌙 Manter tela ligada desativado.');
    } else if (res.active) {
      showToast('☀️ Tela sempre ativa durante o jogo!');
    } else {
      showToast('☀️ Tela sempre ativa ativada (será aplicada durante o jogo).');
    }
  }

  function phoneSessionKey(room) {
    if (!room || !window.crypto || !window.crypto.getRandomValues) return null;
    const slot = 'rabisca-phone-' + room;
    try {
      const saved = sessionStorage.getItem(slot);
      if (saved && /^[a-f0-9]{32}$/.test(saved)) return saved;
    } catch (error) {}
    const key = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    try { sessionStorage.setItem(slot, key); } catch (error) {}
    return key;
  }

  const roomParams = new URLSearchParams(window.location.search);
  const hostKey = phoneSessionKey(roomParams.get('sala') || roomParams.get('room'));
  let requestedHost = false;
  let editingPhoneRoom = false;

  const wsClient = new window.GameWSClient('drawer', {
    onConnectionChange(online) {
      const badge = $('drawerWsBadge');
      if (!online) requestedHost = false;
      if (online) {
        badge.textContent = wsClient.roomCode
          ? `🟢 Conectado à sala ${wsClient.roomCode}!`
          : '🟢 Conectado à TV/Tablet!';
        badge.className = 'pill pill-live';
      } else {
        badge.textContent = '🟠 Reconectando...';
        badge.className = 'pill pill-warn';
      }
    },
    onMessage(msg) {
      switch (msg.type) {
        case 'sync':
          applyState(msg.state);
          canvasEngine.setStrokes(msg.strokes || []);
          break;
        case 'state':
          applyState(msg.state);
          break;
        case 'canvas_sync':
          canvasEngine.setStrokes(msg.strokes || []);
          break;
        case 'canvas_clear':
          canvasEngine.clear();
          break;
        case 'error':
          showToast(msg.message);
          break;
      }
    },
  });

  canvasEngine = new window.CanvasEngine($('drawerCanvas'), {
    interactive: true,
    onStrokeStart(stroke) {
      wsClient.send({ type: 'stroke_start', stroke });
    },
    onStrokePoints(strokeId, points) {
      wsClient.send({ type: 'stroke_points', strokeId, points });
    },
  });

  // Monta paleta de cores
  const swatchContainer = $('colorSwatches');
  PALETTE.forEach((hex, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `swatch${idx === 0 ? ' active' : ''}`;
    btn.style.background = hex;
    btn.dataset.color = hex;
    btn.addEventListener('click', () => {
      canvasEngine.color = hex;
      canvasEngine.tool = 'pen';
      $('btnEraser').classList.remove('active');
      swatchContainer.querySelectorAll('.swatch').forEach((s) => s.classList.remove('active'));
      btn.classList.add('active');
    });
    swatchContainer.appendChild(btn);
  });

  function applyState(state) {
    if (state.phoneHost && !requestedHost && hostKey) {
      requestedHost = wsClient.send({ type: 'claim_phone_host', key: hostKey });
    }
    const guest = state.phoneHost && !state.isHost;
    const prevPhase = currentState && currentState.phase;
    currentState = state;
    keepAwake.setPhase(state.phase);
    const showHostForm = state.phoneHost && state.isHost && state.phase === 'lobby';
    $('phoneHostForm').classList.toggle('hidden', !showHostForm);
    $('phoneGuestStatus').classList.toggle('hidden', !guest);
    $('phoneGuestStatus').textContent = state.hostJoined
      ? 'O primeiro celular é o administrador. Acompanhe a partida pela TV.'
      : 'Aguardando o celular administrador...';
    $('legacyLobbyHelp').classList.toggle('hidden', Boolean(state.phoneHost));
    $('btnDrawerStart').classList.toggle('hidden', Boolean(state.phoneHost));
    $('drawerLobbyPlayers').classList.toggle('hidden', Boolean(state.phoneHost));
    if (showHostForm) renderPhoneHost(state);
    editingPhoneRoom = showHostForm;

    if (prevPhase !== 'drawing' && state.phase === 'drawing') {
      hideWord = false;
    }

    const showUtilityBar =
      state.phase === 'choosing' ||
      state.phase === 'preview' ||
      state.phase === 'round_result' ||
      state.phase === 'finished';
    $('drawerUtilityBar').classList.toggle('hidden', guest || !showUtilityBar);
    $('btnKeepAwakeDrawerBar').classList.toggle('hidden', !window.isPlayingPhase(state.phase));

    $('drawerLobby').classList.toggle('hidden', !guest && state.phase !== 'lobby');
    $('drawerChoose').classList.toggle('hidden', guest || state.phase !== 'choosing');
    $('drawerPreview').classList.toggle('hidden', guest || state.phase !== 'preview');
    $('drawWorkspace').classList.toggle(
      'hidden',
      guest || (state.phase !== 'drawing' && state.phase !== 'picking_guesser')
    );
    $('guesserModal').classList.toggle('hidden', guest || state.phase !== 'picking_guesser');
    $('drawerResult').classList.toggle('hidden', guest || state.phase !== 'round_result');
    $('drawerFinished').classList.toggle('hidden', guest || state.phase !== 'finished');

    if (guest) return;
    if (state.phase === 'lobby') renderLobby(state);
    else if (state.phase === 'choosing') renderChoose(state);
    else if (state.phase === 'preview') renderPreview(state);
    else if (state.phase === 'drawing' || state.phase === 'picking_guesser') renderDrawing(state);
    else if (state.phase === 'round_result') renderResult(state);
    else if (state.phase === 'finished') renderFinished(state);
  }

  const countSelect = $('phonePlayerCount');
  for (let count = 2; count <= 12; count++) {
    const opt = document.createElement('option');
    opt.value = opt.textContent = count;
    countSelect.appendChild(opt);
  }

  function renderPhoneNames(names) {
    const list = $('phonePlayerNames');
    list.textContent = '';
    for (let i = 0; i < Number(countSelect.value); i++) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      label.htmlFor = input.id = 'phonePlayer' + i;
      label.textContent = 'Nome do jogador ' + (i + 1);
      input.className = 'input';
      input.maxLength = 22;
      input.value = names[i] || 'Jogador ' + (i + 1);
      input.required = true;
      list.appendChild(label);
      list.appendChild(input);
    }
  }

  function phoneNames() {
    return Array.from($('phonePlayerNames').querySelectorAll('input'), input => input.value.trim());
  }

  function renderPhoneHost(state) {
    if (!editingPhoneRoom) {
      countSelect.value = String(state.players.length);
      $('phoneDuration').value = String(state.settings.roundDurationSec);
      $('phoneRounds').value = String(state.settings.roundsPerPlayer);
      renderPhoneNames(state.players.map(p => p.name));
    }
    const counts = Object.values(state.wordCounts || {});
    $('phoneWordCount').textContent = counts.reduce((sum, count) => sum + count, 0) + ' palavras disponíveis';
  }

  countSelect.addEventListener('change', () => renderPhoneNames(phoneNames()));
  $('phoneHostForm').addEventListener('submit', event => {
    event.preventDefault();
    if (!wsClient.send({
      type: 'start_phone_game',
      duration: Number($('phoneDuration').value),
      rounds: Number($('phoneRounds').value),
      names: phoneNames(),
    })) showToast('Aguarde o celular reconectar à sala.');
  });

  function renderLobby(state) {
    const wrap = $('drawerLobbyPlayers');
    wrap.innerHTML = '';
    state.players.forEach((p) => {
      const span = document.createElement('span');
      span.className = 'pill';
      span.textContent = `${p.avatar} ${p.name}`;
      wrap.appendChild(span);
    });
  }

  function renderChoose(state) {
    const drawer = state.currentDrawer;
    if (!drawer) return;
    $('chooseAvatar').style.background = drawer.color;
    $('chooseAvatar').textContent = drawer.avatar;
    $('choosePlayerName').textContent = drawer.name;
  }

  function renderPreview(state) {
    const diff = state.currentDifficulty;
    if (diff) {
      $('previewDiffPill').textContent = `${diff.emoji} ${diff.label} • ${diff.basePoints} pts + tempo`;
    }
    $('previewSecretWord').textContent = state.secretWord || '—';
    const swapBtn = $('btnSwapWord');
    swapBtn.disabled = Boolean(state.wordSwapUsed);
    swapBtn.textContent = state.wordSwapUsed
      ? '✓ Troca já utilizada nesta rodada'
      : '🔄 Trocar palavra (1x por rodada)';
  }

  function renderDrawing(state) {
    const wordText = $('activeSecretWord');
    wordText.textContent = hideWord ? '•••••• (tocar p/ ver)' : (state.secretWord || '—');
    $('wordEyeIcon').textContent = hideWord ? '🙈' : '👁️';
    if (state.currentDifficulty) {
      $('drawDiffDot').textContent = state.currentDifficulty.emoji;
    }

    requestAnimationFrame(() => canvasEngine._resize());

    if (state.phase === 'picking_guesser') {
      $('pausedTimeBadge').textContent = `⏸️ ${formatTime(state.remainingMs)}`;
      const list = $('guesserList');
      list.innerHTML = '';
      const drawerId = state.currentDrawer && state.currentDrawer.id;
      state.players
        .filter((p) => p.id !== drawerId)
        .forEach((p) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'guesser-btn';
          btn.innerHTML = `
            <span class="player-avatar" style="background:${p.color};">${p.avatar}</span>
            <span>${escapeHtml(p.name)}</span>
          `;
          btn.addEventListener('click', () => {
            wsClient.send({ type: 'confirm_guesser', guesserId: p.id });
          });
          list.appendChild(btn);
        });
    }

    updateTimerUI();
  }

  function renderResult(state) {
    const r = state.lastResult;
    if (r) {
      if (r.guessed) {
        $('drawerResultTitle').textContent = `🎉 ${r.guesserAvatar} ${r.guesserName} acertou!`;
        $('drawerResultScore').textContent =
          `${r.guesserName}: +${r.guesserPoints} pts • ${r.drawerName}: +${r.drawerPoints} pts`;
      } else {
        $('drawerResultTitle').textContent =
          r.reason === 'timeout' ? '⏰ Tempo esgotado!' : '⏭️ Rodada pulada';
        $('drawerResultScore').textContent = 'Nenhum ponto nesta rodada.';
      }
      $('drawerResultWord').textContent = r.word || '—';
    }

    const next = state.nextDrawer;
    if (next) {
      $('drawerNextName').textContent = `${next.avatar} ${next.name}`;
      $('btnNextTurnDrawer').textContent = `Sou ${next.name} — Continuar →`;
    }
  }

  function renderFinished(state) {
    const ranking = state.ranking || [];
    const champ = ranking[0];
    $('drawerWinnerText').textContent = champ
      ? `${champ.avatar} ${champ.name} venceu com ${champ.score} pontos!`
      : '';
    const list = $('drawerFinalList');
    list.innerHTML = '';
    ranking.forEach((p, idx) => {
      const div = document.createElement('div');
      div.className = `rank-item${idx === 0 ? ' top1' : ''}`;
      div.innerHTML = `
        <span>#${idx + 1} ${p.avatar} ${escapeHtml(p.name)}</span>
        <span>${p.score} pts</span>
      `;
      list.appendChild(div);
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function updateTimerUI() {
    if (!currentState) return;
    let remainingMs = currentState.remainingMs;
    if (currentState.phase === 'drawing' && currentState.roundEndsAt) {
      remainingMs = Math.max(0, currentState.roundEndsAt - wsClient.serverNow());
    }
    const timerEl = $('drawTimer');
    timerEl.textContent = formatTime(remainingMs);
    const urgent = currentState.phase === 'drawing' && remainingMs <= 10000 && remainingMs > 0;
    timerEl.classList.toggle('urgent', urgent);
  }

  setInterval(updateTimerUI, 150);

  // --- Eventos ---
  $('btnDrawerStart').addEventListener('click', () => {
    wsClient.send({ type: 'start_game' });
  });

  document.querySelectorAll('.diff-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      wsClient.send({ type: 'choose_difficulty', difficulty: btn.dataset.diff });
    });
  });

  $('btnSwapWord').addEventListener('click', () => {
    wsClient.send({ type: 'swap_word' });
  });

  $('btnBeginDrawing').addEventListener('click', () => {
    canvasEngine.clear();
    wsClient.send({ type: 'begin_drawing' });
  });

  $('btnToggleWord').addEventListener('click', () => {
    hideWord = !hideWord;
    if (currentState) renderDrawing(currentState);
  });

  document.querySelectorAll('.tool-chip[data-size]').forEach((btn) => {
    btn.addEventListener('click', () => {
      canvasEngine.size = Number(btn.dataset.size);
      canvasEngine.tool = 'pen';
      $('btnEraser').classList.remove('active');
      document.querySelectorAll('.tool-chip[data-size]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  $('btnEraser').addEventListener('click', () => {
    const isEraser = canvasEngine.tool === 'eraser';
    canvasEngine.tool = isEraser ? 'pen' : 'eraser';
    $('btnEraser').classList.toggle('active', !isEraser);
  });

  $('btnUndo').addEventListener('click', () => {
    wsClient.send({ type: 'canvas_undo' });
  });

  $('btnClear').addEventListener('click', () => {
    canvasEngine.clear();
    wsClient.send({ type: 'canvas_clear' });
  });

  $('btnGuessed').addEventListener('click', () => {
    wsClient.send({ type: 'trigger_guessed' });
  });

  $('btnCancelGuessed').addEventListener('click', () => {
    wsClient.send({ type: 'cancel_guessed' });
  });

  $('btnSkip').addEventListener('click', () => {
    wsClient.send({ type: 'skip_turn' });
  });

  $('btnNextTurnDrawer').addEventListener('click', () => {
    wsClient.send({ type: 'next_turn' });
  });

  $('btnDrawerPlayAgain').addEventListener('click', () => {
    wsClient.send({ type: 'start_game' });
  });

  $('btnFullscreenDrawerLobby').addEventListener('click', handleToggleFullscreen);
  $('btnFullscreenDrawerBar').addEventListener('click', handleToggleFullscreen);
  $('btnFullscreenDraw').addEventListener('click', handleToggleFullscreen);
  $('btnKeepAwakeDrawerBar').addEventListener('click', handleToggleKeepAwake);
  $('btnKeepAwakeDraw').addEventListener('click', handleToggleKeepAwake);

  fullscreen.syncUI();
  updateKeepAwakeUI(keepAwake.getStatus());
})();
