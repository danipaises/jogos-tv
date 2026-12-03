(function () {
  'use strict';

  /**
   * Suporte completo a Smart TVs (Android TV, Google TV, Samsung Tizen TV) e controle remoto D-Pad
   * para a tela /tv do Rabisca Ai!.
   */
  const TV_UA_RE = /Tizen|SmartTV|SMART-TV|Android TV|GoogleTV|BRAVIA|AFT|MIBOX|SHIELD|Web0S|NetCast/i;

  function isTVEnvironment() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('tv') === '1' || params.get('tv') === 'true') return true;
    return TV_UA_RE.test(navigator.userAgent || '');
  }

  function getVisibleFocusables() {
    const openModal = document.querySelector('.modal-backdrop:not(.hidden)');
    const scope = openModal || document.querySelector('#tvLobby:not(.hidden), #tvStage:not(.hidden), #tvFinished:not(.hidden)') || document.body;
    const nodes = Array.from(
      scope.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), summary')
    );
    return nodes.filter((el) => {
      if (el.closest('.hidden')) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
  }

  function centerOf(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  function findSpatialNeighbor(current, items, dir) {
    const cur = centerOf(current);
    let best = null;
    let bestScore = Infinity;

    for (const el of items) {
      if (el === current) continue;
      const pt = centerOf(el);
      const dx = pt.x - cur.x;
      const dy = pt.y - cur.y;

      if (dir === 'right' && dx <= 12) continue;
      if (dir === 'left' && dx >= -12) continue;
      if (dir === 'down' && dy <= 12) continue;
      if (dir === 'up' && dy >= -12) continue;

      const primary = dir === 'left' || dir === 'right' ? Math.abs(dx) : Math.abs(dy);
      const secondary = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx);
      const score = primary + secondary * 2.2;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }
    return best;
  }

  function focusElement(el) {
    if (!el) return;
    document.querySelectorAll('.tv-focus').forEach((node) => node.classList.remove('tv-focus'));
    el.classList.add('tv-focus');
    el.focus({ preventScroll: false });
    try {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } catch (error) {
      // Ambientes antigos podem ignorar options
    }
  }

  function initTVRemote() {
    if (isTVEnvironment()) {
      document.body.classList.add('tv-mode');
    }

    // Registra teclas especiais do controle remoto Samsung Tizen quando disponivel
    try {
      if (window.tizen && window.tizen.tvinputdevice) {
        for (const key of ['MediaPlay', 'MediaPause', 'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue']) {
          window.tizen.tvinputdevice.registerKey(key);
        }
      }
    } catch (error) {
      // Ignora fora do runtime Tizen
    }

    document.addEventListener('keydown', (e) => {
      const keyCode = e.keyCode;
      const active = document.activeElement;
      const arrowKey = { 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown' };
      const key = arrowKey[keyCode] || e.key;
      const dirMap = {
        ArrowUp: 'up',
        ArrowDown: 'down',
        ArrowLeft: 'left',
        ArrowRight: 'right',
      };

      if (dirMap[key]) {
        document.body.classList.add('tv-mode');
        const items = getVisibleFocusables();
        if (!items.length) return;

        // Nao sequestra seta esquerda/direita dentro de <input type="text">
        if (active && active.tagName === 'INPUT' && (key === 'ArrowLeft' || key === 'ArrowRight')) {
          return;
        }

        e.preventDefault();
        if (!active || !items.includes(active)) {
          const preferred = document.getElementById('btnStartGame');
          focusElement(preferred && items.includes(preferred) ? preferred : items[0]);
          return;
        }
        const next = findSpatialNeighbor(active, items, dirMap[key]);
        if (next) {
          focusElement(next);
        } else {
          const idx = items.indexOf(active);
          const step = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1;
          focusElement(items[(idx + step + items.length) % items.length]);
        }
        return;
      }

      if (key === 'Enter' || keyCode === 13) {
        if (active && (active.tagName === 'BUTTON' || active.tagName === 'A')) {
          e.preventDefault();
          active.click();
        }
        return;
      }

      // Tecla Voltar / Return (Samsung 10009, Android TV Back = Escape / Backspace)
      if (key === 'Escape' || key === 'GoBack' || keyCode === 10009 || (key === 'Backspace' && (!active || active.tagName !== 'INPUT'))) {
        const openModal = document.querySelector('.modal-backdrop:not(.hidden)');
        if (openModal) {
          e.preventDefault();
          openModal.classList.add('hidden');
          return;
        }
        const gamesMenu = document.getElementById('tvGamesMenu');
        if (gamesMenu) {
          e.preventDefault();
          gamesMenu.click();
          return;
        }
        const finished = document.getElementById('tvFinished');
        if (finished && !finished.classList.contains('hidden')) {
          e.preventDefault();
          const back = document.getElementById('btnBackLobby');
          if (back) back.click();
        }
      }
    });
  }

  window.TVRemoteHelper = { initTVRemote, isTVEnvironment };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initTVRemote);
  } else {
    initTVRemote();
  }
})();
