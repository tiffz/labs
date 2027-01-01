/**
 * Touch-friendly OKLCH Color Disc (Hue Ring + Lightness/Chroma Square) for Lyrefly Studio.
 *
 * Replaces the native OS `<input type="color">` modal so iPad and desktop comic artists
 * can scrub perceptual hues, chroma, and value smoothly without leaving the canvas.
 */
import { converter, formatHex } from 'culori';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactElement } from 'react';

const toOklch = converter('oklch');

const DISC_SIZE = 188;
const HALF = DISC_SIZE / 2;
const RING_OUTER = 88;
const RING_INNER = 68;
const SQ_HALF = 44;
const MAX_CHROMA = 0.28;

interface OklchTuple {
  l: number;
  c: number;
  h: number;
}

function parseHexToOklch(hex: string): OklchTuple {
  const parsed = toOklch(hex);
  return {
    l: Math.max(0.02, Math.min(0.99, parsed?.l ?? 0.5)),
    c: Math.max(0, Math.min(MAX_CHROMA, parsed?.c ?? 0)),
    h: ((parsed?.h ?? 0) % 360 + 360) % 360,
  };
}

function oklchToSafeHex(l: number, c: number, h: number): string {
  const hex = formatHex({
    mode: 'oklch',
    l: Math.max(0.02, Math.min(0.99, l)),
    c: Math.max(0, Math.min(MAX_CHROMA, c)),
    h: ((h % 360) + 360) % 360,
  });
  return hex ?? '#171717';
}

export type OklchColorDiscProps = {
  color: string;
  onChange: (hex: string) => void;
};

export function OklchColorDisc({ color, onChange }: OklchColorDiscProps): ReactElement {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragModeRef = useRef<'ring' | 'square' | null>(null);
  const [fallbackHue, setFallbackHue] = useState(330);

  const lch = useMemo(() => {
    const parsed = parseHexToOklch(color);
    return { l: parsed.l, c: parsed.c, h: parsed.c > 0.008 ? parsed.h : fallbackHue };
  }, [color, fallbackHue]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.round(DISC_SIZE * dpr);
    if (canvas.width !== px || canvas.height !== px) {
      canvas.width = px;
      canvas.height = px;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, DISC_SIZE, DISC_SIZE);

    const ringMid = (RING_INNER + RING_OUTER) * 0.5;
    const ringWidth = RING_OUTER - RING_INNER;
    ctx.lineWidth = ringWidth;
    for (let deg = 0; deg < 360; deg += 2) {
      const a0 = ((deg - 1) * Math.PI) / 180;
      const a1 = ((deg + 2.2) * Math.PI) / 180;
      ctx.strokeStyle = oklchToSafeHex(0.68, 0.2, deg);
      ctx.beginPath();
      ctx.arc(HALF, HALF, ringMid, a0, a1);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(23, 23, 23, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(HALF, HALF, RING_OUTER, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(HALF, HALF, RING_INNER, 0, Math.PI * 2);
    ctx.stroke();

    const sqSize = SQ_HALF * 2;
    const sqX = HALF - SQ_HALF;
    const sqY = HALF - SQ_HALF;
    const step = 4;
    for (let dy = 0; dy < sqSize; dy += step) {
      const lVal = 1 - dy / Math.max(1, sqSize - 1);
      for (let dx = 0; dx < sqSize; dx += step) {
        const cVal = (dx / Math.max(1, sqSize - 1)) * MAX_CHROMA;
        ctx.fillStyle = oklchToSafeHex(lVal, cVal, lch.h);
        ctx.fillRect(sqX + dx, sqY + dy, step, step);
      }
    }
    ctx.strokeStyle = 'rgba(23, 23, 23, 0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(sqX + 0.5, sqY + 0.5, sqSize - 1, sqSize - 1);

    const hRad = (lch.h * Math.PI) / 180;
    const hx = HALF + Math.cos(hRad) * ringMid;
    const hy = HALF + Math.sin(hRad) * ringMid;
    ctx.beginPath();
    ctx.arc(hx, hy, 7, 0, Math.PI * 2);
    ctx.fillStyle = oklchToSafeHex(0.68, 0.2, lch.h);
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#171717';
    ctx.stroke();

    const sx = sqX + Math.max(0, Math.min(1, lch.c / MAX_CHROMA)) * sqSize;
    const sy = sqY + (1 - Math.max(0, Math.min(1, lch.l))) * sqSize;
    ctx.beginPath();
    ctx.arc(sx, sy, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#171717';
    ctx.stroke();
  }, [color, lch.c, lch.h, lch.l]);

  const applyPointer = useCallback(
    (clientX: number, clientY: number, mode: 'ring' | 'square') => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const x = ((clientX - rect.left) / Math.max(1, rect.width)) * DISC_SIZE;
      const y = ((clientY - rect.top) / Math.max(1, rect.height)) * DISC_SIZE;

      if (mode === 'ring') {
        const deg = ((Math.atan2(y - HALF, x - HALF) * 180) / Math.PI + 360) % 360;
        setFallbackHue(deg);
        const c = lch.c < 0.02 ? 0.16 : lch.c;
        const l = lch.l < 0.12 || lch.l > 0.94 ? 0.6 : lch.l;
        onChange(oklchToSafeHex(l, c, deg));
      } else {
        const sqX = HALF - SQ_HALF;
        const sqY = HALF - SQ_HALF;
        const sqSize = SQ_HALF * 2;
        const nx = Math.max(0, Math.min(1, (x - sqX) / sqSize));
        const ny = Math.max(0, Math.min(1, (y - sqY) / sqSize));
        onChange(oklchToSafeHex(1 - ny, nx * MAX_CHROMA, lch.h));
      }
    },
    [lch.c, lch.h, lch.l, onChange],
  );

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>): void => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * DISC_SIZE;
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * DISC_SIZE;
    const dist = Math.hypot(x - HALF, y - HALF);
    const mode: 'ring' | 'square' | null =
      dist >= RING_INNER - 6 && dist <= RING_OUTER + 6
        ? 'ring'
        : Math.abs(x - HALF) <= SQ_HALF + 6 && Math.abs(y - HALF) <= SQ_HALF + 6
          ? 'square'
          : null;
    if (!mode) return;
    dragModeRef.current = mode;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without capture support.
    }
    applyPointer(e.clientX, e.clientY, mode);
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>): void => {
    if (!dragModeRef.current) return;
    applyPointer(e.clientX, e.clientY, dragModeRef.current);
  };

  const handlePointerUp = (): void => {
    dragModeRef.current = null;
  };

  return (
    <div className="lyrefly-oklch-disc-wrap">
      <canvas
        ref={canvasRef}
        className="lyrefly-oklch-disc"
        style={{ width: DISC_SIZE, height: DISC_SIZE }}
        role="slider"
        aria-label="OKLCH color wheel"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(lch.h)}
        aria-valuetext={color.toUpperCase()}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            onChange(oklchToSafeHex(lch.l, Math.max(0.1, lch.c), (lch.h + 10) % 360));
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            onChange(oklchToSafeHex(lch.l, Math.max(0.1, lch.c), (lch.h + 350) % 360));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            onChange(oklchToSafeHex(Math.min(0.98, lch.l + 0.05), lch.c, lch.h));
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            onChange(oklchToSafeHex(Math.max(0.04, lch.l - 0.05), lch.c, lch.h));
          }
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        data-testid="lyrefly-oklch-disc"
      />
    </div>
  );
}
