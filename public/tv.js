(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const sound = new window.SoundFX();
  const canvasEngine = new window.CanvasEngine($('tvCanvas'), { interactive: false });
  const samsung = document.documentElement.classList.contains('samsung-rabisca');
  const needsDrawingSize = samsung && !CSS.supports('width', '1cqw');

  function resizeDrawing() {
    if (needsDrawingSize) {
      const frame = $('tvCanvas').parentElement;
      const stage = frame.parentElement;
      const height = Math.min(stage.clientHeight, Math.floor(stage.clientWidth / 1.5));
      if (height > 0) {
        frame.style.width = Math.floor(height * 1.5) + 'px';
        frame.style.height = height + 'px';
      }
    }
    canvasEngine._resize();
  }

  if (needsDrawingSize) window.addEventListener('resize', resizeDrawing);

  let currentState = null;
  let lastPhase = null;
  let lastTickSec = null;
  let toastTimer = null;
  const phoneLobby = new URLSearchParams(window.location.search).get('modo') === 'celular';
  const phoneQr = $('phoneTvQr');
  const phoneQrFrame = phoneQr.parentElement;
  let phoneQrLoaded = false;
  let roomRetryTimer;
  if (phoneLobby) {
    document.body.classList.add('phone-tv-mode');
    $('phoneTvLobby').classList.remove('hidden');
    $('phoneTvModeSwitch').focus();
    phoneQrFrame.classList.add('hidden');
    phoneQr.addEventListener('load', () => {
      phoneQrLoaded = true;
      if (currentState) renderPhoneLobby(currentState);
    });
    phoneQr.addEventListener('error', () => {
      phoneQrLoaded = false;
      phoneQrFrame.classList.add('hidden');
      if (currentState) renderPhoneLobby(currentState);
    });
  }


  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
  }

  function formatTime(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }

  function updateFullscreenUI(isFs) {
    const label = isFs ? '⛶ Sair da Tela Cheia' : '⛶ Tela Cheia';
    for (const id of ['btnFullscreenLobby', 'btnFullscreenFinished']) {
      const btn = $(id);
      if (!btn) continue;
      btn.textContent = label;
      btn.classList.toggle('btn-active', isFs);
      btn.setAttribute('aria-pressed', String(isFs));
    }
    const stageBtn = $('btnFullscreenStage');
    if (stageBtn) {
      stageBtn.title = isFs ? 'Sair da Tela Cheia' : 'Tela Cheia';
      stageBtn.classList.toggle('btn-active', isFs);
      stageBtn.setAttribute('aria-pressed', String(isFs));
    }
  }

  function updateKeepAwakeUI(status) {
    const btn = $('btnKeepAwakeStage');
    if (!btn) return;
    btn.textContent = status.enabled ? '☀️' : '🌙';
    btn.classList.toggle('btn-awake-active', Boolean(status.enabled && status.active));
    btn.classList.toggle('btn-awake-off', !status.enabled);
    btn.setAttribute('aria-pressed', String(status.enabled));
    if (!status.enabled) {
      btn.title = 'Tela sempre ativa: desativada (toque para ligar)';
    } else if (status.active) {
      btn.title =
        status.mode === 'video-fallback'
          ? 'Tela sempre ativa durante o jogo (modo compatibilidade)'
          : 'Tela sempre ativa durante o jogo';
    } else {
      btn.title = 'Tela sempre ativa (toque para ativar agora)';
    }
  }

  const fullscreen = new window.FullscreenHelper({
    onChange(isFs) {
      updateFullscreenUI(isFs);
      requestAnimationFrame(resizeDrawing);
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

  function showQR(image, base, target) {
    if (window.paisesQRImage) {
      try {
        image.src = window.paisesQRImage(target);
        return;
      } catch (error) {
        // Servidores personalizados com endereços mais longos podem gerar o PNG.
      }
    }
    image.src = base + '/api/qr.png?url=' + encodeURIComponent(target) + '&scale=12';
  }

  function renderPhoneLobby(state) {
    if (!phoneLobby || !state.phoneHost) return;
    const roomReady = wsClient.connected;
    phoneQrFrame.classList.toggle('hidden', !roomReady || !phoneQrLoaded);
    $('phoneTvRoom').classList.toggle('hidden', !roomReady);
    $('phoneTvJoinHelp').classList.toggle('hidden', !roomReady);
    if (!roomReady) return;
    clearTimeout(roomRetryTimer);
    roomRetryTimer = null;
    $('phoneTvRetry').classList.add('hidden');
    $('phoneTvStatus').textContent = state.hostJoined
      ? 'Celular administrador conectado. Inicie a partida pelo celular.'
      : phoneQrLoaded ? 'Escaneie com a câmera do celular para entrar na sala.'
        : 'Entre pelo endereço abaixo e digite o código da sala.';
  }

  async function loadServerInfo() {
    const base = wsClient.httpBase || '';
    const room = wsClient.roomCode || '';
    if (phoneLobby) {
      $('phoneTvRoom').textContent = 'SALA ' + room;
      const joinPage = base + '/desenhar';
      $('phoneTvJoinHelp').textContent = 'Entrada manual: ' + joinPage.replace(/^https?:\/\//i, '');
      if (room) showQR(phoneQr, base, joinPage + '?sala=' + encodeURIComponent(room));
      return;
    }
    const roomBadge = $('tvRoomBadge');
    if (roomBadge) {
      roomBadge.textContent = room ? `SALA ${room}` : '';
      roomBadge.classList.toggle('hidden', !room);
    }
    const localQr = $('qrImage');
    const localQrFrame = localQr.parentElement;
    localQr.addEventListener('load', () => localQrFrame.classList.remove('hidden'));
    localQr.addEventListener('error', () => localQrFrame.classList.add('hidden'));
    let target = base + '/desenhar' + (room ? '?sala=' + encodeURIComponent(room) : '');
    try {
      const infoUrl = room
        ? `${base}/api/info?room=${encodeURIComponent(room)}`
        : `${base}/api/info`;
      const res = await fetch(infoUrl);
      const info = await res.json();
      if (typeof info.drawerUrl === 'string' && info.drawerUrl) target = info.drawerUrl;
    } catch (error) {
      // O endereço do relay também é suficiente quando /api/info não responde.
    }
    $('drawerUrlBox').textContent = target;
    showQR(localQr, base, target);
    const openHere = document.querySelector('a[href="/desenhar"]');
    if (openHere && wsClient.isExternalRelay) openHere.href = target;
  }

  // Conexao WebSocket como Tela Principal (tv)
  const wsClient = new window.GameWSClient('tv', {
    onConnectionChange(online) {
      const badge = $('tvWsBadge');
      if (phoneLobby && !online) {
        phoneQrFrame.classList.add('hidden');
        $('phoneTvRoom').classList.add('hidden');
        $('phoneTvJoinHelp').classList.add('hidden');
        $('phoneTvStatus').textContent = 'Reconectando ao servidor da sala…';
        if (samsung && !roomRetryTimer) {
          roomRetryTimer = setTimeout(() => $('phoneTvRetry').classList.remove('hidden'), 7000);
        }
      }
      if (online) {
        badge.textContent = '🟢 Servidor online';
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
        case 'stroke_start':
          canvasEngine.addStroke(msg.stroke);
          break;
        case 'stroke_points':
          canvasEngine.appendPoints(msg.strokeId, msg.points);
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

  function applyState(state) {
    renderPhoneLobby(state);
    const prevPhase = lastPhase;
    currentState = state;
    lastPhase = state.phase;
    keepAwake.setPhase(state.phase);
    sound.enabled = Boolean(state.settings && state.settings.soundEnabled);
    $('btnMute').textContent = sound.enabled ? '🔊' : '🔇';

    // Efeitos sonoros nas transicoes
    if (prevPhase && prevPhase !== state.phase) {
      if (state.phase === 'drawing') {
        sound.playStart();
        lastTickSec = null;
      } else if (state.phase === 'round_result' && state.lastResult) {
        if (state.lastResult.guessed) sound.playSuccess();
        else sound.playTimeout();
      } else if (state.phase === 'finished') {
        sound.playVictory();
      }
    }

    // Alterna tela principal
    $('tvLobby').classList.toggle('hidden', state.phase !== 'lobby');
    $('tvStage').classList.toggle(
      'hidden',
      !['choosing', 'preview', 'drawing', 'picking_guesser', 'round_result'].includes(state.phase)
    );
    $('tvFinished').classList.toggle('hidden', state.phase !== 'finished');

    if (state.phase === 'lobby') {
      renderLobby(state);
    } else if (state.phase === 'finished') {
      renderFinished(state);
    } else {
      if (prevPhase !== state.phase) requestAnimationFrame(resizeDrawing);
      renderStage(state);
    }

    renderWordsModal(state);
    renderScoreboardModal(state);
  }

  function renderLobby(state) {
    const wordCounts = state.wordCounts || {};
    const totalWords = (wordCounts.facil || 0) + (wordCounts.medio || 0) + (wordCounts.dificil || 0);
    $('totalWordsCount').textContent = totalWords;
    $('playerCountLabel').textContent = `${state.players.length} jogadores`;

    const connBadge = $('drawerConnBadge');
    if (state.connectedDrawers > 0) {
      connBadge.textContent = `✅ Celular de desenho conectado (${state.connectedDrawers})`;
      connBadge.className = 'pill pill-live';
    } else {
      connBadge.textContent = '⏳ Aguardando celular de desenho...';
      connBadge.className = 'pill pill-warn';
    }

    $('selectDuration').value = String(state.settings.roundDurationSec);
    $('selectRounds').value = String(state.settings.roundsPerPlayer);

    if (!$('drawingTeamForm').contains(document.activeElement)) {
      $('drawingTeamMode').value = state.teamMode;
      $('drawingTeamNames').value = state.teams.map((team) => team.name).join(', ');
    }

    // Atualiza lista de jogadores sem roubar foco de quem esta digitando
    const activeEl = document.activeElement;
    const focusedPlayerId = activeEl && activeEl.dataset && activeEl.dataset.playerRename;
    const list = $('playerList');
    list.innerHTML = '';

    state.players.forEach((p, idx) => {
      const row = document.createElement('div');
      row.className = 'player-row';

      const avatar = document.createElement('div');
      avatar.className = 'player-avatar';
      avatar.style.background = p.color;
      avatar.textContent = p.avatar;

      const input = document.createElement('input');
      input.className = 'player-name-input';
      input.value = p.name;
      input.maxLength = 22;
      input.dataset.playerRename = p.id;
      input.title = 'Toque para renomear';
      input.addEventListener('change', () => {
        const val = input.value.trim();
        if (val) wsClient.send({ type: 'rename_player', playerId: p.id, name: val });
        else input.value = p.name;
      });

      const orderBadge = document.createElement('span');
      orderBadge.style.cssText = 'font-size:0.8rem; font-weight:800; color:var(--ink-muted);';
      orderBadge.textContent = `#${idx + 1}`;

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-ghost btn-icon';
      delBtn.textContent = '✕';
      delBtn.title = 'Remover jogador';
      delBtn.disabled = state.players.length <= 2;
      delBtn.addEventListener('click', () => {
        wsClient.send({ type: 'remove_player', playerId: p.id });
      });

      row.append(avatar, input, orderBadge, delBtn);
      if (state.teamMode === 'manual') {
        const select = document.createElement('select');
        select.className = 'input';
        select.setAttribute('aria-label', 'Equipe de ' + p.name);
        select.add(new Option('Equipe…', '-1'));
        state.teams.forEach((team, index) => select.add(new Option(team.name, String(index))));
        const team = state.teamByPlayer[p.id];
        select.value = String(team == null ? -1 : team);
        select.addEventListener('change', () => {
          wsClient.send({ type: 'drawing_team', playerId: p.id, team: Number(select.value) });
        });
        row.append(select);
        row.style.flexWrap = 'wrap';
      }
      list.appendChild(row);

      if (focusedPlayerId === p.id) {
        input.focus();
      }
    });
  }

  function renderStage(state) {
    const drawer = state.currentDrawer;
    const next = state.nextDrawer;

    if (drawer) {
      $('turnAvatar').style.background = drawer.color;
      $('turnAvatar').textContent = drawer.avatar;
      $('turnName').textContent = drawer.name;
    }

    if (next) {
      $('nextBadge').classList.remove('hidden');
      $('nextName').textContent = `${next.avatar} ${next.name}`;
    } else {
      $('nextBadge').classList.add('hidden');
    }

    const diffBadge = $('diffBadge');
    if (state.currentDifficulty && ['drawing', 'picking_guesser', 'preview'].includes(state.phase)) {
      diffBadge.textContent = `${state.currentDifficulty.emoji} ${state.currentDifficulty.label}`;
      diffBadge.classList.remove('hidden');
    } else {
      diffBadge.classList.add('hidden');
    }

    // Overlays sobre o canvas
    $('tvPickingBanner').classList.toggle('hidden', state.phase !== 'picking_guesser');

    const isWaiting = state.phase === 'choosing' || state.phase === 'preview';
    $('tvWaitOverlay').classList.toggle('hidden', !isWaiting);
    if (isWaiting && drawer) {
      $('waitAvatar').style.background = drawer.color;
      $('waitAvatar').textContent = drawer.avatar;
      $('waitTitle').textContent = `Vez de ${drawer.name}!`;
      $('waitSubtitle').textContent =
        state.phase === 'choosing'
          ? `Passe o celular para ${drawer.name} escolher a dificuldade no celular.`
          : `${drawer.name} já viu a palavra secreta — preparando para desenhar!`;
      $('waitNextLine').textContent = next
        ? `Depois de ${drawer.name}: ${next.avatar} ${next.name}`
        : 'Última rodada da partida!';
    }

    const isResult = state.phase === 'round_result' && state.lastResult;
    $('tvResultOverlay').classList.toggle('hidden', !isResult);
    $('tvStage').classList.toggle('show-round-result', Boolean(isResult));
    if (isResult) {
      const r = state.lastResult;
      if (r.guessed) {
        $('resultHeadline').textContent = `🎉 ${r.guesserAvatar} ${r.guesserName} adivinhou!`;
      } else if (r.reason === 'timeout') {
        $('resultHeadline').textContent = '⏰ Tempo esgotado!';
      } else {
        $('resultHeadline').textContent = '⏭️ Rodada pulada';
      }
      $('resultWord').textContent = r.word || '—';

      const breakdown = $('resultBreakdown');
      breakdown.innerHTML = '';
      if (r.guessed) {
        const items = [
          { text: `🎯 Dificuldade (${r.difficultyLabel}): +${r.basePoints}`, hi: false },
          { text: `⏱️ Tempo (${r.remainingSec}s): +${r.timeBonus}`, hi: false },
          { text: `🏆 ${r.guesserName}: +${r.guesserPoints} pts`, hi: true },
          { text: `🎨 ${r.drawerName}: +${r.drawerPoints} pts`, hi: true },
        ];
        items.forEach((it) => {
          const div = document.createElement('div');
          div.className = `score-chip${it.hi ? ' highlight' : ''}`;
          div.textContent = it.text;
          breakdown.appendChild(div);
        });
      } else {
        const div = document.createElement('div');
        div.className = 'score-chip';
        div.textContent = 'Ninguém pontuou nesta rodada.';
        breakdown.appendChild(div);
      }

      const teams = $('roundTeamRank');
      teams.classList.toggle('hidden', state.teamMode === 'individual');
      if (state.teamMode !== 'individual') renderTeamRanking(teams, state);
      renderPlayerRanking($('roundPlayerRank'), state.ranking);

      $('resultNextPlayer').textContent = next ? `${next.avatar} ${next.name}` : 'Próximo jogador';
      $('btnNextTurnTV').classList.toggle('hidden', Boolean(state.phoneHost));
      $('resultPhoneHelp').classList.toggle('hidden', !state.phoneHost);
    }

    // Garante redimensionamento correto do canvas apos exibir o palco
    requestAnimationFrame(() => canvasEngine._resize());
    updateTimerUI();
  }

  function renderFinished(state) {
    const ranking = state.ranking || [];
    const champ = ranking[0];
    $('winnerSubtitle').textContent = champ
      ? `${champ.avatar} ${champ.name} venceu com ${champ.score} pontos!`
      : 'Partida finalizada!';

    const teams = $('finalTeamRank');
    teams.textContent = '';
    if (state.teamMode !== 'individual') {
      const rankedTeams = renderTeamRanking(teams, state);
      if (rankedTeams.length) {
        const leaders = rankedTeams.filter((team) => team.score === rankedTeams[0].score);
        const names = leaders.map((team) => team.name).join(' e ');
        $('winnerSubtitle').textContent = leaders.length === 1
          ? `${names} venceu com ${leaders[0].score} pontos!`
          : `Empate entre ${names} com ${leaders[0].score} pontos.`;
      }
    }

    const podiumEl = $('podiumTop3');
    podiumEl.innerHTML = '';
    const medals = ['🥇', '🥈', '🥉'];
    // Ordem visual: 2o, 1o, 3o
    const visualOrder = ranking.length >= 3 ? [1, 0, 2] : ranking.map((_, i) => i);
    visualOrder.forEach((rankIdx) => {
      const p = ranking[rankIdx];
      if (!p) return;
      const col = document.createElement('div');
      col.className = `podium-col${rankIdx === 0 ? ' place-1' : ''}`;
      col.innerHTML = `
        <div class="podium-medal">${medals[rankIdx] || `#${rankIdx + 1}`}</div>
        <div class="player-avatar" style="background:${p.color}; width:52px; height:52px; font-size:1.8rem;">${p.avatar}</div>
        <div style="font-weight:900; font-size:1.1rem;">${escapeHtml(p.name)}</div>
        <div class="podium-score">${p.score} pts</div>
      `;
      podiumEl.appendChild(col);
    });

    renderPlayerRanking($('finalRankList'), ranking);
  }

  function appendRankRow(list, label, score, first = false) {
    const row = document.createElement('div');
    row.className = first ? 'rank-item top1' : 'rank-item';
    const name = document.createElement('span');
    name.className = 'rank-label';
    name.textContent = label;
    const points = document.createElement('strong');
    points.className = 'rank-score';
    points.textContent = `${score} pts`;
    row.append(name, points);
    list.appendChild(row);
  }

  function renderPlayerRanking(list, ranking = []) {
    list.textContent = '';
    ranking.forEach((player, index) => {
      appendRankRow(list, `#${index + 1}  ${player.avatar} ${player.name}`, player.score, index === 0);
    });
  }

  function renderTeamRanking(list, state) {
    list.textContent = '';
    const teams = [...(state.teams || [])].sort((a, b) => b.score - a.score);
    for (const team of teams) {
      appendRankRow(list, team.name, team.score);
    }
    return teams;
  }

  function renderScoreboardModal(state) {
    renderPlayerRanking($('modalRankList'), state.ranking);
    const teams = $('modalTeamRank');
    teams.classList.toggle('hidden', state.teamMode === 'individual');
    if (state.teamMode !== 'individual') renderTeamRanking(teams, state);
  }

  function renderWordsModal(state) {
    const statsRow = $('wordStatsRow');
    statsRow.innerHTML = `
      <span class="pill">🟢 Fácil: ${state.wordCounts.facil}</span>
      <span class="pill">🟡 Médio: ${state.wordCounts.medio}</span>
      <span class="pill">🔴 Difícil: ${state.wordCounts.dificil}</span>
    `;

    const container = $('customWordsList');
    container.innerHTML = '';
    const diffEmoji = { facil: '🟢', medio: '🟡', dificil: '🔴' };
    let count = 0;

    ['facil', 'medio', 'dificil'].forEach((diff) => {
      (state.customWords[diff] || []).forEach((word) => {
        count++;
        const tag = document.createElement('span');
        tag.className = 'word-tag';
        const txt = document.createElement('span');
        txt.textContent = `${diffEmoji[diff]} ${word}`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = '×';
        btn.title = 'Remover palavra';
        btn.addEventListener('click', () => {
          wsClient.send({ type: 'remove_custom_word', word, difficulty: diff });
        });
        tag.append(txt, btn);
        container.appendChild(tag);
      });
    });

    if (count === 0) {
      const empty = document.createElement('p');
      empty.style.cssText = 'color:var(--ink-muted); font-size:0.9rem; margin:6px 0;';
      empty.textContent = 'Nenhuma palavra personalizada ainda.';
      container.appendChild(empty);
    }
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
    const totalMs = currentState.settings.roundDurationSec * 1000;
    let remainingMs = currentState.remainingMs;

    if (currentState.phase === 'drawing' && currentState.roundEndsAt) {
      remainingMs = Math.max(0, currentState.roundEndsAt - wsClient.serverNow());
    }

    const numEl = $('timerNumber');
    const fillEl = $('timerFill');
    numEl.textContent = formatTime(remainingMs);

    const pct = totalMs > 0 ? Math.max(0, Math.min(100, (remainingMs / totalMs) * 100)) : 0;
    fillEl.style.width = `${pct}%`;

    const secLeft = Math.ceil(remainingMs / 1000);
    const isUrgent = currentState.phase === 'drawing' && secLeft <= 10 && secLeft > 0;
    numEl.classList.toggle('urgent', isUrgent);

    if (pct > 45) fillEl.style.background = '#10B981';
    else if (pct > 20) fillEl.style.background = '#F59E0B';
    else fillEl.style.background = '#EF4444';

    if (isUrgent && secLeft !== lastTickSec) {
      lastTickSec = secLeft;
      sound.playTick();
    }
  }

  setInterval(updateTimerUI, 150);

  // --- Eventos de Interface ---
  document.addEventListener('pointerdown', () => sound.unlock(), { once: true });

  $('addPlayerForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('newPlayerName');
    const name = input.value.trim();
    if (!name) return;
    wsClient.send({ type: 'add_player', name });
    input.value = '';
  });

  $('drawingTeamPreset').addEventListener('click', () => {
    $('drawingTeamMode').value = 'manual';
    $('drawingTeamNames').value = 'Meninas, Meninos';
  });

  $('drawingTeamForm').addEventListener('submit', (event) => {
    event.preventDefault();
    wsClient.send({
      type: 'drawing_teams',
      mode: $('drawingTeamMode').value,
      names: $('drawingTeamNames').value.split(','),
    });
  });

  $('selectDuration').addEventListener('change', (e) => {
    wsClient.send({ type: 'update_settings', settings: { roundDurationSec: Number(e.target.value) } });
  });

  $('selectRounds').addEventListener('change', (e) => {
    wsClient.send({ type: 'update_settings', settings: { roundsPerPlayer: Number(e.target.value) } });
  });

  $('btnStartGame').addEventListener('click', () => {
    sound.unlock();
    wsClient.send({ type: 'start_game' });
  });

  $('btnNextTurnTV').addEventListener('click', () => {
    wsClient.send({ type: 'next_turn' });
  });

  $('btnPlayAgain').addEventListener('click', () => {
    wsClient.send({ type: 'start_game' });
  });

  $('btnBackLobby').addEventListener('click', () => {
    wsClient.send({ type: 'back_to_lobby' });
  });

  $('btnMute').addEventListener('click', () => {
    const settings = currentState && currentState.settings;
    const nextVal = Boolean(settings && settings.soundEnabled === false);
    wsClient.send({ type: 'update_settings', settings: { soundEnabled: nextVal } });
  });

  let confirmEndTimer = null;
  let confirmingEnd = false;
  $('btnEndEarly').addEventListener('click', () => {
    if (!confirmingEnd) {
      confirmingEnd = true;
      $('btnEndEarly').textContent = 'Encerrar?';
      $('btnEndEarly').classList.add('btn-coral');
      clearTimeout(confirmEndTimer);
      confirmEndTimer = setTimeout(() => {
        confirmingEnd = false;
        $('btnEndEarly').textContent = '⏹️';
        $('btnEndEarly').classList.remove('btn-coral');
      }, 3000);
      return;
    }
    confirmingEnd = false;
    clearTimeout(confirmEndTimer);
    $('btnEndEarly').textContent = '⏹️';
    $('btnEndEarly').classList.remove('btn-coral');
    wsClient.send({ type: 'end_match' });
  });

  $('btnFullscreenLobby').addEventListener('click', handleToggleFullscreen);
  $('btnFullscreenStage').addEventListener('click', handleToggleFullscreen);
  $('btnFullscreenFinished').addEventListener('click', handleToggleFullscreen);
  $('btnKeepAwakeStage').addEventListener('click', handleToggleKeepAwake);

  fullscreen.syncUI();
  updateKeepAwakeUI(keepAwake.getStatus());

  $('btnScoreboard').addEventListener('click', () => $('scoreboardModal').classList.remove('hidden'));
  $('btnCloseScoreboard').addEventListener('click', () => $('scoreboardModal').classList.add('hidden'));
  $('scoreboardModal').addEventListener('click', (e) => {
    if (e.target === $('scoreboardModal')) $('scoreboardModal').classList.add('hidden');
  });

  $('btnOpenWords').addEventListener('click', () => $('wordsModal').classList.remove('hidden'));
  $('btnCloseWords').addEventListener('click', () => $('wordsModal').classList.add('hidden'));
  $('wordsModal').addEventListener('click', (e) => {
    if (e.target === $('wordsModal')) $('wordsModal').classList.add('hidden');
  });

  $('customWordForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const word = $('customWordInput').value.trim();
    const difficulty = $('customWordDiff').value;
    if (!word) return;
    wsClient.send({ type: 'add_custom_word', word, difficulty });
    $('customWordInput').value = '';
  });

  loadServerInfo();
})();
