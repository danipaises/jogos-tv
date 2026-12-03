(function () {
  'use strict';
  const el = id => document.getElementById(id);
  const status = el('controlStatus');
  const code = (new URLSearchParams(location.search).get('s') || '').toUpperCase();
  const codePattern = /^[A-HJ-NP-Z2-9]{4}$/;
  const controls = el('controlPad');
  const pressed = new Map();
  const joystick = el('joystick');
  const knob = joystick.querySelector('.stick-knob');
  const gameNames = { kart: 'Countryballs World Kart', fighter: 'Americas Fighter', memoria: 'Memória Relâmpago' };
  let arcadeGame = '';
  let stickPointer = null;
  let stickKeys = [];
  let steer = 0;
  let sentSteer = 0;
  const keyCodes = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'ok', Escape: 'back', r: 'red', g: 'green', y: 'yellow', b: 'blue' };
  let socket;
  let retry;
  let attempt = 0;
  let lastSent = '';
  let token = '';
  let hasPaired = false;

  function createToken() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), value => ('0' + value.toString(16)).slice(-2)).join('');
  }

  function send(force) {
    const list = Array.from(new Set([...pressed.values(), ...stickKeys]));
    const signature = list.join(',');
    if ((!force && signature === lastSent && steer === sentSteer) || !socket || socket.readyState !== WebSocket.OPEN) return;
    lastSent = signature;
    sentSteer = steer;
    socket.send(JSON.stringify({ type: 'input', buttons: list, steer }));
    document.querySelectorAll('[data-key]').forEach(button => button.classList.toggle('pressed', list.includes(button.dataset.key)));
  }

  function resetStick() {
    stickPointer = null;
    stickKeys = [];
    steer = 0;
    joystick.classList.remove('active');
    knob.style.removeProperty('transform');
  }

  function releaseAll(transmit = true) {
    pressed.clear();
    resetStick();
    if (transmit === true) send(true);
  }

  function setButton(pointer, action) {
    if (action) pressed.set(pointer, action);
    else pressed.delete(pointer);
    send(false);
  }

  function moveStick(event) {
    if (event.pointerId !== stickPointer) return;
    const rect = joystick.getBoundingClientRect();
    const radius = rect.width * .34;
    const x = (event.clientX - rect.left - rect.width / 2) / radius;
    const y = (event.clientY - rect.top - rect.height / 2) / radius;
    const distance = Math.hypot(x, y);
    const bound = Math.max(1, distance);
    const nx = x / bound;
    const ny = y / bound;
    const tx = nx * radius;
    const ty = ny * radius;
    knob.style.transform = 'translate(-50%, -50%) translate(' + tx + 'px,' + ty + 'px)';
    const horizontal = Math.abs(nx) >= .28;
    const vertical = Math.abs(ny) >= .38;
    stickKeys = [];
    if (horizontal && (arcadeGame === 'fighter' || Math.abs(nx) >= Math.abs(ny))) {
      stickKeys.push(nx < 0 ? 'left' : 'right');
    }
    if (vertical && (arcadeGame === 'fighter' || Math.abs(ny) > Math.abs(nx))) {
      stickKeys.push(ny < 0 ? 'up' : 'down');
    }
    const bend = (Math.abs(nx) - .18) / .82;
    steer = arcadeGame === 'kart' && bend > 0 ? Math.round(Math.sign(nx) * bend * 20) / 20 : 0;
    send(false);
  }

  function showPad(info) {
    arcadeGame = info.game;
    el('controlTitle').textContent = gameNames[arcadeGame] || 'Países Games TV';
    el('joystickSide').hidden = arcadeGame === 'memoria';
    el('joystickLabel').textContent = arcadeGame === 'kart' ? 'Dirigir' : 'Mover · Pular · Defender';
    el('memoryPad').hidden = arcadeGame !== 'memoria';
    el('kartActions').hidden = arcadeGame !== 'kart';
    el('fighterActions').hidden = arcadeGame !== 'fighter';
    controls.hidden = !info.tvReady;
    el('controlPause').hidden = !info.tvReady;
    el('controlPause').lastChild.textContent = arcadeGame === 'memoria' ? ' Voltar' : ' Pausa';
    el('controlRetry').hidden = true;
    status.textContent = info.tvReady ? 'Controle ' + info.player + ' conectado'
      : 'Aguardando a TV. Se você trocou de jogo, escaneie o QR novo.';
  }

  function connect() {
    clearTimeout(retry);
    if (socket && socket.readyState < WebSocket.CLOSING) return;
    attempt++;
    el('controlRetry').hidden = true;
    status.textContent = 'Conectando à TV…';
    const wsBase = location.origin.replace(/^http/, 'ws');
    let current;
    try {
      current = new WebSocket(wsBase + '/api/arcade/' + code + '/ws?role=phone&token=' + token);
    } catch (error) {
      status.textContent = 'Não foi possível abrir a sala.';
      el('controlRetry').hidden = false;
      return;
    }
    socket = current;
    let info;
    current.onmessage = event => {
      if (socket !== current) return;
      const message = JSON.parse(event.data);
      if (message.type === 'ready') {
        attempt = 0;
        hasPaired = true;
        lastSent = '';
        info = message;
        showPad(info);
        send(true);
      } else if (message.type === 'tv' && info) {
        info.tvReady = message.connected;
        if (!message.connected) releaseAll();
        showPad(info);
      }
    };
    current.onclose = () => {
      if (socket !== current) return;
      releaseAll(false);
      document.querySelectorAll('.pressed').forEach(button => button.classList.remove('pressed'));
      controls.hidden = true;
      el('controlPause').hidden = true;
      status.textContent = hasPaired ? 'Controle desconectado.' : 'Sala indisponível ou cheia. Confira o código na TV.';
      if (hasPaired && attempt < 4) retry = setTimeout(connect, 1400);
      else el('controlRetry').hidden = false;
    };
  }

  el('controlJoin').addEventListener('submit', event => {
    event.preventDefault();
    const value = el('codeInput').value.trim().toUpperCase();
    if (codePattern.test(value)) location.search = '?s=' + value;
    else status.textContent = 'Digite as quatro letras ou números que aparecem na TV.';
  });
  el('controlRetry').addEventListener('click', () => { attempt = 0; connect(); });

  if (!codePattern.test(code)) return;
  el('controlJoin').hidden = true;
  el('changeRoom').hidden = false;
  try {
    token = sessionStorage.getItem('pgt-controle-' + code) || createToken();
    sessionStorage.setItem('pgt-controle-' + code, token);
  } catch (error) { token = createToken(); }

  joystick.addEventListener('pointerdown', event => {
    if (stickPointer !== null || event.button !== 0) return;
    event.preventDefault();
    stickPointer = event.pointerId;
    joystick.setPointerCapture(event.pointerId);
    joystick.classList.add('active');
    moveStick(event);
  });
  joystick.addEventListener('pointermove', moveStick);
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(name => {
    joystick.addEventListener(name, event => {
      if (event.pointerId !== stickPointer) return;
      resetStick();
      send(false);
    });
  });

  document.querySelectorAll('[data-key]').forEach(button => {
    button.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      setButton(event.pointerId, button.dataset.key);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(name => {
      button.addEventListener(name, event => setButton(event.pointerId, null));
    });
  });
  window.addEventListener('keydown', event => {
    if (controls.hidden || !keyCodes[event.key]) return;
    event.preventDefault();
    setButton(event.key, keyCodes[event.key]);
  });
  window.addEventListener('keyup', event => setButton(event.key, null));
  window.addEventListener('blur', () => releaseAll());
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
  setInterval(() => { if (pressed.size || stickPointer !== null) send(true); }, 180);
  connect();
})();
