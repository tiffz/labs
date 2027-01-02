/**
 * PointerEvent & Apple Pencil gesture controller for WebCanvasEngine.
 *
 * Handles:
 *  - Coalesced (`getCoalescedEvents`) + predicted (`getPredictedEvents`) Apple Pencil samples
 *  - Automatic palm rejection (`penOnly` locks drawing to `pointerType === 'pen'`)
 *  - Procreate-familiar multi-touch gestures:
 *      - 2-finger pinch zoom / pan / gentle rotation
 *      - 2-finger quick tap -> Undo
 *      - 3-finger quick tap -> Redo
 *  - Mouse wheel zoom & Space-drag pan on desktop
 */
import { anchorViewportTransform } from './webCanvasViewport';
import type { InputSample, ViewportTransform } from '../types';

export interface CanvasInputCallbacks {
  screenToCanvas(clientX: number, clientY: number): { x: number; y: number };
  getDocSize(): { width: number; height: number };
  getTransform(): ViewportTransform;
  setTransform(next: ViewportTransform): void;
  isPenOnlyMode(): boolean;
  onPointerStart(sample: InputSample): void;
  onPointerMove(samples: InputSample[], predicted: InputSample[]): void;
  onPointerEnd(sample: InputSample): void;
  onPointerCancel?(): void;
  onHoverMove?(pt: { x: number; y: number } | null): void;
  onUndoGesture(): void;
  onRedoGesture(): void;
  onToggleCleanCanvas?(): void;
  onPerfectLockChange?(locked: boolean): void;
  onEyedropperLoupeMove?(pt: { x: number; y: number }): void;
  onEyedropperLoupeCommit?(): void;
  onPenOnlyBlockedTouch?(): void;
}

interface ActiveTouch {
  pointerId: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  startTime: number;
}

function normalizePointerType(raw: string): 'pen' | 'mouse' | 'touch' {
  if (raw === 'pen') return 'pen';
  if (raw === 'touch') return 'touch';
  return 'mouse';
}

function toSample(
  e: PointerEvent,
  screenToCanvas: (cx: number, cy: number) => { x: number; y: number },
): InputSample {
  const pt = screenToCanvas(e.clientX, e.clientY);
  const pointerType = normalizePointerType(e.pointerType);
  const ext = e as PointerEvent & { altitudeAngle?: number; azimuthAngle?: number };
  let altitude = Math.PI / 2;
  let azimuth = 0;
  if (typeof ext.altitudeAngle === 'number' && Number.isFinite(ext.altitudeAngle)) {
    altitude = ext.altitudeAngle;
    azimuth = typeof ext.azimuthAngle === 'number' ? ext.azimuthAngle : 0;
  } else if (e.tiltX || e.tiltY) {
    const tx = (e.tiltX * Math.PI) / 180;
    const ty = (e.tiltY * Math.PI) / 180;
    const r = Math.hypot(Math.tan(tx), Math.tan(ty));
    altitude = Math.atan2(1, r);
    azimuth = Math.atan2(ty, tx);
  }
  return {
    x: pt.x,
    y: pt.y,
    pressure: pointerType === 'pen' ? e.pressure : e.buttons > 0 ? 0.78 : 0,
    tiltX: e.tiltX || 0,
    tiltY: e.tiltY || 0,
    altitude,
    azimuth,
    twist: e.twist || 0,
    timestamp: e.timeStamp || performance.now(),
    pointerType,
  };
}

export class CanvasInputController {
  private el: HTMLElement;
  private cb: CanvasInputCallbacks;
  private drawingPointerId: number | null = null;
  private drawingPointerType: 'pen' | 'mouse' | 'touch' | null = null;
  private touches = new Map<number, ActiveTouch>();
  private maxConcurrentTouches = 0;
  private gestureMoved = false;
  private pinchStart: {
    dist: number;
    angle: number;
    anchorCanvasPt: { x: number; y: number };
    transform: ViewportTransform;
  } | null = null;
  private spacePanning = false;
  private shiftHeld = false;
  private touchModifierLock = false;
  private loupeTimer: ReturnType<typeof setTimeout> | null = null;
  private loupePointerId: number | null = null;
  private panPointerId: number | null = null;
  private panStart: { clientX: number; clientY: number; tx: number; ty: number } | null = null;

