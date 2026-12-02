// Run against "npx wrangler dev" (defaults to port 8787), using Node.js 22+.
import assert from 'node:assert/strict';

const base = process.env.RABISCA_TEST_ORIGIN || 'http://127.0.0.1:8787';
const created = await fetch(base + '/api/room?mode=phone-host', { method: 'POST' });
assert.equal(created.status, 200, await created.clone().text());
const room = await created.json();
assert.equal(room.phoneHost, true);
const stateHttp = async () => {
  const r = await fetch(room.stateUrl);
  assert.equal(r.status, 200, await r.clone().text());
  return (await r.json()).state;
};
assert.deepEqual((await stateHttp()).wordCounts, { facil: 84, medio: 84, dificil: 84 });
const drawerPage = await fetch(room.drawerUrl, { redirect: 'manual' });
assert.equal(drawerPage.status, 200);
assert.match(await drawerPage.text(), /id="phoneHostForm"/);
assert.equal((await fetch(room.qrPngUrl)).headers.get('content-type'), 'image/png');

const sockets = [];
function connect(url) {
  const ws = new WebSocket(url);
  sockets.push(ws);
  const inbox = [];
  ws.addEventListener('message', event => inbox.push(JSON.parse(event.data)));
  ws.addEventListener('error', () => inbox.push({ type: 'socket_error' }));
  const wait = async predicate => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      if (inbox.some(msg => msg.type === 'socket_error')) throw new Error('WebSocket error');
      const index = inbox.findIndex(predicate);
      if (index !== -1) return inbox.splice(index, 1)[0];
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    throw new Error('Timed out waiting for room state');
  };
  return {
    ws, wait,
    state: async predicate => (await wait(msg => msg.state && predicate(msg.state))).state,
    send: msg => ws.send(JSON.stringify(msg)),
  };
}

try {
  const tv = connect(room.wsTvUrl);
  assert.equal((await tv.state(s => s.phase === 'lobby')).secretWord, null);
  const host = connect(room.wsDrawerUrl);
  const guest = connect(room.wsDrawerUrl);
  await Promise.all([host.state(s => s.phoneHost), guest.state(s => s.phoneHost)]);
  const key = 'a'.repeat(32);
  host.send({ type: 'claim_phone_host', key });
  const claimed = await host.state(s => s.isHost);
  assert(!JSON.stringify(claimed).includes(key));
  guest.send({ type: 'claim_phone_host', key: 'b'.repeat(32) });
  assert.equal((await guest.state(s => s.hostJoined)).isHost, false);
  guest.send({ type: 'start_phone_game', names: ['A', 'B'], duration: 45, rounds: 1 });
  await guest.wait(msg => msg.type === 'error');
  assert.equal((await fetch(room.actionUrl, { method: 'POST', body: '{"type":"start_game"}' })).status, 403);
  host.send({ type: 'start_phone_game', names: ['Dani', 'Paulo'], duration: 60, rounds: 3 });
  const playing = await tv.state(s => s.phase === 'choosing');
  assert.deepEqual(playing.players.map(p => p.name), ['Dani', 'Paulo']);
  assert.equal(playing.settings.roundDurationSec, 60);
  assert.equal(playing.settings.roundsPerPlayer, 3);
  host.send({ type: 'choose_difficulty', difficulty: 'facil' });
  assert.notEqual((await host.state(s => s.phase === 'preview')).secretWord, null);
  assert.equal((await guest.state(s => s.phase === 'preview')).secretWord, null);
  assert.equal((await tv.state(s => s.phase === 'preview')).secretWord, null);
  assert.equal((await stateHttp()).secretWord, null);
  host.ws.close();
  const reconnected = connect(room.wsDrawerUrl);
  await reconnected.state(s => s.phase === 'preview');
  reconnected.send({ type: 'claim_phone_host', key });
  assert((await reconnected.state(s => s.isHost)).secretWord);
  reconnected.send({ type: 'begin_drawing' });
  await tv.state(s => s.phase === 'drawing');
  console.log('OK: QR, 252 palavras, administrador, convidados, reconexão e início do desenho.');
} finally {
  for (const ws of sockets) ws.close();
}
