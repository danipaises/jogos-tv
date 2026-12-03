(function () {
  'use strict';
  document.body.classList.add('tv-fighter');
  $('entryStart').click();
  $('start').focus();

  const overlayPanel = $('overlay');
  const help = $('fighterTVHelp');
  const remote = {
    ArrowLeft: ['left'], ArrowRight: ['right'], ArrowUp: ['jump', 'up'], ArrowDown: ['block', 'down'],
    Enter: ['smashAttack'], Red: ['grab'], Green: ['special'], Yellow: ['ultimate'], Blue: ['heavy']
  };
  const colors = { 403: 'Red', 404: 'Green', 405: 'Yellow', 406: 'Blue' };
  const readKey = event => colors[event.keyCode] || ArcadeNav.key(event);
  const updateOverlay = () => {
    const isOpen = !overlayPanel.classList.contains('hidden');
    help.textContent = isOpen ? '↑ ↓ Navegar   ·   ← → Alterar opções   ·   OK Confirmar   ·   Forte Conectar outro celular'
      : '← → Mover   ·   ↑ Pular   ·   ↓ Defender   ·   OK Atacar   ·   Agarrar / Especial / Final / Forte   ·   Voltar Pausar';
    if (isOpen && !overlayPanel.contains(document.activeElement)) $('start').focus();
    if (!isOpen && overlayPanel.contains(document.activeElement)) document.activeElement.blur();
  };
  new MutationObserver(updateOverlay).observe(overlayPanel, { attributes: true, attributeFilter: ['class'] });
  updateOverlay();

  function setAction(actions, pressed) {
    for (const action of actions) {
      keys[action] = pressed;
      keyboard1[action] = pressed;
    }
  }

  function keydown(event) {
    const key = readKey(event);
    if (key === 'Escape') {
      if (!event.repeat) {
        if (state === 'menu') location.href = 'index.html?jogo=fighter';
        else if (state === 'paused' || state === 'result') {
          menu();
          $('start').focus();
        } else pause();
      }
    } else if (!overlayPanel.classList.contains('hidden')) {
      if (key === 'Blue' && state === 'menu') {
        pairing.show();
        event.stopImmediatePropagation();
        event.preventDefault();
      } else ArcadeNav.handle(event, ArcadeNav.visible(overlayPanel));
      return;
    } else if (state === 'travel' && key === 'Enter') {
      if (!event.repeat) finishTravel();
    } else if (remote[key]) {
      setAction(remote[key], true);
    } else return;
    event.stopImmediatePropagation();
    event.preventDefault();
  }

  const secondActions = {
    up: ['jump', 'up'], down: ['block', 'down'], left: ['left'], right: ['right'],
    ok: ['smashAttack'], red: ['grab'], green: ['special'], yellow: ['ultimate'], blue: ['heavy']
  };
  const pairing = ArcadeRoomTV.open('fighter', {
    onInput(player, buttons, before, isPairing) {
      if (player !== 2) return;
      for (const key of Object.keys(secondActions)) {
        for (const action of secondActions[key]) keyboard2[action] = !isPairing && buttons.includes(key);
      }
    },
    onPlayer(player, connected) {
      if (connected && player === 2) {
        $('source1').value = 'keyboard1';
        $('source2').value = 'keyboard2';
      }
      if (!connected && (player === 1 || mode === 'multiplayer')) pause();
    }
  });

  window.addEventListener('keydown', keydown, true);
  window.addEventListener('keyup', event => {
    const actions = remote[readKey(event)];
    if (actions) setAction(actions, false);
  }, true);

  try {
    if (window.tizen) ['Red', 'Green', 'Yellow', 'Blue'].forEach(color => {
      window.tizen.tvinputdevice.registerKey('ColorF' + ['Red', 'Green', 'Yellow', 'Blue'].indexOf(color) + color);
    });
  } catch (error) {}
})();
