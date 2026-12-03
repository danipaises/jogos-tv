(function () {
  'use strict';
  const defaultServer = 'https://tv.jogos.danipaises.com.br';
  const buttonKeys = {
    up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
    ok: 'Enter', back: 'Escape', red: 'Red', green: 'Green', yellow: 'Yellow', blue: 'Blue'
  };

  function serverOrigin() {
    const relay = new URLSearchParams(location.search).get('relay');
    try {
      const url = new URL(relay || defaultServer);
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.origin;
    } catch (error) {}
    return defaultServer;
  }

  function openRoom(game, callbacks, options = {}) {
    const base = serverOrigin();
    const section = document.createElement('section');
    section.className = 'arcade-pair';
    section.setAttribute('aria-label', 'Parear controle');
    section.innerHTML =
      '<div><h1>Conecte o celular</h1><strong hidden></strong><p role="status">Criando sala…</p>' +
      '<p class="join-url" hidden></p><a href="index.html?jogo=' + game + '">← Jogos</a>' +
      '<button type="button" class="pair-retry" hidden>Nova sala</button>' +
      '<button type="button" class="pair-done" hidden>Continuar</button>' +
      (options.optional ? '<button type="button" class="pair-cancel">Voltar ao jogo</button>' : '') + '</div>' +
      '<img hidden alt="QR Code para parear o controle">';
    document.body.appendChild(section);
    const code = section.querySelector('strong');
    const qr = section.querySelector('img');
    const status = section.querySelector('[role="status"]');
    const join = section.querySelector('.join-url');
    const retry = section.querySelector('.pair-retry');
    const done = section.querySelector('.pair-done');
    const back = section.querySelector('a');
    const cancel = section.querySelector('.pair-cancel');
    const players = new Set();
    const inputs = new Map();
    let socket;
    let room;
    let retryTimer;
    let loadTimer;
    let failures = 0;
    let previousFocus = document.activeElement;
    let pairingHeld = false;

    function showPairing() {
      if (section.hidden) previousFocus = document.activeElement;
      section.hidden = false;
      (done.hidden ? back : done).focus();
    }

    function update() {
      done.hidden = !players.size;
      if (!room || !socket || socket.readyState !== WebSocket.OPEN) return;
      if (!players.size) {
        status.textContent = 'Escaneie o QR com a câmera do celular.';
        if (!options.optional) showPairing();
      } else {
        status.textContent = players.size === 1 ? '1 controle conectado. Aperte OK no celular para jogar.'
          : '2 controles conectados. Aperte OK no primeiro celular para jogar.';
        if (!section.hidden && document.activeElement === back) done.focus();
      }
    }

    function dismiss() {
      if (!players.size && !options.optional) return;
      section.hidden = true;
      (previousFocus && !section.contains(previousFocus) ? previousFocus : document.body).focus();
    }

    function apply(player, buttons, steer = 0) {
      const last = inputs.get(player);
      const before = last ? last.buttons : [];
      inputs.set(player, { buttons, steer, time: Date.now() });
      if (typeof callbacks.onInput === 'function') callbacks.onInput(player, buttons, before, !section.hidden, steer);
      if (player !== 1) return;
      if (section.hidden) {
        for (const key of before) if (!buttons.includes(key)) emit('keyup', key);
        if (pairingHeld) {
          if (!buttons.includes('ok')) pairingHeld = false;
          return;
        }
        for (const key of buttons) if (!before.includes(key)) emit('keydown', key);
      } else if (buttons.includes('ok') && !before.includes('ok')) {
        pairingHeld = true;
        dismiss();
      }
    }

    function emit(type, button) {
      const key = buttonKeys[button];
      if (key) document.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }));
    }

    function clear(player) {
      apply(player, []);
      inputs.delete(player);
    }

    function connect() {
      const current = new WebSocket(base.replace(/^http/, 'ws') + '/api/arcade/' + room.code + '/ws?role=tv&token=' + room.tvToken);
      socket = current;
      status.textContent = 'Conectando à sala…';
      retry.hidden = true;
      loadTimer = setTimeout(() => { if (current.readyState === WebSocket.CONNECTING) current.close(); }, 6000);
      current.onmessage = event => {
        if (socket !== current) return;
        const message = JSON.parse(event.data);
        if (message.type === 'ready') {
          failures = 0;
          clearTimeout(loadTimer);
          update();
        } else if (message.type === 'player') {
          if (message.connected) players.add(message.player);
          else {
            players.delete(message.player);
            clear(message.player);
          }
          if (typeof callbacks.onPlayer === 'function') callbacks.onPlayer(message.player, message.connected);
          update();
        } else if (message.type === 'input' && players.has(message.player)) {
          apply(message.player, message.buttons, message.steer);
        }
      };
      current.onclose = () => {
        if (socket !== current) return;
        clearTimeout(loadTimer);
        players.forEach(player => {
          clear(player);
          if (typeof callbacks.onPlayer === 'function') callbacks.onPlayer(player, false);
        });
        players.clear();
        if (!options.optional) showPairing();
        done.hidden = true;
        if (++failures <= 2) {
          status.textContent = 'Reconectando à sala…';
          retryTimer = setTimeout(connect, 1400);
        } else {
          status.textContent = 'A sala desconectou. Crie um novo código.';
          retry.hidden = false;
          retry.focus();
        }
      };
    }

    function create() {
      clearTimeout(retryTimer);
      clearTimeout(loadTimer);
      if (socket) {
        socket.onclose = null;
        socket.close();
      }
      players.forEach(clear);
      players.clear();
      code.hidden = qr.hidden = join.hidden = retry.hidden = done.hidden = true;
      failures = 0;
      status.textContent = 'Criando sala…';
      const request = new XMLHttpRequest();
      request.open('POST', base + '/api/arcade/room?game=' + game, true);
      request.timeout = 9000;
      const error = () => {
        status.textContent = 'O servidor de controle não respondeu. Tente criar a sala novamente.';
        retry.hidden = false;
        retry.focus();
      };
      request.onerror = request.ontimeout = error;
      request.onload = () => {
        try {
          room = JSON.parse(request.responseText);
          if (request.status !== 200 || !room.ok) throw new Error('Servidor indisponível');
          code.textContent = 'SALA ' + room.code;
          join.textContent = 'Entrada manual — ' + base.replace(/^https?:\/\//, '') + '/controle.html';
          qr.src = window.paisesQRImage(room.joinUrl);
          code.hidden = join.hidden = qr.hidden = false;
          connect();
        } catch (failure) { error(); }
      };
      request.send(null);
    }

    section.addEventListener('click', event => {
      if (event.target === done || event.target === cancel) dismiss();
      if (event.target === retry) create();
    });
    window.addEventListener('keydown', event => {
      if (section.hidden) return;
      if (ArcadeNav.key(event) === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (players.size || options.optional) dismiss();
        else back.click();
        return;
      }
      ArcadeNav.handle(event, ArcadeNav.visible(section));
    }, true);

    setInterval(() => {
      const now = Date.now();
      inputs.forEach((entry, player) => {
        if ((entry.buttons.length || entry.steer) && now - entry.time > 650) clear(player);
      });
    }, 120);
    showPairing();
    create();
    return { show: showPairing, playerCount: () => players.size };
  }

  window.ArcadeRoomTV = { open: openRoom };
})();
