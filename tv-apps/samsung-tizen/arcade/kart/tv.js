import { Race, cupStandings } from './core.js';
import { CHARACTERS, TRACKS, ITEMS } from './data.js';

const el = id => document.getElementById(id);
const canvas = el('circuit');
const ctx = canvas.getContext('2d');
const worldCanvas = el('kartWorld');
const mapHUD = el('kartMap');
let world;
let worldActive = false;
let worldUnavailable = false;
let lastMapFrame = 0;
let remoteSteer = 0;
const mapCanvas = document.createElement('canvas');
const map = mapCanvas.getContext('2d');
const keys = new Set();
const view = { left: 0, top: 0, scale: 1 };
let race;
let phase = 'menu';
let course = 0;
let settings;
let results = [];
let itemPressed = false;
let last = 0;
let elapsed = 0;
let camera = 0;

function rgb(color) {
  return '#' + color.toString(16).padStart(6, '0');
}

function circuitLine(track) {
  map.beginPath();
  track.samples.forEach((point, index) => {
    if (index === 0) map.moveTo(point.x, -point.z);
    else map.lineTo(point.x, -point.z);
  });
  map.closePath();
}

function prepareMap(track) {
  const xs = track.samples.map(point => point.x);
  const ys = track.samples.map(point => -point.z);
  view.left = Math.min(...xs) - 32;
  view.top = Math.min(...ys) - 32;
  view.scale = 3;
  mapCanvas.width = Math.ceil((Math.max(...xs) + 32 - view.left) * view.scale);
  mapCanvas.height = Math.ceil((Math.max(...ys) + 32 - view.top) * view.scale);
  map.setTransform(view.scale, 0, 0, view.scale, -view.left * view.scale, -view.top * view.scale);
  map.fillStyle = rgb(track.def.ground);
  map.fillRect(view.left, view.top, mapCanvas.width / view.scale, mapCanvas.height / view.scale);
  map.lineJoin = 'round';
  map.lineCap = 'round';
  track.shortcuts.forEach(path => {
    map.beginPath();
    map.moveTo(path.a.x, -path.a.z);
    map.lineTo(path.b.x, -path.b.z);
    map.lineWidth = path.width * 2;
    map.strokeStyle = '#a99161';
    map.stroke();
  });

  circuitLine(track);
  map.lineWidth = track.width + 4;
  map.strokeStyle = '#102731';
  map.stroke();
  map.lineWidth = track.width + 2;
  map.strokeStyle = '#f0dfaf';
  map.stroke();
  map.lineWidth = track.width;
  map.strokeStyle = rgb(track.def.road);
  map.stroke();
  map.setLineDash([2, 4]);
  map.lineWidth = .25;
  map.strokeStyle = '#e7e5d5';
  map.stroke();
  map.setLineDash([]);

  track.boosts.forEach(distance => stripe(track.at(distance), '#80f6c5', 2.9, 8));
  track.ramps.forEach(distance => stripe(track.at(distance), '#fbb46d', 3.2, 8));
  const start = track.at(0);
  map.save();
  map.translate(start.x, -start.z);
  map.rotate(start.angle);
  const tile = track.width / 10;
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 10; col++) {
      map.fillStyle = (row + col) % 2 ? '#1d2835' : '#fcf8e6';
      map.fillRect(tile * (col - 5), tile * (row - 1), tile, tile);
    }
  }
  map.restore();
}

function stripe(point, color, height, width) {
  map.save();
  map.translate(point.x, -point.z);
  map.rotate(point.angle);
  map.fillStyle = color;
  map.fillRect(-width / 2, -height / 2, width, height);
  map.restore();
}

function dot(point, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(point.x, -point.z, radius, 0, Math.PI * 2);
  ctx.fill();
}

function drawKart(pilot) {
  const country = CHARACTERS[pilot.char];
  ctx.save();
  ctx.translate(pilot.x, -pilot.z);
  ctx.rotate(pilot.angle);
  ctx.fillStyle = '#172130';
  ctx.fillRect(-1.52, -1.95, .58, 3.75);
  ctx.fillRect(.94, -1.95, .58, 3.75);
  ctx.fillStyle = rgb(country.color);
  ctx.fillRect(-1.1, -2.2, 2.2, 4.1);
  ctx.fillStyle = rgb(country.accent);
  ctx.fillRect(-1.1, -2.2, 2.2, .55);
  dot({ x: 0, z: 0 }, .91, rgb(country.accent));
  dot({ x: 0, z: .28 }, .68, rgb(country.color));
  ctx.fillStyle = '#e5f2ff';
  ctx.fillRect(-.7, .85, .55, .26);
  ctx.fillRect(.15, .85, .55, .26);
  if (pilot.id === 0) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = .22;
    ctx.strokeRect(-1.3, -2.4, 2.6, 4.5);
  }
  ctx.restore();
}

