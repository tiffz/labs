import { describe, expect, it } from 'vitest';
import { anchorViewportTransform, computeFitToViewTransform, screenPointToCanvas } from './webCanvasViewport';

function makeHostStub(
  hostRect: { left: number; top: number; right: number; bottom: number; width: number; height: number },
  railRect?: { left: number; top: number; right: number; bottom: number; width: number; height: number },
): HTMLElement {
  const rail = railRect ? { getBoundingClientRect: () => railRect } : null;
  const parentElement = {
    querySelector: (selector: string) => (selector === '.lyrefly-studio-rail' ? rail : null),
  };
  return {
    getBoundingClientRect: () => hostRect,
    parentElement,
  } as unknown as HTMLElement;
}

describe('computeFitToViewTransform', () => {
  it('shifts fitted page right of the floating left rail on 390px phones with >= 14px clearance', () => {
    const host = makeHostStub(
      { left: 0, top: 48, right: 390, bottom: 844, width: 390, height: 796 },
      { left: 8, top: 270, right: 54, bottom: 620, width: 46, height: 350 },
    );

    const docW = 1400;
    const docH = 2100;
    const t = computeFitToViewTransform(host, docW, docH);

    const pageLeft = 390 * 0.5 + t.x - docW * t.scale * 0.5;
    const pageRight = 390 * 0.5 + t.x + docW * t.scale * 0.5;
    expect(pageLeft).toBeGreaterThanOrEqual(54 + 13.5);
    expect(pageRight).toBeLessThanOrEqual(390 - 15.5);
  });

  it('centers fitted page symmetrically when no left rail is present', () => {
    const host = makeHostStub({ left: 0, top: 48, right: 1440, bottom: 900, width: 1440, height: 852 });

    const t = computeFitToViewTransform(host, 1400, 2100);
    expect(t.x).toBe(0);
    expect(t.y).toBe(0);
    expect(t.scale).toBeGreaterThan(0.2);
  });

  it('finds floating left rail via .lyrefly-studio-workspace when host is wrapped in canvas-stage', () => {
    const rail = { getBoundingClientRect: () => ({ left: 8, top: 270, right: 54, bottom: 620, width: 46, height: 350 }) };
    const host = {
      getBoundingClientRect: () => ({ left: 0, top: 48, right: 390, bottom: 844, width: 390, height: 796 }),
      parentElement: { querySelector: () => null },
      closest: (sel: string) =>
        sel === '.lyrefly-studio-workspace'
          ? { querySelector: (s: string) => (s === '.lyrefly-studio-rail' ? rail : null) }
          : null,
    } as unknown as HTMLElement;

    const t = computeFitToViewTransform(host, 1400, 2100);
    const pageLeft = 390 * 0.5 + t.x - 1400 * t.scale * 0.5;
    expect(pageLeft).toBeGreaterThanOrEqual(54 + 13.5);
  });
});

describe('anchorViewportTransform & flipX', () => {
  const fakeCanvas = {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 800 }),
  } as unknown as HTMLCanvasElement;

  it('mirrors horizontal coordinates when flipX is enabled', () => {
    const normal = screenPointToCanvas(fakeCanvas, { x: 0, y: 0, scale: 0.5, rotation: 0, flipX: false }, 1200, 1800, 700, 400);
    const flipped = screenPointToCanvas(fakeCanvas, { x: 0, y: 0, scale: 0.5, rotation: 0, flipX: true }, 1200, 1800, 700, 400);
    expect(normal.x).toBeCloseTo(1000, 3);
    expect(flipped.x).toBeCloseTo(200, 3);
    expect(flipped.y).toBeCloseTo(normal.y, 3);
  });

  it('pins the canvas point under the cursor across zoom, rotation, and flipX', () => {
    const initial = { x: 35, y: -20, scale: 0.6, rotation: 0.25, flipX: true };
    const cursorX = 740;
    const cursorY = 230;
    const canvasPt = screenPointToCanvas(fakeCanvas, initial, 1400, 2100, cursorX, cursorY);

    const zoomed = anchorViewportTransform(
      { scale: 1.9, rotation: -0.4, flipX: true },
      canvasPt,
      1400,
      2100,
      cursorX - 500,
      cursorY - 400,
    );
    const afterPt = screenPointToCanvas(fakeCanvas, zoomed, 1400, 2100, cursorX, cursorY);
    expect(afterPt.x).toBeCloseTo(canvasPt.x, 3);
    expect(afterPt.y).toBeCloseTo(canvasPt.y, 3);
  });
});
