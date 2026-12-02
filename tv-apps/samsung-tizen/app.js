(function () {
  'use strict';
  var relay = document.getElementById('relayUrlInput');
  var lan = document.getElementById('lanUrlInput');
  var status = document.getElementById('gateStatus');
  var cloudButton = document.getElementById('btnStartCloud');
  var lanButton = document.getElementById('btnStartLan');
  var controls = [cloudButton, lanButton, relay, lan];
  var index = 0;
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
    window.location.href = 'tv.html?relay=' + encodeURIComponent(base) + (code ? '&sala=' + encodeURIComponent(code) + '&modo=celular' : '') + '&tv=1';
  }
  cloudButton.addEventListener('click', function () {
    var base = normalize(relay.value, 'https://');
    if (!base) { status.textContent = 'Informe o endereço do servidor online.'; relay.focus(); return; }
    save('rabisca_tv_relay_url', base);
    status.textContent = 'Criando sala em ' + base + '...';
    cloudButton.disabled = true;
    var xhr = new XMLHttpRequest();
    function fail(message) { status.textContent = message; cloudButton.disabled = false; cloudButton.focus(); }
    xhr.open('POST', base + '/api/room?mode=phone-host', true);
    xhr.timeout = 10000;
    xhr.onload = function () {
      var data;
      try { data = JSON.parse(xhr.responseText); } catch (e) {}
      if (xhr.status < 200 || xhr.status >= 300) {
        fail(data && data.error || 'O servidor respondeu com erro ' + xhr.status + '.'); return;
      }
      if (!data || !data.code || data.phoneHost !== true) {
        fail('O servidor ainda precisa da atualização para criar salas pelo celular.'); return;
      }
      navigate(base, data.code);
    };
    xhr.onerror = function () { fail('Não foi possível acessar o servidor.'); };
    xhr.ontimeout = function () { fail('A conexão demorou demais.'); };
    try { xhr.send(); } catch (e) { fail('Não foi possível acessar o servidor.'); }
  });
  lanButton.addEventListener('click', function () {
    var base = normalize(lan.value, 'http://');
    if (!base) { status.textContent = 'Digite o endereço do servidor local primeiro.'; lan.focus(); return; }
    save('rabisca_tv_lan_url', base);
    status.textContent = 'Conectando em ' + base + '...';
    navigate(base, '');
  });
  function focus(i) { index = i; controls[index].focus(); }
  controls.forEach(function (el, i) { el.addEventListener('focus', function () { index = i; }); });
  document.addEventListener('keydown', function (event) {
    var key = event.keyCode;
    if (key === 10009 || key === 27) {
      try { if (window.tizen) window.tizen.application.getCurrentApplication().exit(); } catch (e) {}
      return;
    }
    // Preserve cursor and native TV keyboard behavior when editing an address.
    if (document.activeElement.tagName === 'INPUT' && (key === 37 || key === 39)) return;
    var next = index;
    if (key === 37) next = index % 2 ? index - 1 : index;
    else if (key === 39) next = index % 2 ? index : index + 1;
    else if (key === 38) next = index >= 2 ? index - 2 : index;
    else if (key === 40) next = index < 2 ? index + 2 : index;
    else return;
    event.preventDefault(); focus(next);
  });
  focus(0);
})();
