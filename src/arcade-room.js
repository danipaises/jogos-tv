const ROOM_LIFETIME = 2 * 60 * 60 * 1000;
const CONTROLLER_TOKEN = /^[0-9a-f]{32}$/;
const BUTTONS = new Set(['up', 'down', 'left', 'right', 'ok', 'back', 'red', 'green', 'yellow', 'blue']);

function response(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' } });
}

function fail(error, status) {
  return response({ ok: false, error }, status);
}

export class ArcadeRoom {
  constructor(ctx) {
    this.ctx = ctx;
  }

  async alarm() {
    for (const socket of this.ctx.getWebSockets()) socket.close(1000, 'Sala encerrada');
    await this.ctx.storage.deleteAll();
  }

  sendTV(payload) {
    const encoded = JSON.stringify(payload);
    for (const socket of this.ctx.getWebSockets('tv')) {
      try { socket.send(encoded); } catch {}
    }
  }

  tvConnected(except) {
    return this.ctx.getWebSockets('tv').some(socket => socket !== except && socket.readyState === WebSocket.OPEN);
  }

  players() {
    return this.ctx.getWebSockets('phone').filter(socket => socket.readyState === WebSocket.OPEN);
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/init') {
      const game = url.searchParams.get('game');
      const seats = { kart: 1, fighter: 2, memoria: 1 }[game];
      if (!Number.isInteger(seats)) return fail('Jogo inválido.', 400);
      const tvToken = crypto.randomUUID().replaceAll('-', '');
      const created = await this.ctx.storage.transaction(async storage => {
        if (await storage.get('room')) return false;
        await storage.put('room', { game, seats, tvToken });
        return true;
      });
      if (!created) return fail('Código em uso.', 409);
      await this.ctx.storage.setAlarm(Date.now() + ROOM_LIFETIME);
      return response({ ok: true, tvToken });
    }

    const room = await this.ctx.storage.get('room');
    if (!room) return fail('Sala encerrada. Gere um novo QR na TV.', 404);
    const role = url.searchParams.get('role');
    if (role !== 'phone' && role !== 'tv') return fail('Tipo de conexão inválido.', 400);
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return fail('Conecte pelo controle.', 426);
    const token = url.searchParams.get('token') || '';
    if (!CONTROLLER_TOKEN.test(token) || (role === 'tv' && token !== room.tvToken)) return fail('Conexão inválida.', 403);

    let player = 0;
    let replaced;
    if (role === 'phone') {
      const players = this.players();
      replaced = players.find(socket => socket.deserializeAttachment()?.token === token);
      player = replaced?.deserializeAttachment()?.player ||
        Array.from({ length: room.seats }, (_, index) => index + 1)
          .find(seat => players.every(socket => socket.deserializeAttachment()?.player !== seat));
      if (!player) return fail('Todos os controles já estão conectados.', 409);
    } else {
      for (const socket of this.ctx.getWebSockets('tv')) socket.close(1000, 'Nova conexão da TV');
    }

    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [role]);
    server.serializeAttachment({ role, token, player });
    if (replaced) replaced.close(1000, 'Controle reconectado');
    server.send(JSON.stringify({ type: 'ready', game: room.game, player, tvReady: this.tvConnected() }));
    if (role === 'tv') {
      for (const socket of this.players()) {
        socket.send(JSON.stringify({ type: 'tv', connected: true }));
        this.sendTV({ type: 'player', player: socket.deserializeAttachment().player, connected: true });
      }
    } else this.sendTV({ type: 'player', player, connected: true });
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(socket, raw) {
    const attachment = socket.deserializeAttachment();
    if (attachment?.role !== 'phone' || typeof raw !== 'string' || raw.length > 180) return;
    let message;
    try { message = JSON.parse(raw); } catch { return; }
    if (message?.type !== 'input' || !Array.isArray(message.buttons) || message.buttons.length > BUTTONS.size ||
        !message.buttons.every(button => BUTTONS.has(button))) return;
    const { steer = 0 } = message;
    if (!Number.isFinite(steer) || Math.abs(steer) > 1) return;
    this.sendTV({ type: 'input', player: attachment.player, buttons: [...new Set(message.buttons)], steer });
  }

  webSocketClose(socket) {
    const attachment = socket.deserializeAttachment();
    if (attachment?.role === 'tv') {
      if (!this.tvConnected(socket)) {
        for (const phone of this.players()) {
          try { phone.send(JSON.stringify({ type: 'tv', connected: false })); } catch {}
        }
      }
      return;
    }
    if (attachment?.role !== 'phone') return;
    if (this.players().some(other => other !== socket && other.deserializeAttachment()?.player === attachment.player)) return;
    this.sendTV({ type: 'player', player: attachment.player, connected: false });
  }

  webSocketError(socket) {
    this.webSocketClose(socket);
  }
}
