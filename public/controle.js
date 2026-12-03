(function () {
  'use strict';
  const el = id => document.getElementById(id);
  const status = el('controlStatus');
  const code = (new URLSearchParams(location.search).get('s') || '').toUpperCase();
  const codePattern = /^[A-HJ-NP-Z2-9]{4}$/;
  const controls = el('controlPad');
  const pressed = new Map();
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
    const list = Array.from(new Set(pressed.values()));
    const signature = list.join(',');
    if ((!force && signature === lastSent) || !socket || socket.readyState !== WebSocket.OPEN) return;
    lastSent = signature;
    socket.send(JSON.stringify({ type: 'input', buttons: list }));
    controls.querySelectorAll('button').forEach(button => button.classList.toggle('pressed', list.includes(button.dataset.key)));
  }

  function releaseAll() {
    pressed.clear();
    send(true);
  }

  function setButton(pointer, action) {
    if (action) pressed.set(pointer, action);
    else pressed.delete(pointer);
    send(false);
  }

  function showPad(info) {
    const kart = info.game === 'kart';
    const fighter = info.game === 'fighter';
    ['red', 'green', 'yellow'].forEach(key => { controls.querySelector('[data-key="' + key + '"]').hidden = !fighter; });
    const blue = controls.querySelector('[data-key="blue"]');
    blue.textContent = kart ? 'Drift' : 'Forte';
    blue.hidden = !kart && !fighter;
    controls.hidden = !info.tvReady;
    el('controlHint').hidden = !info.tvReady;
    el('controlRetry').hidden = true;
    status.textContent = info.tvReady ? ({ kart: 'Countryballs World Kart', fighter: 'Americas Fighter', memoria: 'Memória Relâmpago' }[info.game] || 'Países Games TV') + ' · Controle ' + info.player : 'Aguardando a TV. Se você trocou de jogo, escaneie o QR novo.';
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
      pressed.clear();
      controls.querySelectorAll('.pressed').forEach(button => button.classList.remove('pressed'));
      controls.hidden = true;
      el('controlHint').hidden = true;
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

  controls.addEventListener('pointerdown', event => {
    const button = event.target.closest('[data-key]');
    if (!button) return;
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    setButton(event.pointerId, button.dataset.key);
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(name => {
    controls.addEventListener(name, event => setButton(event.pointerId, null));
  });
  window.addEventListener('keydown', event => {
    if (controls.hidden || !keyCodes[event.key]) return;
    event.preventDefault();
    setButton(event.key, keyCodes[event.key]);
  });
  window.addEventListener('keyup', event => setButton(event.key, null));
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
  setInterval(() => { if (pressed.size) send(true); }, 180);
  connect();
})();
