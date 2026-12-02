(function () {
  'use strict';
  var relay = document.getElementById('relayUrlInput');
  var lan = document.getElementById('lanUrlInput');
  var status = document.getElementById('gateStatus');
  var modeSwitch = document.getElementById('gateModeSwitch');
  var menu = document.getElementById('gateMenu');
  var cloudSetup = document.getElementById('cloudSetup');
  var lanSetup = document.getElementById('lanSetup');
  var localMode = /(?:^|[?&])modo=local(?:&|$)/.test(window.location.search);
  var request = null;

  function load(key) { try { return localStorage.getItem(key) || ''; } catch (e) { return ''; } }
  function save(key, value) { try { localStorage.setItem(key, value); } catch (e) {} }
  relay.value = load('rabisca_tv_relay_url') || 'https://tv.jogos.danipaises.com.br';
  if (relay.value === 'https://jogos-tv.danipaises.workers.dev') relay.value = 'https://tv.jogos.danipaises.com.br';
  lan.value = load('rabisca_tv_lan_url');

  function normalize(value, scheme) {
    value = value.trim().replace(/\/+$/, '');
    if (value && !/^https?:\/\//i.test(value)) value = scheme + value;
    return value;
  }

  function navigate(base, code) {
    window.location.replace('tv.html?relay=' + encodeURIComponent(base) +
      (code ? '&sala=' + encodeURIComponent(code) + '&modo=celular' : '') + '&tv=1');
  }

  function createOnlineRoom() {
    if (request) return;
    var base = normalize(relay.value, 'https://');
    if (!base) { status.textContent = 'Informe o endereço do servidor online.'; relay.focus(); return; }
    save('rabisca_tv_relay_url', base);
    status.textContent = 'Criando sala online…';
    if (cloudSetup.contains(document.activeElement)) modeSwitch.focus();
    cloudSetup.hidden = true;
    var xhr = new XMLHttpRequest();
    request = xhr;
    function fail(message) {
      request = null;
      status.textContent = message;
      cloudSetup.hidden = false;
    }
    try {
      xhr.open('POST', base + '/api/room?mode=phone-host', true);
      xhr.timeout = 10000;
      xhr.onload = function () {
        var data;
        try { data = JSON.parse(xhr.responseText); } catch (e) {}
        if (xhr.status < 200 || xhr.status >= 300) {
          fail(data && data.error || 'O servidor respondeu com erro ' + xhr.status + '.'); return;
        }
        if (!data || !data.code || data.phoneHost !== true) {
          fail('O servidor ainda não aceita salas pelo celular.'); return;
        }
        navigate(base, data.code);
      };
      xhr.onerror = function () { fail('Não foi possível acessar o servidor online.'); };
      xhr.ontimeout = function () { fail('A conexão demorou demais.'); };
      xhr.send();
    } catch (e) { fail('Não foi possível acessar o servidor online.'); }
  }

  cloudSetup.addEventListener('submit', function (event) {
    event.preventDefault();
    createOnlineRoom();
  });
  lanSetup.addEventListener('submit', function (event) {
    event.preventDefault();
    var base = normalize(lan.value, 'http://');
    if (!base) { status.textContent = 'Digite o endereço do servidor local primeiro.'; lan.focus(); return; }
    save('rabisca_tv_lan_url', base);
    navigate(base, '');
  });

  document.addEventListener('keydown', function (event) {
    var key = event.keyCode;
    var active = document.activeElement;
    if (key === 10009 || key === 27) {
      if (active.tagName === 'INPUT') return;
      event.preventDefault();
      window.location.replace(localMode ? 'rabisca.html' : 'index.html');
      return;
    }
    if (key === 13 && active.tagName === 'A') {
      event.preventDefault();
      active.click();
      return;
    }
    if ((key === 37 || key === 39) && (active === menu || active === modeSwitch)) {
      event.preventDefault();
      (key === 37 ? menu : modeSwitch).focus();
      return;
    }
    if (key !== 38 && key !== 40) return;
    var form = localMode ? lanSetup : cloudSetup;
    var controls = [modeSwitch];
    if (!form.hidden) {
      controls.push(form.querySelector('input'), form.querySelector('button'));
    }
    var index = active === menu ? 0 : controls.indexOf(active);
    var next = Math.max(0, Math.min(controls.length - 1, index + (key === 38 ? -1 : 1)));
    event.preventDefault();
    controls[next].focus();
  });

  if (localMode) {
    modeSwitch.href = 'rabisca.html';
    modeSwitch.textContent = 'Versão online';
    status.textContent = 'Digite o endereço do servidor do jogo na mesma rede Wi-Fi.';
    lanSetup.hidden = false;
    lan.focus();
  } else {
    modeSwitch.focus();
    createOnlineRoom();
  }
})();