function drawRace(follow) {
  const player = race.racers[0];
  ctx.fillStyle = rgb(race.track.def.ground);
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (!follow) {
    const factor = Math.min(445 / mapCanvas.width, 455 / mapCanvas.height);
    ctx.drawImage(mapCanvas, 711 - mapCanvas.width * factor / 2, 245 - mapCanvas.height * factor / 2,
      mapCanvas.width * factor, mapCanvas.height * factor);
    return;
  }

  let turn = player.angle - camera;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  camera += turn * .19;
  ctx.save();
  ctx.translate(480, 335);
  ctx.rotate(-camera);
  ctx.scale(7.4, 7.4);
  ctx.translate(-player.x, player.z);
  ctx.drawImage(mapCanvas, view.left, view.top, mapCanvas.width / view.scale, mapCanvas.height / view.scale);
  race.coins.forEach(coin => { if (coin.cooldown <= 0) dot(coin, .9, '#ffd65b'); });
  race.boxes.forEach(box => { if (box.cooldown <= 0) dot(box, 1.4, '#82dcff'); });
  race.obstacles.forEach(obstacle => dot(obstacle, 1.6, '#ff6e80'));
  race.traps.forEach(trap => dot(trap, 1.2, '#ffdc6b'));
  race.projectiles.forEach(projectile => dot(projectile, .9, '#ff7357'));
  race.racers.forEach(drawKart);
  ctx.restore();

  const factor = Math.min(126 / mapCanvas.width, 111 / mapCanvas.height);
  ctx.fillStyle = '#102238';
  ctx.fillRect(795, 355, 137, 124);
  ctx.drawImage(mapCanvas, 800, 360, mapCanvas.width * factor, mapCanvas.height * factor);
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(800 + (player.x - view.left) * view.scale * factor, 360 + (-player.z - view.top) * view.scale * factor, 3, 0, Math.PI * 2);
  ctx.fill();
}

function options(id, items, label) {
  items.forEach((item, index) => el(id).add(new Option(label(item), String(index))));
}

function preview() {
  const cup = el('format').value === 'cup';
  el('course').disabled = cup;
  course = cup ? 0 : Number(el('course').value);
  race = new Race({ track: course, character: Number(el('pilot').value) });
  prepareMap(race.track);
  el('courseTitle').textContent = cup ? 'Copa Mundial · 4 pistas' : TRACKS[course].city;
  el('courseInfo').textContent = cup ? 'Rio → Paris → Times Square → Roma' : TRACKS[course].desc;
  drawRace(false);
}

function setGraphics(active) {
  worldActive = active;
  worldCanvas.hidden = !active;
  mapHUD.hidden = !active;
  canvas.hidden = active;
  el('graphicsMode').textContent = active ? '3D' : '2D compatível';
}

function graphicsFailed() {
  worldUnavailable = true;
  setGraphics(false);
}

function beginGraphics() {
  if (settings.graphics === '2d' || worldUnavailable || !window.Kart3D) {
    setGraphics(false);
    return;
  }
  try {
    if (!world) world = new window.Kart3D(worldCanvas, { quality: 'low' });
    if (!world.renderer.capabilities.isWebGL2 && !world.renderer.extensions.has('ANGLE_instanced_arrays')) {
      graphicsFailed();
      return;
    }
    world.load(race);
    lastMapFrame = 0;
    setGraphics(true);
  } catch (error) {
    graphicsFailed();
  }
}

function renderCircuit(now, dt) {
  if (worldActive) {
    try {
      world.frame(dt);
      if (now - lastMapFrame > 100) {
        world.minimap(mapHUD);
        lastMapFrame = now;
      }
      return;
    } catch (error) {
      graphicsFailed();
    }
  }
  drawRace(true);
}

worldCanvas.addEventListener('webglcontextlost', event => {
  event.preventDefault();
  graphicsFailed();
});
window.addEventListener('resize', () => { if (worldActive) world.resize(); });

function openMenu() {
  phase = 'menu';
  setGraphics(false);
  keys.clear();
  itemPressed = false;
  el('kartMenu').hidden = false;
  el('kartDialog').hidden = true;
  el('kartHUD').hidden = true;
  el('countdown').textContent = '';
  preview();
  el('pilot').focus();
}

function launch() {
  race = new Race({
    track: course, character: settings.character, difficulty: settings.difficulty,
    mode: settings.mode === 'time' ? 'time' : 'quick', laps: settings.laps, seed: Date.now()
  });
  prepareMap(race.track);
  camera = race.racers[0].angle;
  beginGraphics();
  elapsed = 0;
  keys.clear();
  itemPressed = false;
  phase = 'race';
  el('kartMenu').hidden = true;
  el('kartDialog').hidden = true;
  el('kartHUD').hidden = false;
  document.activeElement.blur();
}

function dialog(title, message, action, callback) {
  keys.clear();
  itemPressed = false;
  el('kartTitle').textContent = title;
  el('kartMessage').textContent = message;
  el('kartRanking').hidden = true;
  el('kartContinue').textContent = action;
  el('kartContinue').onclick = callback;
  el('kartDialog').hidden = false;
  el('kartContinue').focus();
  el('countdown').textContent = '';
}