  constructor(el: HTMLElement, cb: CanvasInputCallbacks) {
    this.el = el;
    this.cb = cb;
    this.el.addEventListener('pointerdown', this.onPointerDown, { passive: false });
    this.el.addEventListener('pointermove', this.onPointerMove, { passive: false });
    this.el.addEventListener('pointerup', this.onPointerUp, { passive: false });
    this.el.addEventListener('pointercancel', this.onPointerCancel, { passive: false });
    this.el.addEventListener('pointerleave', this.onPointerLeave);
    this.el.addEventListener('wheel', this.onWheel, { passive: false });
    this.el.addEventListener('touchstart', this.preventTouchDefault, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  destroy(): void {
    this.clearLoupeTimer();
    this.el.removeEventListener('pointerdown', this.onPointerDown);
    this.el.removeEventListener('pointermove', this.onPointerMove);
    this.el.removeEventListener('pointerup', this.onPointerUp);
    this.el.removeEventListener('pointercancel', this.onPointerCancel);
    this.el.removeEventListener('pointerleave', this.onPointerLeave);
    this.el.removeEventListener('wheel', this.onWheel);
    this.el.removeEventListener('touchstart', this.preventTouchDefault);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
  }

  private clearLoupeTimer(): void {
    if (this.loupeTimer !== null) {
      clearTimeout(this.loupeTimer);
      this.loupeTimer = null;
    }
  }

  private emitPerfectLock(): void {
    this.cb.onPerfectLockChange?.(this.shiftHeld || this.touchModifierLock);
  }

  private preventTouchDefault = (e: TouchEvent): void => {
    e.preventDefault();
  };

  private onPointerLeave = (): void => {
    this.cb.onHoverMove?.(null);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const target = e.target;
    const isEditable =
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLElement && target.isContentEditable);
    if (e.code === 'Space' && !isEditable) {
      this.spacePanning = true;
    }
    if (e.key === 'Shift' && !this.shiftHeld) {
      this.shiftHeld = true;
      this.emitPerfectLock();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Space') this.spacePanning = false;
    if (e.key === 'Shift' && this.shiftHeld) {
      this.shiftHeld = false;
      this.emitPerfectLock();
    }
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const t = this.cb.getTransform();
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
      const factor = Math.exp(-e.deltaY * 0.0018);
      const nextScale = Math.max(0.12, Math.min(12, t.scale * factor));
      const rect = this.el.getBoundingClientRect();
      const doc = this.cb.getDocSize();
      const canvasPt = this.cb.screenToCanvas(e.clientX, e.clientY);
      this.cb.setTransform(
        anchorViewportTransform(
          { scale: nextScale, rotation: t.rotation, flipX: t.flipX },
          canvasPt,
          doc.width,
          doc.height,
          e.clientX - rect.left - rect.width * 0.5,
          e.clientY - rect.top - rect.height * 0.5,
        ),
      );
    }
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button === 2) return;
    e.preventDefault();
    this.cb.onHoverMove?.(null);
    const pType = normalizePointerType(e.pointerType);

    if (this.spacePanning || e.button === 1) {
      this.panPointerId = e.pointerId;
      const t = this.cb.getTransform();
      this.panStart = { clientX: e.clientX, clientY: e.clientY, tx: t.x, ty: t.y };
      this.el.setPointerCapture(e.pointerId);
      return;
    }

    if (pType === 'touch') {
      this.touches.set(e.pointerId, {
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        startX: e.clientX,
        startY: e.clientY,
        startTime: e.timeStamp || performance.now(),
      });
      this.maxConcurrentTouches = Math.max(this.maxConcurrentTouches, this.touches.size);

      if (this.drawingPointerId !== null && this.drawingPointerType === 'pen' && this.touches.size === 1) {
        this.touchModifierLock = true;
        this.emitPerfectLock();
        return;
      }

      if (this.touches.size >= 2) {
        this.clearLoupeTimer();
        if (this.loupePointerId !== null) {
          this.loupePointerId = null;
          this.cb.onEyedropperLoupeCommit?.();
        }
        if (this.drawingPointerId !== null) {
          this.drawingPointerId = null;
          this.drawingPointerType = null;
          this.cb.onPointerCancel?.();
        }
        this.beginPinchIfReady();
        return;
      }

      if (this.cb.isPenOnlyMode()) {
        const pid = e.pointerId;
        this.clearLoupeTimer();
        this.loupeTimer = setTimeout(() => {
          this.loupeTimer = null;
          const rec = this.touches.get(pid);
          if (!rec || this.touches.size !== 1 || this.drawingPointerId !== null) return;
          if (Math.hypot(rec.x - rec.startX, rec.y - rec.startY) <= 10) {
            this.loupePointerId = pid;
            this.cb.onEyedropperLoupeMove?.(this.cb.screenToCanvas(rec.x, rec.y));
          }
        }, 550);
        return;
      }
    }

    this.clearLoupeTimer();
    this.drawingPointerId = e.pointerId;
    this.drawingPointerType = pType;
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic PointerEvents without capture support in tests.
    }
    this.cb.onPointerStart(toSample(e, this.cb.screenToCanvas));
  };

  private beginPinchIfReady(): void {
    const list = [...this.touches.values()];
    if (list.length < 2) return;
    const a = list[0]!;
    const b = list[1]!;
    const midX = (a.x + b.x) * 0.5;
    const midY = (a.y + b.y) * 0.5;
    this.pinchStart = {
      dist: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)),
      angle: Math.atan2(b.y - a.y, b.x - a.x),
      anchorCanvasPt: this.cb.screenToCanvas(midX, midY),
      transform: this.cb.getTransform(),
    };
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (this.panPointerId === e.pointerId && this.panStart) {
      e.preventDefault();
      const t = this.cb.getTransform();
      this.cb.setTransform({
        ...t,
        x: this.panStart.tx + (e.clientX - this.panStart.clientX),
        y: this.panStart.ty + (e.clientY - this.panStart.clientY),
      });
      return;
    }

    if (this.loupePointerId === e.pointerId) {
      e.preventDefault();
      this.cb.onEyedropperLoupeMove?.(this.cb.screenToCanvas(e.clientX, e.clientY));
      return;
    }

    if (this.touches.has(e.pointerId)) {
      const rec = this.touches.get(e.pointerId)!;
      rec.x = e.clientX;
      rec.y = e.clientY;
      if (Math.hypot(rec.x - rec.startX, rec.y - rec.startY) > 10) {
        this.clearLoupeTimer();
      }
      if (Math.hypot(rec.x - rec.startX, rec.y - rec.startY) > 14) {
        this.gestureMoved = true;
      }
      if (this.touches.size === 2 && this.pinchStart) {
        e.preventDefault();
        const [a, b] = [...this.touches.values()];
        if (a && b) {
          const dist = Math.max(10, Math.hypot(b.x - a.x, b.y - a.y));
          const angle = Math.atan2(b.y - a.y, b.x - a.x);
          const midX = (a.x + b.x) * 0.5;
          const midY = (a.y + b.y) * 0.5;
          const scaleFactor = dist / this.pinchStart.dist;
          const nextScale = Math.max(0.12, Math.min(12, this.pinchStart.transform.scale * scaleFactor));
          const deltaAngle = angle - this.pinchStart.angle;
          const rawRot = this.pinchStart.transform.rotation + deltaAngle;
          const snappedRot = Math.abs(rawRot) < 0.06 ? 0 : rawRot;
          const rect = this.el.getBoundingClientRect();
          const doc = this.cb.getDocSize();
          this.cb.setTransform(
            anchorViewportTransform(
              { scale: nextScale, rotation: snappedRot, flipX: this.pinchStart.transform.flipX },
              this.pinchStart.anchorCanvasPt,
              doc.width,
              doc.height,
              midX - rect.left - rect.width * 0.5,
              midY - rect.top - rect.height * 0.5,
            ),
          );
        }
        return;
      }
    }

    if (this.drawingPointerId !== e.pointerId) {
      if (normalizePointerType(e.pointerType) !== 'touch' && this.drawingPointerId === null) {
        this.cb.onHoverMove?.(this.cb.screenToCanvas(e.clientX, e.clientY));
      }
      return;
    }
    e.preventDefault();
    const coalesced =
      typeof e.getCoalescedEvents === 'function' && e.getCoalescedEvents().length > 0
        ? e.getCoalescedEvents()
        : [e];
    const predicted =
      typeof e.getPredictedEvents === 'function' ? e.getPredictedEvents() : [];

    this.cb.onPointerMove(
      coalesced.map((ev) => toSample(ev, this.cb.screenToCanvas)),
      predicted.map((ev) => toSample(ev, this.cb.screenToCanvas)),
    );
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (this.panPointerId === e.pointerId) {
      this.panPointerId = null;
      this.panStart = null;
      return;
    }

    if (this.loupePointerId === e.pointerId) {
      this.loupePointerId = null;
      this.touches.delete(e.pointerId);
      this.cb.onEyedropperLoupeCommit?.();
      this.maxConcurrentTouches = 0;
      this.gestureMoved = false;
      return;
    }

    if (this.touches.has(e.pointerId)) {
      this.clearLoupeTimer();
      const rec = this.touches.get(e.pointerId)!;
      const elapsed = (e.timeStamp || performance.now()) - rec.startTime;
      this.touches.delete(e.pointerId);
      if (this.touches.size === 0) {
        if (this.touchModifierLock) {
          this.touchModifierLock = false;
          this.emitPerfectLock();
        } else if (!this.gestureMoved && elapsed < 320) {
          if (this.maxConcurrentTouches === 2) this.cb.onUndoGesture();
          else if (this.maxConcurrentTouches === 3) this.cb.onRedoGesture();
          else if (this.maxConcurrentTouches === 4) this.cb.onToggleCleanCanvas?.();
          else if (this.maxConcurrentTouches === 1 && this.cb.isPenOnlyMode() && this.drawingPointerId === null) {
            this.cb.onPenOnlyBlockedTouch?.();
          }
        } else if (this.gestureMoved && this.maxConcurrentTouches === 1 && this.cb.isPenOnlyMode() && this.drawingPointerId === null) {
          this.cb.onPenOnlyBlockedTouch?.();
        }
        this.maxConcurrentTouches = 0;
        this.gestureMoved = false;
        this.pinchStart = null;
      }
    }

    if (this.drawingPointerId !== e.pointerId) return;
    this.drawingPointerId = null;
    this.drawingPointerType = null;
    this.cb.onPointerEnd(toSample(e, this.cb.screenToCanvas));
  };

  private onPointerCancel = (e: PointerEvent): void => {
    this.clearLoupeTimer();
    if (this.loupePointerId === e.pointerId) {
      this.loupePointerId = null;
      this.cb.onEyedropperLoupeCommit?.();
    }
    this.touches.delete(e.pointerId);
    if (this.touches.size === 0) {
      if (this.touchModifierLock) {
        this.touchModifierLock = false;
        this.emitPerfectLock();
      }
      this.maxConcurrentTouches = 0;
      this.gestureMoved = false;
      this.pinchStart = null;
    }
    if (this.drawingPointerId === e.pointerId) {
      this.drawingPointerId = null;
      this.drawingPointerType = null;
      this.cb.onPointerEnd(toSample(e, this.cb.screenToCanvas));
    }
  };
}
