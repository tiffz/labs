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
import type { InputSample, ViewportTransform } from '../types';

export interface CanvasInputCallbacks {
  screenToCanvas(clientX: number, clientY: number): { x: number; y: number };
  getTransform(): ViewportTransform;
  setTransform(next: ViewportTransform): void;
  isPenOnlyMode(): boolean;
  onPointerStart(sample: InputSample): void;
  onPointerMove(samples: InputSample[], predicted: InputSample[]): void;
  onPointerEnd(sample: InputSample): void;
  onPointerCancel?(): void;
  onUndoGesture(): void;
  onRedoGesture(): void;
  onPerfectLockChange?(locked: boolean): void;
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
  // Safari 18+/26 exposes altitudeAngle & azimuthAngle on PointerEvent; fall back to tiltX/tiltY.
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
    pressure: pointerType === 'pen' ? e.pressure : e.buttons > 0 ? 0.55 : 0,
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
    midX: number;
    midY: number;
    transform: ViewportTransform;
  } | null = null;
  private spacePanning = false;
  private shiftHeld = false;
  private touchModifierLock = false;
  private panPointerId: number | null = null;
  private panStart: { clientX: number; clientY: number; tx: number; ty: number } | null = null;

  constructor(el: HTMLElement, cb: CanvasInputCallbacks) {
    this.el = el;
    this.cb = cb;
    this.el.addEventListener('pointerdown', this.onPointerDown, { passive: false });
    this.el.addEventListener('pointermove', this.onPointerMove, { passive: false });
    this.el.addEventListener('pointerup', this.onPointerUp, { passive: false });
    this.el.addEventListener('pointercancel', this.onPointerCancel, { passive: false });
    this.el.addEventListener('wheel', this.onWheel, { passive: false });
    this.el.addEventListener('touchstart', this.preventTouchDefault, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  destroy(): void {
    this.el.removeEventListener('pointerdown', this.onPointerDown);
    this.el.removeEventListener('pointermove', this.onPointerMove);
    this.el.removeEventListener('pointerup', this.onPointerUp);
    this.el.removeEventListener('pointercancel', this.onPointerCancel);
    this.el.removeEventListener('wheel', this.onWheel);
    this.el.removeEventListener('touchstart', this.preventTouchDefault);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
  }

  private emitPerfectLock(): void {
    this.cb.onPerfectLockChange?.(this.shiftHeld || this.touchModifierLock);
  }

  private preventTouchDefault = (e: TouchEvent): void => {
    // Prevent Safari iPadOS bounce/text-select/scroll while drawing or pinching.
    e.preventDefault();
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Space' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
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
      this.cb.setTransform({ ...t, scale: nextScale });
    }
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button === 2) return;
    e.preventDefault();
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

      // Procreate-style 2nd-finger hold while Apple Pencil is actively drawing locks QuickShape perfect form!
      if (this.drawingPointerId !== null && this.drawingPointerType === 'pen' && this.touches.size === 1) {
        this.touchModifierLock = true;
        this.emitPerfectLock();
        return;
      }

      // Cancel active single-touch drawing if a second finger lands (pinch/tap gesture).
      if (this.touches.size >= 2) {
        if (this.drawingPointerId !== null) {
          this.drawingPointerId = null;
          this.drawingPointerType = null;
          this.cb.onPointerCancel?.();
        }
        this.beginPinchIfReady();
        return;
      }

      // Apple Pencil palm rejection: ignore single-finger touch drawing when Pen-Only is active.
      if (this.cb.isPenOnlyMode()) return;
    }

    // Pen input always wins immediately over any accidental palm touch.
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
    this.pinchStart = {
      dist: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)),
      angle: Math.atan2(b.y - a.y, b.x - a.x),
      midX: (a.x + b.x) * 0.5,
      midY: (a.y + b.y) * 0.5,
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

    if (this.touches.has(e.pointerId)) {
      const rec = this.touches.get(e.pointerId)!;
      rec.x = e.clientX;
      rec.y = e.clientY;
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
          // Gently snap near 0 deg so straight comic pages don't drift crooked on accidental pinch.
          const rawRot = this.pinchStart.transform.rotation + deltaAngle;
          const snappedRot = Math.abs(rawRot) < 0.06 ? 0 : rawRot;
          this.cb.setTransform({
            x: this.pinchStart.transform.x + (midX - this.pinchStart.midX),
            y: this.pinchStart.transform.y + (midY - this.pinchStart.midY),
            scale: nextScale,
            rotation: snappedRot,
          });
        }
        return;
      }
    }

    if (this.drawingPointerId !== e.pointerId) return;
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

    if (this.touches.has(e.pointerId)) {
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
