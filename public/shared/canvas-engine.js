(function () {
  'use strict';

  const VIRTUAL_WIDTH = 1200;
  const VIRTUAL_HEIGHT = 800;

  class CanvasEngine {
    constructor(canvas, options = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.interactive = Boolean(options.interactive);
      this.onStrokeStart = options.onStrokeStart || (() => {});
      this.onStrokePoints = options.onStrokePoints || (() => {});

      this.strokes = [];
      this.strokeMap = new Map();

      this.color = '#161B2E';
      this.size = 8;
      this.tool = 'pen'; // 'pen' | 'eraser'

      this._drawing = false;
      this._activePointerId = null;
      this._activeStroke = null;
      this._pendingPoints = [];
      this._rafScheduled = false;

      this._resize();
      if (typeof ResizeObserver === 'function') {
        this._resizeObserver = new ResizeObserver(() => this._resize());
        this._resizeObserver.observe(this.canvas.parentElement || this.canvas);
      } else {
        window.addEventListener('resize', () => this._resize());
      }

      if (this.interactive) {
        this._bindPointerEvents();
      }
    }

    _resize() {
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
        this.canvas.width = targetW;
        this.canvas.height = targetH;
      }
      this.redrawAll();
    }

    _toVirtual(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      const x = ((clientX - rect.left) / rect.width) * VIRTUAL_WIDTH;
      const y = ((clientY - rect.top) / rect.height) * VIRTUAL_HEIGHT;
      return [
        Math.max(0, Math.min(VIRTUAL_WIDTH, Math.round(x * 10) / 10)),
        Math.max(0, Math.min(VIRTUAL_HEIGHT, Math.round(y * 10) / 10)),
      ];
    }

    _bindPointerEvents() {
      this.canvas.addEventListener('pointerdown', (e) => {
        if (this._drawing || (e.pointerType === 'mouse' && e.button !== 0)) return;
        e.preventDefault();
        this.canvas.setPointerCapture(e.pointerId);
        this._drawing = true;
        this._activePointerId = e.pointerId;

        const pt = this._toVirtual(e.clientX, e.clientY);
        const stroke = {
          id: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
          color: this.tool === 'eraser' ? '#FFFFFF' : this.color,
          size: this.tool === 'eraser' ? Math.max(24, this.size * 2.4) : this.size,
          tool: this.tool,
          points: [pt],
        };
        this._activeStroke = stroke;
        this.addStroke(stroke);
        this.onStrokeStart(stroke);
      });

      this.canvas.addEventListener('pointermove', (e) => {
        if (!this._drawing || e.pointerId !== this._activePointerId || !this._activeStroke) return;
        e.preventDefault();
        const pt = this._toVirtual(e.clientX, e.clientY);
        const pts = this._activeStroke.points;
        const last = pts[pts.length - 1];
        const dx = pt[0] - last[0];
        const dy = pt[1] - last[1];
        if (dx * dx + dy * dy < 3.5) return; // ignora micro-ruido de toque

        pts.push(pt);
        this._pendingPoints.push(pt);
        this._drawTail(this._activeStroke);

        if (!this._rafScheduled) {
          this._rafScheduled = true;
          requestAnimationFrame(() => this._flushPoints());
        }
      });

      const endStroke = (e) => {
        if (!this._drawing || e.pointerId !== this._activePointerId) return;
        this._flushPoints();
        this._drawing = false;
        this._activePointerId = null;
        this._activeStroke = null;
      };

      this.canvas.addEventListener('pointerup', endStroke);
      this.canvas.addEventListener('pointercancel', endStroke);
    }

    _flushPoints() {
      this._rafScheduled = false;
      if (!this._activeStroke || this._pendingPoints.length === 0) return;
      const batch = this._pendingPoints.splice(0);
      this.onStrokePoints(this._activeStroke.id, batch);
    }

    setStrokes(strokes) {
      this.strokes = [];
      this.strokeMap.clear();
      if (Array.isArray(strokes)) {
        for (const s of strokes) {
          const copy = {
            ...s,
            points: Array.isArray(s.points) ? s.points.map((p) => [p[0], p[1]]) : [],
          };
          this.strokes.push(copy);
          this.strokeMap.set(copy.id, copy);
        }
      }
      this.redrawAll();
    }

    addStroke(stroke) {
      const copy = {
        ...stroke,
        points: Array.isArray(stroke.points) ? stroke.points.map((p) => [p[0], p[1]]) : [],
      };
      this.strokes.push(copy);
      this.strokeMap.set(copy.id, copy);
      this._drawSingleStroke(copy);
    }

    appendPoints(strokeId, points) {
      const stroke = this.strokeMap.get(strokeId);
      if (!stroke || !Array.isArray(points) || points.length === 0) return;
      for (const pt of points) {
        stroke.points.push([pt[0], pt[1]]);
        this._drawTail(stroke);
      }
    }

    clear() {
      this.strokes = [];
      this.strokeMap.clear();
      this._drawing = false;
      this._activeStroke = null;
      this._pendingPoints = [];
      this.redrawAll();
    }

    _prepareContext() {
      const ctx = this.ctx;
      const sx = this.canvas.width / VIRTUAL_WIDTH;
      const sy = this.canvas.height / VIRTUAL_HEIGHT;
      ctx.setTransform(sx, 0, 0, sy, 0, 0);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
    }

    redrawAll() {
      if (this.canvas.width === 0 || this.canvas.height === 0) return;
      const ctx = this.ctx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

      for (const stroke of this.strokes) {
        this._drawSingleStroke(stroke);
      }
    }

    _drawSingleStroke(stroke) {
      const pts = stroke.points;
      if (!pts || pts.length === 0) return;
      const ctx = this.ctx;
      this._prepareContext();
      ctx.strokeStyle = stroke.tool === 'eraser' ? '#FFFFFF' : stroke.color;
      ctx.fillStyle = stroke.tool === 'eraser' ? '#FFFFFF' : stroke.color;
      ctx.lineWidth = stroke.size;

      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0][0], pts[0][1], stroke.size / 2, 0, Math.PI * 2);
        ctx.fill();
        return;
      }

      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length - 1; i++) {
        const midX = (pts[i][0] + pts[i + 1][0]) / 2;
        const midY = (pts[i][1] + pts[i + 1][1]) / 2;
        ctx.quadraticCurveTo(pts[i][0], pts[i][1], midX, midY);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last[0], last[1]);
      ctx.stroke();
    }

    _drawTail(stroke) {
      const pts = stroke.points;
      const len = pts.length;
      if (len < 2) {
        this._drawSingleStroke(stroke);
        return;
      }
      const ctx = this.ctx;
      this._prepareContext();
      ctx.strokeStyle = stroke.tool === 'eraser' ? '#FFFFFF' : stroke.color;
      ctx.lineWidth = stroke.size;

      ctx.beginPath();
      if (len === 2) {
        ctx.moveTo(pts[0][0], pts[0][1]);
        ctx.lineTo(pts[1][0], pts[1][1]);
      } else {
        const p0 = pts[len - 3];
        const p1 = pts[len - 2];
        const p2 = pts[len - 1];
        const mid1X = (p0[0] + p1[0]) / 2;
        const mid1Y = (p0[1] + p1[1]) / 2;
        const mid2X = (p1[0] + p2[0]) / 2;
        const mid2Y = (p1[1] + p2[1]) / 2;
        ctx.moveTo(mid1X, mid1Y);
        ctx.quadraticCurveTo(p1[0], p1[1], mid2X, mid2Y);
      }
      ctx.stroke();
    }
  }

  window.CanvasEngine = CanvasEngine;
})();