function time(seconds) {
  const minute = Math.floor(seconds / 60);
  return minute + ':' + (seconds % 60).toFixed(1).padStart(4, '0');
}

function finish() {
  phase = 'finish';
  const player = race.racers[0];
  const cup = settings.mode === 'cup';
  results.push(race.results());
  const hasAnother = cup && course + 1 < TRACKS.length;
  const title = cup && !hasAnother ? 'Resultado da Copa' : 'Bandeirada!';
  const message = (settings.mode === 'time' ? '' : player.rank + 'º lugar · ') + time(player.finishTime);
  dialog(title, message, hasAnother ? 'Próxima pista' : 'Correr de novo', () => {
    if (hasAnother) course++;
    else {
      course = cup ? 0 : Number(el('course').value);
      results = [];
    }
    launch();
  });
  if (cup) {
    const ranking = el('kartRanking');
    ranking.textContent = '';
    cupStandings(results).slice(0, 4).forEach(entry => {
      const row = document.createElement('li');
      row.textContent = CHARACTERS[entry.char].name + ' · ' + entry.points + ' pts';
      ranking.appendChild(row);
    });
    ranking.hidden = false;
  }
}

function pause() {
  if (phase !== 'race') return;
  phase = 'paused';
  dialog('Corrida pausada', 'A corrida continua do mesmo ponto.', 'Continuar', () => {
    phase = 'race';
    el('kartDialog').hidden = true;
    document.activeElement.blur();
  });
}

function frame(now) {
  if (phase === 'race') {
    const dt = Math.min(.05, (now - last) / 1000);
    elapsed += dt;
    while (elapsed >= 1 / 60) {
      const brake = keys.has('ArrowDown');
      race.update(1 / 60, {
        steer: remoteSteer || Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft')),
        throttle: brake ? 0 : 1, brake: brake ? 1 : 0,
        drift: keys.has('Blue') || keys.has(' '), item: itemPressed
      });
      itemPressed = false;
      elapsed -= 1 / 60;
    }
    const player = race.racers[0];
    const item = ITEMS.find(entry => entry.id === player.item);
    el('position').textContent = settings.mode === 'time' ? Math.round(Math.abs(player.speed) * 3.6) + ' km/h' : player.rank + 'º / ' + race.racers.length;
    el('lap').textContent = 'Volta ' + Math.min(player.laps + 1, race.totalLaps) + '/' + race.totalLaps;
    el('clock').textContent = time(race.time);
    el('item').textContent = item ? item.name : 'Sem item';
    el('countdown').textContent = race.phase === 'countdown' ? String(Math.ceil(race.countdown)) : race.time < .6 ? 'VAI!' : '';
    renderCircuit(now, dt);
    if (player.finished) finish();
  }
  last = now;
  requestAnimationFrame(frame);
}

function inputKey(event) { return event.keyCode === 406 ? 'Blue' : ArcadeNav.key(event); }
document.addEventListener('keydown', event => {
  const key = inputKey(event);
  if (key === 'Escape' && !event.repeat) {
    event.preventDefault();
    if (phase === 'race') pause();
    else if (phase === 'paused') el('kartContinue').click();
    else if (phase === 'finish') openMenu();
    else location.href = 'index.html?jogo=kart';
    return;
  }
  if (phase !== 'race') {
    ArcadeNav.handle(event, ArcadeNav.visible(phase === 'menu' ? el('kartMenu') : el('kartDialog')));
    return;
  }
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', 'Blue', ' '].indexOf(key) < 0) return;
  event.preventDefault();
  keys.add(key);
  if (key === 'Enter' && !event.repeat) itemPressed = true;
});
document.addEventListener('keyup', event => keys.delete(inputKey(event)));
window.addEventListener('blur', () => { keys.clear(); pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
try { if (window.tizen) window.tizen.tvinputdevice.registerKey('ColorF2Blue'); } catch (error) {}

el('kartSetup').addEventListener('submit', event => {
  event.preventDefault();
  settings = {
    character: Number(el('pilot').value), difficulty: el('difficulty').value, mode: el('format').value,
    laps: Number(el('laps').value), graphics: el('graphics').value
  };
  results = [];
  launch();
});
el('kartReset').addEventListener('click', openMenu);
options('pilot', CHARACTERS, player => player.name);
options('course', TRACKS, track => track.city);
['pilot', 'format', 'course'].forEach(id => el(id).addEventListener('change', preview));
openMenu();
ArcadeRoomTV.open('kart', {
  onInput(player, buttons, before, pairing, steer) {
    if (player === 1) remoteSteer = pairing ? 0 : steer;
  },
  onPlayer(player, connected) { if (player === 1 && !connected) pause(); }
});
requestAnimationFrame(frame);
