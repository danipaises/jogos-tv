import { GameEngine } from './game-engine.js';
import { dispatchRabiscaMessage } from './rabisca-dispatch.js';
import { renderQRSVG, renderQRPNG } from './qrcode.js';
import { GEO_ART } from './geo-art.js';
export { GeoRoom } from './geo-room.js';
export { CodigoRoom } from './codigo-room.js';
export { ArcadeRoom } from './arcade-room.js';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_IDLE_CONNECTED_MS = 30 * 60 * 1000; // 30 min sem atividade com clientes conectados
const ROOM_IDLE_EMPTY_MS = 10 * 60 * 1000;     // 10 min quando todos desconectaram / sem polling

function randomRoomCode() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  }
  return code;
}

function corsHeaders(extra = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
    ...extra,
  };
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders({ 'Content-Type': 'application/json; charset=utf-8' }),
  });
}

function sanitizeRoomCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

const JOIN_ROOM_HTML = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Entrar na Sala · Rabisca Aí! TV</title>
  <link rel="stylesheet" href="/shared/styles.css" />
  <style>
    body { margin:0; min-height:100dvh; display:flex; align-items:center; justify-content:center; background:#151936; padding:20px; color:#F8FAFC; }
    .join-box { width:100%; max-width:440px; background:#232849; border:2px solid #F59E0B; border-radius:22px; padding:28px; text-align:center; display:flex; flex-direction:column; gap:14px; }
    .join-box input { text-transform:uppercase; text-align:center; font-size:1.5rem; font-weight:900; letter-spacing:0.18em; padding:14px; }
  </style>
</head>
<body>
  <form class="join-box" onsubmit="event.preventDefault(); const c=(document.getElementById('codeInput').value||'').trim().toUpperCase().replace(/[^A-Z0-9]/g,''); if(c) location.href='/desenhar?sala='+encodeURIComponent(c);">
    <h1 style="margin:0;color:#FFDA79;font-size:1.6rem;">🎨 Entrar na Sala da TV</h1>
    <p style="margin:0;color:#CBD5E1;font-size:0.98rem;">Escaneie o QR Code exibido na sua TV ou digite abaixo o código de 4 letras da sala:</p>
    <input id="codeInput" class="input" maxlength="8" placeholder="EX: 5PBM" autocomplete="off" required />
    <button type="submit" class="btn btn-emerald btn-lg">Entrar para Desenhar</button>
    <a href="/" style="color:#94A3B8;font-size:0.9rem;text-decoration:none;">← Voltar para a página inicial</a>
  </form>
</body>
</html>`;

function exportEngineSnapshot(engine, strokeVersion) {
  return {
    strokeVersion,
    players: engine.players,
    _nextPlayerSeq: engine._nextPlayerSeq,
    teamMode: engine.teamMode,
    teamNames: engine.teamNames,
    teamByPlayer: engine.teamByPlayer,
    customWords: engine.customWords,
    phase: engine.phase,
    turnIndex: engine.turnIndex,
    currentRoundNumber: engine.currentRoundNumber,
    totalTurnsPlayed: engine.totalTurnsPlayed,
    currentDifficulty: engine.currentDifficulty,
    currentWord: engine.currentWord,
    wordSwapUsed: engine.wordSwapUsed,
    roundStartedAt: engine.roundStartedAt,
    roundEndsAt: engine.roundEndsAt,
    pausedRemainingMs: engine.pausedRemainingMs,
    strokes: engine.strokes,
    lastResult: engine.lastResult,
    history: engine.history,
    settings: engine.settings,
    usedWords: {
      facil: Array.from(engine.usedWords.facil || []),
      medio: Array.from(engine.usedWords.medio || []),
      dificil: Array.from(engine.usedWords.dificil || []),
    },
  };
}

function importEngineSnapshot(engine, snap) {
  if (!snap || typeof snap !== 'object') return 1;
  engine.players = Array.isArray(snap.players) ? snap.players : engine.players;
  engine._nextPlayerSeq = snap._nextPlayerSeq || engine._nextPlayerSeq;
  engine.teamMode = snap.teamMode || 'individual';
  engine.teamNames = Array.isArray(snap.teamNames) ? snap.teamNames : engine.teamNames;
  engine.teamByPlayer = snap.teamByPlayer || {};
  engine.customWords = snap.customWords || engine.customWords;
  engine.phase = snap.phase || 'lobby';
  engine.turnIndex = snap.turnIndex || 0;
  engine.currentRoundNumber = snap.currentRoundNumber || 1;
  engine.totalTurnsPlayed = snap.totalTurnsPlayed || 0;
  engine.currentDifficulty = snap.currentDifficulty || null;
  engine.currentWord = snap.currentWord || null;
  engine.wordSwapUsed = Boolean(snap.wordSwapUsed);
  engine.roundStartedAt = snap.roundStartedAt || null;
  engine.roundEndsAt = snap.roundEndsAt || null;
  engine.pausedRemainingMs = snap.pausedRemainingMs || null;
  engine.strokes = Array.isArray(snap.strokes) ? snap.strokes : [];
  engine.lastResult = snap.lastResult || null;
  engine.history = Array.isArray(snap.history) ? snap.history : [];
  engine.settings = { ...engine.settings, ...(snap.settings || {}) };
  if (snap.usedWords) {
    engine.usedWords = {
      facil: new Set(snap.usedWords.facil || []),
      medio: new Set(snap.usedWords.medio || []),
      dificil: new Set(snap.usedWords.dificil || []),
    };
  }
  return Number(snap.strokeVersion) || 1;
}

/**
 * Durable Object por sala (Hibernation WebSocket + API HTTP JSON para Roku TV).
 * Compativel com o plano gratuito da Cloudflare (SQLite-backed DO, R$ 0).
 */
export class RabiscaRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.strokeVersion = 1;
    this.lastHttpTvPoll = 0;
    this.lastActivityAt = Date.now();
    this.readyPromise = null;
    this.phoneHost = false;
    this.hostKey = null;
    this.engine = new GameEngine({
      onChange: () => {
        this._broadcastState();
      },
    });
  }

  async _ensureLoaded() {
    if (!this.readyPromise) {
      this.readyPromise = (async () => {
        const snap = await this.ctx.storage.get('snapshot');
        if (snap) {
          this.phoneHost = Boolean(snap.phoneHost);
          this.hostKey = snap.hostKey || null;
          this.strokeVersion = importEngineSnapshot(this.engine, snap);
          if (typeof snap.lastActivityAt === 'number') {
            this.lastActivityAt = snap.lastActivityAt;
          }
        }
        this._checkTimerExpired();
      })();
    }
    await this.readyPromise;
  }

  _touchActivity() {
    this.lastActivityAt = Date.now();
  }

  _nextAlarmTime() {
    const hasClients = this.ctx.getWebSockets().length > 0 || Date.now() - this.lastHttpTvPoll < 60000;
    const idleDeadline = this.lastActivityAt + (hasClients ? ROOM_IDLE_CONNECTED_MS : ROOM_IDLE_EMPTY_MS);
    if (this.engine.phase === 'drawing' && this.engine.roundEndsAt) {
      return Math.min(this.engine.roundEndsAt, idleDeadline);
    }
    return idleDeadline;
  }

  _checkTimerExpired() {
    if (this.engine.phase === 'drawing' && this.engine.roundEndsAt && Date.now() >= this.engine.roundEndsAt) {
      this.engine.handleTimeUp();
      return true;
    }
    return false;
  }

  async _persist(scheduleAlarm = true) {
    const snap = exportEngineSnapshot(this.engine, this.strokeVersion);
    snap.lastActivityAt = this.lastActivityAt;
    snap.phoneHost = this.phoneHost;
    snap.hostKey = this.hostKey;
    await this.ctx.storage.put('snapshot', snap);
    if (scheduleAlarm) {
      await this.ctx.storage.setAlarm(this._nextAlarmTime());
    }
  }

  async _closeIdleRoom() {
    this._broadcastRaw({ type: 'room_closed', reason: 'Sala encerrada automaticamente por inatividade.' });
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.close(1000, 'Idle timeout');
      } catch {
        // Ignora socket ja fechado
      }
    }
    this.engine._resetMatchState();
    this.phoneHost = false;
    this.hostKey = null;
    this.strokeVersion = 1;
    this.lastHttpTvPoll = 0;
    await this.ctx.storage.deleteAll();
  }

  _getCounts() {
    let connectedDrawers = 0;
    let connectedTVs = 0;
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment ? ws.deserializeAttachment() : {};
      if (att && att.role === 'drawer') connectedDrawers++;
      else connectedTVs++;
    }
    if (connectedTVs === 0 && Date.now() - this.lastHttpTvPoll < 10000) {
      connectedTVs = 1;
    }
    return { connectedDrawers, connectedTVs };
  }

  _broadcastRaw(payload, excludeWs = null) {
    const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === excludeWs) continue;
      try {
        ws.send(text);
      } catch {
        // Conexao encerrada sera limpa pelo runtime
      }
    }
  }

  _stateFor(att, counts = this._getCounts()) {
    const isHost = this.phoneHost && Boolean(this.hostKey) && att?.role === 'drawer' && att.key === this.hostKey;
    const isDrawer = att?.role === 'drawer' && (!this.phoneHost || isHost);
    return {
      ...this.engine.getStateForRole(isDrawer ? 'drawer' : 'tv', counts),
      phoneHost: this.phoneHost,
      isHost,
      hostJoined: Boolean(this.hostKey),
    };
  }

  _broadcastState() {
    const counts = this._getCounts();
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(JSON.stringify({ type: 'state', state: this._stateFor(ws.deserializeAttachment(), counts) }));
      } catch {
        // Ignora socket fechado
      }
    }
  }

  async alarm() {
    await this._ensureLoaded();
    const now = Date.now();
    const hasClients = this.ctx.getWebSockets().length > 0 || now - this.lastHttpTvPoll < 60000;
    const idleLimit = hasClients ? ROOM_IDLE_CONNECTED_MS : ROOM_IDLE_EMPTY_MS;
    if (now - this.lastActivityAt >= idleLimit - 1000) {
      await this._closeIdleRoom();
      return;
    }
    if (this._checkTimerExpired()) {
      this._broadcastState();
    }
    await this._persist(true);
  }

  async fetch(request) {
    await this._ensureLoaded();
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (url.pathname === '/__create_phone_room' && request.method === 'POST') {
      if (this.phoneHost || this.ctx.getWebSockets().length || this.lastHttpTvPoll ||
          this.engine.phase !== 'lobby') return jsonResponse({ ok: false }, 409);
      this.phoneHost = true;
      this._touchActivity();
      await this._persist();
      return jsonResponse({ ok: true });
    }

    if (url.pathname.endsWith('/__busy') && request.method === 'GET') {
      const busy =
        this.phoneHost ||
        this.ctx.getWebSockets().length > 0 ||
        this.engine.phase !== 'lobby' ||
        Date.now() - this.lastHttpTvPoll < 60000;
      return jsonResponse({ busy });
    }

    if (url.pathname.endsWith('/ws')) {
      const upgradeHeader = request.headers.get('Upgrade') || '';
      if (upgradeHeader.toLowerCase() !== 'websocket') {
        return new Response('Expected WebSocket', { status: 426 });
      }
      this._touchActivity();
      const role = url.searchParams.get('role') === 'drawer' ? 'drawer' : 'tv';
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server, [role]);
      if (server.serializeAttachment) {
        server.serializeAttachment({ role });
      }

      this._checkTimerExpired();
      await this._persist(true);

      const counts = this._getCounts();
      server.send(
        JSON.stringify({
          type: 'sync',
          state: this._stateFor({ role }, counts),
          strokes: this.engine.strokes,
        })
      );
      this._broadcastState();
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname.endsWith('/state') && request.method === 'GET') {
      this.lastHttpTvPoll = Date.now();
      this._touchActivity();
      this._checkTimerExpired();
      await this.ctx.storage.setAlarm(this._nextAlarmTime());
      const since = Number(url.searchParams.get('sinceVersion'));
      const unchangedStrokes = Number.isFinite(since) && since === this.strokeVersion;
      const counts = this._getCounts();
      return jsonResponse({
        serverNow: Date.now(),
        strokeVersion: this.strokeVersion,
        unchangedStrokes,
        state: this._stateFor(null, counts),
        strokes: unchangedStrokes ? null : this.engine.strokes,
      });
    }

    if (url.pathname.endsWith('/action') && request.method === 'POST') {
      if (this.phoneHost) return jsonResponse({ ok: false, error: 'Use o celular administrador para controlar a partida.' }, 403);
      let msg;
      try {
        msg = await request.json();
      } catch {
        return jsonResponse({ ok: false, error: 'JSON invalido.' }, 400);
      }
      this._touchActivity();
      const result = dispatchRabiscaMessage(this.engine, msg, {
        onStrokeBump: () => {
          this.strokeVersion++;
        },
        onBroadcast: (payload) => this._broadcastRaw(payload),
      });
      await this._persist(true);
      if (!result.ok) {
        return jsonResponse({ ok: false, error: result.error }, 400);
      }
      return jsonResponse({
        ok: true,
        strokeVersion: this.strokeVersion,
        state: this.engine.getStateForRole('tv', this._getCounts()),
      });
    }

    return jsonResponse({ ok: false, error: 'Rota de sala indisponivel.' }, 404);
  }

  async webSocketMessage(ws, raw) {
    await this._ensureLoaded();
    let msg;
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw));
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;
    if (this.phoneHost) {
      const att = ws.deserializeAttachment();
      if (msg.type === 'claim_phone_host') {
        if (att?.role !== 'drawer' || typeof msg.key !== 'string' || !/^[a-f0-9]{32}$/.test(msg.key)) return;
        if (!this.hostKey) this.hostKey = msg.key;
        if (this.hostKey === msg.key) ws.serializeAttachment({ role: 'drawer', key: msg.key });
        this._touchActivity();
        await this._persist();
        this._broadcastState();
        return;
      }
      if (att?.role !== 'drawer' || !this.hostKey || att.key !== this.hostKey) {
        ws.send(JSON.stringify({ type: 'error', message: 'Somente o celular administrador controla a partida.' }));
        return;
      }
      if (msg.type === 'start_phone_game') {
        this._touchActivity();
        const result = this.engine.startPhoneGame(msg);
        if (result.ok) {
          this.strokeVersion++;
          await this._persist();
        } else {
          ws.send(JSON.stringify({ type: 'error', message: result.error }));
        }
        return;
      }
    }

    this._touchActivity();

    dispatchRabiscaMessage(this.engine, msg, {
      excludeSender: null,
      onStrokeBump: () => {
        this.strokeVersion++;
      },
      onError: (message) => {
        try {
          ws.send(JSON.stringify({ type: 'error', message }));
        } catch {
          // Ignora socket fechado
        }
      },
      onBroadcast: (payload) => {
        const sender = msg.type === 'stroke_start' || msg.type === 'stroke_points' ? ws : null;
        this._broadcastRaw(payload, sender);
      },
    });

    await this._persist(msg.type !== 'stroke_points');
  }

  async webSocketClose() {
    await this._ensureLoaded();
    this._broadcastState();
    await this.ctx.storage.setAlarm(this._nextAlarmTime());
  }
}

async function allocateUniqueRoomCode(rooms, origin, phoneHost = false) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomRoomCode();
    const room = rooms.get(rooms.idFromName(code));
    const check = await room.fetch(new Request(
      origin + (phoneHost ? '/__create_phone_room' : '/__busy'),
      { method: phoneHost ? 'POST' : 'GET' }
    ));
    if (phoneHost && check.status === 409) continue;
    if (!check.ok) throw new Error('Não foi possível acessar o serviço de salas.');
    const data = await check.json();
    if (phoneHost ? data.ok === true : data.busy === false) return code;
  }
  throw new Error('Não foi possível reservar um código de sala.');
}

async function createGameRoom(url, rooms, page) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomRoomCode();
    const result = await rooms.getByName(code).fetch(new Request(url.origin + '/init', { method: 'POST' }));
    if (result.status === 409) continue;
    if (!result.ok) break;
    const joinUrl = `${url.origin}/${page}?s=${code}`;
    return jsonResponse({ ok: true, code, joinUrl, qrUrl: `${url.origin}/api/qr.png?url=${encodeURIComponent(joinUrl)}` });
  }
  return jsonResponse({ ok: false, error: 'Não foi possível criar a sala. Tente novamente.' }, 503);
}

async function geoRequest(request, url, rooms) {
  if (!rooms) return jsonResponse({ ok: false, error: 'Serviço do Geo Quiz indisponível.' }, 503);
  if (url.pathname === '/api/geo/room' && request.method === 'POST') {
    return createGameRoom(url, rooms, 'geo.html');
  }
  const route = url.pathname.match(/^\/api\/geo\/([A-HJ-NP-Z2-9]{4})\/(state|action|clue)$/);
  if (!route) return jsonResponse({ ok: false, error: 'Rota do Geo Quiz indisponível.' }, 404);
  const response = await rooms.getByName(route[1]).fetch(request);
  if (route[2] !== 'clue' || !response.ok) return response;

  const { image } = await response.json();
  const [type, code] = image.split('/');
  const svg = GEO_ART[type]?.[code];
  if (!svg) return jsonResponse({ ok: false, error: 'Imagem indisponível.' }, 404);
  return new Response(svg, { headers: corsHeaders({ 'Content-Type': 'image/svg+xml' }) });
}

async function codigoRequest(request, url, rooms) {
  if (!rooms) return jsonResponse({ ok: false, error: 'Serviço do Código da Tripulação indisponível.' }, 503);
  if (url.pathname === '/api/codigo/room' && request.method === 'POST') {
    return createGameRoom(url, rooms, 'codigo.html');
  }
  const route = url.pathname.match(/^\/api\/codigo\/([A-HJ-NP-Z2-9]{4})\/(state|action)$/);
  if (!route) return jsonResponse({ ok: false, error: 'Rota indisponível.' }, 404);
  return rooms.getByName(route[1]).fetch(request);
}

async function arcadeRequest(request, url, rooms) {
  if (!rooms) return jsonResponse({ ok: false, error: 'Controle remoto indisponível.' }, 503);
  if (url.pathname === '/api/arcade/room' && request.method === 'POST') {
    const game = url.searchParams.get('game');
    if (!['kart', 'fighter', 'memoria'].includes(game)) return jsonResponse({ ok: false, error: 'Jogo inválido.' }, 400);
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = randomRoomCode();
      const init = new URL('/init', url.origin);
      init.searchParams.set('game', game);
      const created = await rooms.getByName(code).fetch(init, { method: 'POST' });
      if (created.status === 409) continue;
      if (!created.ok) return created;
      const { tvToken } = await created.json();
      return jsonResponse({ ok: true, code, tvToken, joinUrl: url.origin + '/controle.html?s=' + code });
    }
    return jsonResponse({ ok: false, error: 'Não foi possível reservar um código.' }, 503);
  }
  const route = url.pathname.match(/^\/api\/arcade\/([A-HJ-NP-Z2-9]{4})\/ws$/);
  if (!route) return jsonResponse({ ok: false, error: 'Sala inválida.' }, 404);
  return rooms.getByName(route[1]).fetch(request);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const rooms = env.RABISCA_ROOM || env['jogos-tv'];

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (pathname.startsWith('/api/arcade/')) {
      try { return await arcadeRequest(request, url, env.ARCADE_ROOM); }
      catch (error) {
        console.error('Países Games TV controle:', error);
        return jsonResponse({ ok: false, error: 'Não foi possível conectar o controle.' }, 503);
      }
    }

    if (pathname.startsWith('/api/geo/')) {
      try { return await geoRequest(request, url, env.GEO_ROOM); }
      catch (err) {
        console.error('Geo Quiz:', err);
        return jsonResponse({ ok: false, error: 'Não foi possível conectar à sala do Geo Quiz.' }, 503);
      }
    }

    if (pathname.startsWith('/api/codigo/')) {
      try { return await codigoRequest(request, url, env.CODIGO_ROOM); }
      catch (err) {
        console.error('Código da Tripulação:', err);
        return jsonResponse({ ok: false, error: 'Não foi possível conectar à sala da tripulação.' }, 503);
      }
    }

    // Atalho curto de sala /sala/XXXX -> /desenhar?sala=XXXX
    const shortRoomMatch = pathname.match(/^\/sala\/([A-Za-z0-9_-]{2,12})\/?$/);
    if (shortRoomMatch) {
      const code = sanitizeRoomCode(shortRoomMatch[1]);
      return Response.redirect(`${url.origin}/desenhar?sala=${encodeURIComponent(code)}`, 302);
    }

    // Não anuncie uma sala se o armazenamento das salas não estiver configurado.
    if ((pathname === '/api/room' || pathname === '/ws' || pathname.startsWith('/api/room/')) && !rooms) {
      return jsonResponse({ ok: false, error: 'Servidor de salas indisponível. Verifique a configuração RABISCA_ROOM.' }, 503);
    }

    // 1. Cria nova sala isolada por casa/TV (sempre gera codigo unico)
    if (pathname === '/api/room' && request.method === 'POST') {
      const phoneHost = url.searchParams.get('mode') === 'phone-host';
      let code;
      try {
        code = await allocateUniqueRoomCode(rooms, url.origin, phoneHost);
      } catch (err) {
        console.error('Falha ao criar sala:', err);
        return jsonResponse({ ok: false, error: 'Servidor de salas indisponível. Tente criar a sala novamente.' }, 503);
      }
      const origin = url.origin;
      const wsOrigin = origin.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
      const drawerUrl = `${origin}/desenhar?sala=${code}`;
      const tvUrl = `${origin}/tv?sala=${code}&tv=1`;
      return jsonResponse({
        ok: true,
        code,
        phoneHost,
        tvUrl,
        drawerUrl,
        wsTvUrl: `${wsOrigin}/ws?room=${code}&role=tv`,
        wsDrawerUrl: `${wsOrigin}/ws?room=${code}&role=drawer`,
        stateUrl: `${origin}/api/room/${code}/state`,
        actionUrl: `${origin}/api/room/${code}/action`,
        qrSvgUrl: `${origin}/api/qr.svg?url=${encodeURIComponent(drawerUrl)}`,
        qrPngUrl: `${origin}/api/qr.png?url=${encodeURIComponent(drawerUrl)}`,
      });
    }

    // 2. Informacoes da sala atual (chamado por /tv)
    if (pathname === '/api/info') {
      const room = url.searchParams.get('room') ? sanitizeRoomCode(url.searchParams.get('room')) : '';
      const drawerUrl = room ? `${url.origin}/desenhar?sala=${room}` : `${url.origin}/desenhar`;
      const tvUrl = room ? `${url.origin}/tv?sala=${room}&tv=1` : `${url.origin}/tv?tv=1`;
      return jsonResponse({
        port: Number(url.port) || (url.protocol === 'https:' ? 443 : 80),
        primaryIp: url.hostname,
        roomCode: room,
        tvUrl,
        drawerUrl,
      });
    }

    // 3. QR Code SVG ou PNG (PNG e essencial para Roku TV <Poster>)
    if (pathname === '/api/qr.svg') {
      const target = url.searchParams.get('url') || `${url.origin}/desenhar`;
      const svg = renderQRSVG(target, { quietZone: 3, darkColor: '#161B2E', lightColor: '#FFFFFF' });
      return new Response(svg, { status: 200, headers: corsHeaders({ 'Content-Type': 'image/svg+xml; charset=utf-8' }) });
    }

    if (pathname === '/api/qr.png') {
      const target = url.searchParams.get('url') || `${url.origin}/desenhar`;
      const scale = Number(url.searchParams.get('scale')) || 8;
      const png = renderQRPNG(target, { quietZone: 3, scale, darkColor: '#161B2E', lightColor: '#FFFFFF' });
      return new Response(png, { status: 200, headers: corsHeaders({ 'Content-Type': 'image/png' }) });
    }

    // 4. WebSocket ou HTTP API por sala -> Durable Object (exige codigo de sala valido)
    if (pathname === '/ws') {
      const code = sanitizeRoomCode(url.searchParams.get('room') || url.searchParams.get('sala'));
      if (!code) {
        return jsonResponse({ ok: false, error: 'Codigo de sala obrigatorio.' }, 400);
      }
      const id = rooms.idFromName(code);
      return rooms.get(id).fetch(request);
    }

    const roomMatch = pathname.match(/^\/api\/room\/([A-Za-z0-9_-]{2,12})\/(state|action)$/);
    if (roomMatch) {
      const code = sanitizeRoomCode(roomMatch[1]);
      if (!code) return jsonResponse({ ok: false, error: 'Codigo invalido.' }, 400);
      const id = rooms.idFromName(code);
      return rooms.get(id).fetch(request);
    }

    // /tv sem ?sala= gera automaticamente um codigo exclusivo de sala e redireciona
    if (pathname === '/tv' || pathname === '/rabisca') {
      const existing = sanitizeRoomCode(url.searchParams.get('sala') || url.searchParams.get('room'));
      if (!existing) {
        try {
          const freshCode = await allocateUniqueRoomCode(rooms, url.origin);
          return Response.redirect(`${url.origin}/tv?sala=${encodeURIComponent(freshCode)}&tv=1`, 302);
        } catch (err) {
          console.error('Falha ao abrir TV:', err);
          return jsonResponse({ ok: false, error: 'Servidor de salas indisponível.' }, 503);
        }
      }
    }

    // /desenhar sem ?sala= exibe campo para digitar o codigo de 4 letras da TV (nunca cai em sala padrao)
    if (pathname === '/desenhar' || pathname === '/desenho' || pathname === '/celular') {
      const room = sanitizeRoomCode(url.searchParams.get('sala') || url.searchParams.get('room'));
      if (!room) {
        return new Response(JOIN_ROOM_HTML, {
          status: 200,
          headers: corsHeaders({ 'Content-Type': 'text/html; charset=utf-8' }),
        });
      }
    }

    // 5. Arquivos estaticos (/ -> index.html capa de divulgacao, /tv -> tv.html, /desenhar -> desenhar.html)
    if (env.ASSETS) {
      const mapped =
        pathname === '/'
          ? '/index.html'
          : pathname === '/tv' || pathname === '/rabisca'
            ? '/tv.html'
            : pathname === '/desenhar' || pathname === '/desenho' || pathname === '/celular'
              ? '/desenhar.html'
              : pathname;
      const assetReq = new Request(new URL(mapped + url.search, url.origin), request);
      return env.ASSETS.fetch(assetReq);
    }

    return new Response('Rabisca Ai! Cloud Relay ativo.', { status: 200 });
  },
};
