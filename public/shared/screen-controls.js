(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.PLAYING_PHASES = api.PLAYING_PHASES;
    root.isPlayingPhase = api.isPlayingPhase;
    root.FullscreenHelper = api.FullscreenHelper;
    root.ScreenKeepAwake = api.ScreenKeepAwake;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const PLAYING_PHASES = new Set([
    'choosing',
    'preview',
    'drawing',
    'picking_guesser',
    'round_result',
  ]);

  function isPlayingPhase(phase) {
    return PLAYING_PHASES.has(phase);
  }

  // =======================================================
  // TELA CHEIA (COMPATIVEL COM STANDARD E WEBKIT)
  // =======================================================
  class FullscreenHelper {
    constructor(options = {}) {
      this._doc = options.doc || (typeof document !== 'undefined' ? document : null);
      this._onChange = typeof options.onChange === 'function' ? options.onChange : null;
      this._handleChange = () => {
        if (this._onChange) this._onChange(this.isFullscreen());
      };

      if (this._doc && typeof this._doc.addEventListener === 'function') {
        this._doc.addEventListener('fullscreenchange', this._handleChange);
        this._doc.addEventListener('webkitfullscreenchange', this._handleChange);
      }
    }

    isSupported() {
      const doc = this._doc;
      const el = doc && doc.documentElement;
      if (!doc || !el) return false;
      const standardOk =
        doc.fullscreenEnabled !== false && typeof el.requestFullscreen === 'function';
      const webkitOk =
        doc.webkitFullscreenEnabled !== false && typeof el.webkitRequestFullscreen === 'function';
      return Boolean(standardOk || webkitOk);
    }

    isFullscreen() {
      const doc = this._doc;
      if (!doc) return false;
      return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
    }

    async enter() {
      if (!this.isSupported()) {
        return { ok: false, supported: false, active: false };
      }
      if (this.isFullscreen()) {
        return { ok: true, supported: true, active: true };
      }
      const el = this._doc.documentElement;
      try {
        if (typeof el.requestFullscreen === 'function') {
          try {
            await el.requestFullscreen({ navigationUI: 'hide' });
          } catch (err) {
            if (err && err.name === 'TypeError') {
              await el.requestFullscreen();
            } else {
              throw err;
            }
          }
        } else if (typeof el.webkitRequestFullscreen === 'function') {
          await el.webkitRequestFullscreen();
        }
        return { ok: true, supported: true, active: true };
      } catch (err) {
        return { ok: false, supported: true, active: this.isFullscreen(), error: err };
      }
    }

    async exit() {
      const doc = this._doc;
      if (!doc || !this.isFullscreen()) {
        return { ok: true, supported: this.isSupported(), active: false };
      }
      try {
        if (typeof doc.exitFullscreen === 'function') {
          await doc.exitFullscreen();
        } else if (typeof doc.webkitExitFullscreen === 'function') {
          await doc.webkitExitFullscreen();
        }
        return { ok: true, supported: this.isSupported(), active: false };
      } catch (err) {
        return { ok: false, supported: this.isSupported(), active: this.isFullscreen(), error: err };
      }
    }

    async toggle() {
      return this.isFullscreen() ? this.exit() : this.enter();
    }

    syncUI() {
      this._handleChange();
    }

    destroy() {
      if (this._doc && typeof this._doc.removeEventListener === 'function') {
        this._doc.removeEventListener('fullscreenchange', this._handleChange);
        this._doc.removeEventListener('webkitfullscreenchange', this._handleChange);
      }
    }
  }

  // =======================================================
  // MANTER TELA SEMPRE ATIVA DURANTE O JOGO
  // Estrategia 1: Screen Wake Lock API nativa (localhost / HTTPS)
  // Estrategia 2: Fallback com <video> silencioso inline (HTTP em rede local)
  // =======================================================
  class ScreenKeepAwake {
    constructor(options = {}) {
      this._doc = options.doc || (typeof document !== 'undefined' ? document : null);
      this._nav = options.nav || (typeof navigator !== 'undefined' ? navigator : null);
      this._win = options.win || (typeof window !== 'undefined' ? window : null);
      this._onChange = typeof options.onChange === 'function' ? options.onChange : null;

      this.enabled = options.enabled !== undefined ? Boolean(options.enabled) : true;
      this.playing = false;
      this.mode = 'none'; // 'none' | 'wakelock' | 'video-fallback'

      this._sentinel = null;
      this._acquiring = false;
      this._opSeq = 0;

      this._fallbackVideo = null;
      this._fallbackCanvas = null;
      this._fallbackStream = null;
      this._fallbackTimer = null;
      this._fallbackTick = false;

      this._onVisibilityChange = () => {
        if (!this._doc) return;
        if (this._doc.visibilityState === 'visible' && this.shouldHold()) {
          this.sync();
        }
      };

      this._onFocus = () => {
        if (this.shouldHold() && !this.isActive()) {
          this.sync();
        }
      };

      this._onUserGesture = () => {
        if (this.shouldHold() && !this.isActive()) {
          this.sync();
        }
      };

      this._onPageHide = () => {
        this._releaseAll();
      };

      if (this._doc && typeof this._doc.addEventListener === 'function') {
        this._doc.addEventListener('visibilitychange', this._onVisibilityChange);
        this._doc.addEventListener('pointerdown', this._onUserGesture, { passive: true });
        this._doc.addEventListener('click', this._onUserGesture, { passive: true });
        this._doc.addEventListener('keydown', this._onUserGesture, { passive: true });
      }
      if (this._win && typeof this._win.addEventListener === 'function') {
        this._win.addEventListener('focus', this._onFocus);
        this._win.addEventListener('pagehide', this._onPageHide);
      }
    }

    shouldHold() {
      return Boolean(this.enabled && this.playing);
    }

    isActive() {
      if (this._sentinel && !this._sentinel.released) return true;
      if (this._fallbackVideo && !this._fallbackVideo.paused) return true;
      return false;
    }

    getStatus() {
      return {
        enabled: this.enabled,
        playing: this.playing,
        active: this.isActive(),
        mode: this.isActive() ? this.mode : 'none',
      };
    }

    _notify() {
      if (this._onChange) {
        this._onChange(this.getStatus());
      }
    }

    setPlaying(playing) {
      this.playing = Boolean(playing);
      return this.sync();
    }

    setPhase(phase) {
      return this.setPlaying(isPlayingPhase(phase));
    }

    setEnabled(enabled) {
      this.enabled = Boolean(enabled);
      return this.sync();
    }

    async toggle() {
      if (!this.enabled) {
        this.enabled = true;
        await this.sync();
        return { ...this.getStatus(), action: 'enabled' };
      }
      if (this.playing && !this.isActive()) {
        await this.sync();
        return { ...this.getStatus(), action: 'retried' };
      }
      this.enabled = false;
      await this.sync();
      return { ...this.getStatus(), action: 'disabled' };
    }

    _isPageVisible() {
      if (!this._doc || typeof this._doc.visibilityState !== 'string') return true;
      return this._doc.visibilityState === 'visible';
    }

    async sync() {
      if (!this.shouldHold()) {
        this._opSeq += 1;
        await this._releaseAll();
        this._notify();
        return false;
      }

      if (this.isActive()) {
        this._notify();
        return true;
      }

      if (!this._isPageVisible()) {
        this._notify();
        return false;
      }

      if (this._acquiring) {
        return this.isActive();
      }

      const seq = ++this._opSeq;
      this._acquiring = true;

      try {
        // 1. Tenta Screen Wake Lock API nativa (funciona em localhost e HTTPS)
        if (this._nav && this._nav.wakeLock && typeof this._nav.wakeLock.request === 'function') {
          try {
            const sentinel = await this._nav.wakeLock.request('screen');
            if (!this.shouldHold() || seq !== this._opSeq) {
              if (sentinel.release) sentinel.release().catch(() => {});
              return false;
            }
            this._stopVideoFallback();
            this._sentinel = sentinel;
            this.mode = 'wakelock';
            if (typeof sentinel.addEventListener === 'function') {
              sentinel.addEventListener('release', () => {
                if (this._sentinel === sentinel) {
                  this._sentinel = null;
                  if (this.mode === 'wakelock') this.mode = 'none';
                  this._notify();
                }
              });
            }
            this._notify();
            return true;
          } catch (error) {
            // Se falhar (ex: politica de permissao ou navegador), tenta fallback abaixo
          }
        }

        if (!this.shouldHold() || seq !== this._opSeq) {
          return false;
        }

        // 2. Fallback para HTTP em rede local (ex: celular em http://192.168.x.x:3000/desenhar)
        const ok = await this._startVideoFallback(seq);
        this._notify();
        return ok;
      } finally {
        this._acquiring = false;
      }
    }

    _startVideoFallback(seq) {
      const doc = this._doc;
      if (!doc || typeof doc.createElement !== 'function' || !doc.body) {
        return Promise.resolve(false);
      }

      if (this._fallbackVideo) {
        try {
          const playRes = this._fallbackVideo.play();
          return Promise.resolve(playRes)
            .then(() => {
              if (!this.shouldHold() || seq !== this._opSeq) {
                this._stopVideoFallback();
                return false;
              }
              this.mode = 'video-fallback';
              return true;
            })
            .catch(() => false);
        } catch (error) {
          return Promise.resolve(false);
        }
      }

      const canvas = doc.createElement('canvas');
      if (!canvas || typeof canvas.captureStream !== 'function') {
        return Promise.resolve(false);
      }
      canvas.width = 16;
      canvas.height = 16;

      const drawFrame = () => {
        const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
        if (!ctx) return;
        this._fallbackTick = !this._fallbackTick;
        ctx.fillStyle = this._fallbackTick ? '#F7F3EA' : '#F7F3EB';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      };
      drawFrame();

      let stream;
      try {
        stream = canvas.captureStream(1);
      } catch (error) {
        return Promise.resolve(false);
      }

      const video = doc.createElement('video');
      video.className = 'keep-awake-video';
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.controls = false;
      video.disablePictureInPicture = true;
      video.disableRemotePlayback = true;
      video.tabIndex = -1;
      if (typeof video.setAttribute === 'function') {
        video.setAttribute('muted', '');
        video.setAttribute('playsinline', '');
        video.setAttribute('webkit-playsinline', '');
        video.setAttribute('aria-hidden', 'true');
      }
      if (video.style) {
        video.style.position = 'fixed';
        video.style.inset = '0';
        video.style.width = '100%';
        video.style.height = '100%';
        video.style.opacity = '0.001';
        video.style.pointerEvents = 'none';
        video.style.zIndex = '0';
      }
      video.srcObject = stream;
      doc.body.appendChild(video);

      this._fallbackCanvas = canvas;
      this._fallbackStream = stream;
      this._fallbackVideo = video;

      // Chama play() de forma sincrona para aproveitar o gesto do usuario caso exigido
      let playPromise;
      try {
        playPromise = video.play();
      } catch (error) {
        this._stopVideoFallback();
        return Promise.resolve(false);
      }

      return Promise.resolve(playPromise)
        .then(() => {
          if (!this.shouldHold() || seq !== this._opSeq) {
            this._stopVideoFallback();
            return false;
          }
          if (!this._fallbackTimer) {
            this._fallbackTimer = setInterval(drawFrame, 2000);
            if (typeof this._fallbackTimer.unref === 'function') {
              this._fallbackTimer.unref();
            }
          }
          this.mode = 'video-fallback';
          return true;
        })
        .catch(() => {
          this._stopVideoFallback();
          return false;
        });
    }

    _stopVideoFallback() {
      if (this._fallbackTimer) {
        clearInterval(this._fallbackTimer);
        this._fallbackTimer = null;
      }
      if (this._fallbackVideo) {
        try {
          this._fallbackVideo.pause();
          this._fallbackVideo.srcObject = null;
          this._fallbackVideo.remove();
        } catch (error) {
          // Ignora erros de limpeza DOM
        }
        this._fallbackVideo = null;
      }
      if (this._fallbackStream) {
        try {
          const tracks = this._fallbackStream.getTracks();
          for (const track of tracks) {
            track.stop();
          }
        } catch (error) {
          // Ignora erros ao encerrar stream
        }
        this._fallbackStream = null;
      }
      this._fallbackCanvas = null;
      if (this.mode === 'video-fallback') {
        this.mode = 'none';
      }
    }

    async _releaseAll() {
      const sentinel = this._sentinel;
      this._sentinel = null;
      if (sentinel) {
        try {
          if (!sentinel.released && typeof sentinel.release === 'function') {
            await sentinel.release();
          }
        } catch (error) {
          // Sentinel pode ja ter sido liberado pelo navegador
        }
      }
      this._stopVideoFallback();
      this.mode = 'none';
    }

    destroy() {
      if (this._doc && typeof this._doc.removeEventListener === 'function') {
        this._doc.removeEventListener('visibilitychange', this._onVisibilityChange);
        this._doc.removeEventListener('pointerdown', this._onUserGesture);
        this._doc.removeEventListener('click', this._onUserGesture);
        this._doc.removeEventListener('keydown', this._onUserGesture);
      }
      if (this._win && typeof this._win.removeEventListener === 'function') {
        this._win.removeEventListener('focus', this._onFocus);
        this._win.removeEventListener('pagehide', this._onPageHide);
      }
      this._opSeq += 1;
      return this._releaseAll();
    }
  }

  return {
    PLAYING_PHASES,
    isPlayingPhase,
    FullscreenHelper,
    ScreenKeepAwake,
  };
});
