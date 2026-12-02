(function () {
  'use strict';

  class SoundFX {
    constructor() {
      this.ctx = null;
      this.enabled = true;
    }

    _ensureCtx() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    _tone(freq, startOffset, duration, type = 'sine', volume = 0.14) {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime + startOffset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    unlock() {
      this._ensureCtx();
    }

    playStart() {
      this._tone(523.25, 0, 0.12, 'triangle', 0.15);
      this._tone(659.25, 0.1, 0.16, 'triangle', 0.16);
    }

    playTick() {
      this._tone(880, 0, 0.05, 'sine', 0.08);
    }

    playSuccess() {
      this._tone(523.25, 0, 0.16, 'triangle', 0.18);
      this._tone(659.25, 0.1, 0.16, 'triangle', 0.18);
      this._tone(783.99, 0.2, 0.18, 'triangle', 0.18);
      this._tone(1046.5, 0.3, 0.36, 'triangle', 0.2);
    }

    playTimeout() {
      this._tone(330, 0, 0.22, 'sawtooth', 0.09);
      this._tone(246.94, 0.2, 0.34, 'sawtooth', 0.09);
    }

    playVictory() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((f, idx) => this._tone(f, idx * 0.1, 0.28, 'triangle', 0.18));
    }
  }

  window.SoundFX = SoundFX;
})();
