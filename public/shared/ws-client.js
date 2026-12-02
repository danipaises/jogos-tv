(function () {
  'use strict';

  function resolveConnectionTarget(role) {
    const params = new URLSearchParams(window.location.search);
    const relayParam = (params.get('relay') || params.get('server') || '').trim();
    const roomCode = (params.get('sala') || params.get('room') || '').trim().toUpperCase();

    if (relayParam) {
      const normalized = /^https?:\/\//i.test(relayParam) || /^wss?:\/\//i.test(relayParam)
        ? relayParam
        : `http://${relayParam}`;
      const urlObj = new URL(normalized);
      const httpProto = urlObj.protocol === 'wss:' ? 'https:' : urlObj.protocol === 'ws:' ? 'http:' : urlObj.protocol;
      const wsProto = httpProto === 'https:' ? 'wss:' : 'ws:';
      const httpBase = `${httpProto}//${urlObj.host}`;
      const roomQuery = roomCode ? `&room=${encodeURIComponent(roomCode)}` : '';
      return {
        httpBase,
        roomCode,
        isExternalRelay: true,
        wsUrl: `${wsProto}//${urlObj.host}/ws?role=${encodeURIComponent(role)}${roomQuery}`,
      };
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const roomQuery = roomCode ? `&room=${encodeURIComponent(roomCode)}` : '';
    return {
      httpBase: window.location.origin,
      roomCode,
      isExternalRelay: false,
      wsUrl: `${proto}//${window.location.host}/ws?role=${encodeURIComponent(role)}${roomQuery}`,
    };
  }

  class GameWSClient {
    constructor(role, handlers = {}) {
      this.role = role;
      this.handlers = handlers;
      this.ws = null;
      this.connected = false;
      this.clockOffsetMs = 0;
      this._reconnectDelay = 600;
      this._shouldReconnect = true;
      this._polling = false;
      this._pollTimer = null;
      this._actionQueue = Promise.resolve();
      this._target = resolveConnectionTarget(role);
      this.httpBase = this._target.httpBase;
      this.roomCode = this._target.roomCode;
      this.isExternalRelay = this._target.isExternalRelay;
      this._connect();
    }

    _connect() {
      this._target = resolveConnectionTarget(this.role);
      this.httpBase = this._target.httpBase;
      this.roomCode = this._target.roomCode;

      try {
        this.ws = new WebSocket(this._target.wsUrl);
      } catch {
        this._startHttpFallback();
        this._scheduleReconnect();
        return;
      }

      this.ws.addEventListener('open', () => {
        this._polling = false;
        clearTimeout(this._pollTimer);
        this.connected = true;
        this._reconnectDelay = 600;
        if (this.handlers.onConnectionChange) {
          this.handlers.onConnectionChange(true);
        }
      });

      this.ws.addEventListener('message', (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        if (msg.state && typeof msg.state.serverNow === 'number') {
          this.clockOffsetMs = msg.state.serverNow - Date.now();
        }
        if (this.handlers.onMessage) {
          this.handlers.onMessage(msg);
        }
      });

      this.ws.addEventListener('close', () => {
        this.connected = false;
        this._startHttpFallback();
        if (!this._polling && this.handlers.onConnectionChange) {
          this.handlers.onConnectionChange(false);
        }
        if (this._shouldReconnect) {
          this._scheduleReconnect();
        }
      });

      this.ws.addEventListener('error', () => {
        // O evento close cuidara da reconexao
      });
    }

    // HTTP é uma alternativa para a tela da TV quando o WebSocket não conecta.
    // O celular continua usando WebSocket, pois recebe dados privados da rodada.
    _startHttpFallback() {
      if (this._polling || this.role !== 'tv' || !this.roomCode || !this.httpBase) return;
      this._polling = true;
      const poll = () => {
        if (!this._polling) return;
        fetch(`${this.httpBase}/api/room/${encodeURIComponent(this.roomCode)}/state`, { cache: 'no-store' })
          .then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); })
          .then((data) => {
            if (!this._polling) return;
            if (!data.state || !Array.isArray(data.strokes)) throw new Error('Estado inválido');
            this.clockOffsetMs = data.serverNow - Date.now();
            if (!this.connected && this.handlers.onConnectionChange) this.handlers.onConnectionChange(true);
            this.connected = true;
            if (this.handlers.onMessage) this.handlers.onMessage({ type: 'sync', state: data.state, strokes: data.strokes });
          })
          .catch(() => {
            if (!this._polling) return;
            this.connected = false;
            if (this.handlers.onConnectionChange) this.handlers.onConnectionChange(false);
          })
          .then(() => { if (this._polling) this._pollTimer = setTimeout(poll, 1500); });
      };
      poll();
    }

    _scheduleReconnect() {
      const delay = this._reconnectDelay;
      this._reconnectDelay = Math.min(2500, Math.round(this._reconnectDelay * 1.4));
      setTimeout(() => this._connect(), delay);
    }

    send(payload) {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify(payload));
        return true;
      }
      if (!this._polling || !this.connected) return false;
      this._actionQueue = this._actionQueue.then(() => fetch(
        `${this.httpBase}/api/room/${encodeURIComponent(this.roomCode)}/action`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }
      )).then((res) => res.json().then((data) => {
        if (!res.ok || !data.ok) throw new Error(data.error || 'Não foi possível enviar a ação');
      })).catch((err) => {
        if (this.handlers.onMessage) this.handlers.onMessage({ type: 'error', message: err.message });
      });
      return true;
    }

    serverNow() {
      return Date.now() + this.clockOffsetMs;
    }
  }

  window.GameWSClient = GameWSClient;
})();
