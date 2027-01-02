import { describe, expect, it, vi } from 'vitest';

import {
  adjustPanelGutterInPlace,
  buildPanelGridFrames,
  buildUnifiedEllipseSpeechPath,
  buildUnifiedRectSpeechPath,
  hitTestSpeechBubbles,
  PANEL_GRID_PRESETS,
  renderPanelFrames,
  slicePanelsWithLine,
} from './vectorComicLayer';
import type { ComicPanelFrame, ComicSpeechBubble } from '../types';

describe('vectorComicLayer', () => {
  it('builds a full enclosing oval speech balloon path with a seamless tail (never collapses to a tail-only triangle)', () => {
    const d = buildUnifiedEllipseSpeechPath(400, 300, 140, 70, 360, 420);
    const nums = d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
      xs.push(nums[i]!);
      ys.push(nums[i + 1]!);
    }
    expect(Math.min(...xs)).toBeLessThanOrEqual(400 - 135);
    expect(Math.max(...xs)).toBeGreaterThanOrEqual(400 + 135);
    expect(Math.min(...ys)).toBeLessThanOrEqual(300 - 65);
    expect(Math.max(...ys)).toBeGreaterThanOrEqual(418);
  });

  it('builds a unified rectangular speech bubble path with a seamless V-tail', () => {
    const d = buildUnifiedRectSpeechPath(400, 300, 130, 55, 340, 420);
    expect(d).toContain('L 340.0 420.0');
    const nums = d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
      xs.push(nums[i]!);
      ys.push(nums[i + 1]!);
    }
    expect(Math.min(...xs)).toBeLessThanOrEqual(275);
    expect(Math.max(...xs)).toBeGreaterThanOrEqual(525);
    expect(Math.min(...ys)).toBeLessThanOrEqual(250);
    expect(Math.max(...ys)).toBeGreaterThanOrEqual(418);
  });

  it('builds comic panel grids with positive dimensions inside page margins', () => {
    const panels = buildPanelGridFrames(1800, 2700, [1, 2, 2], {
      gutterPx: 28,
      borderWidth: 5,
    });
    expect(panels).toHaveLength(5);
    for (const panel of panels) {
      expect(panel.width).toBeGreaterThan(200);
      expect(panel.height).toBeGreaterThan(200);
      expect(panel.x).toBeGreaterThan(0);
      expect(panel.y).toBeGreaterThan(0);
    }
  });

  it('supports true full-bleed splash, 2x2 inset + splash, and 2 + 1 + splash panel layouts', () => {
    const splashPreset = PANEL_GRID_PRESETS.find((p) => p.id === 'grid-splash')!;
    const splash = buildPanelGridFrames(1800, 2400, splashPreset.rows, {
      gutterPx: 20,
      borderWidth: 0,
      layout: splashPreset.layout,
    });
    expect(splash).toHaveLength(1);
    expect(splash[0]).toMatchObject({ x: 0, y: 0, width: 1800, height: 2400, borderWidth: 0 });

    const insetPreset = PANEL_GRID_PRESETS.find((p) => p.id === 'grid-2x2-inset')!;
    const inset = buildPanelGridFrames(1800, 2400, insetPreset.rows, {
      gutterPx: 20,
      borderWidth: 4,
      layout: insetPreset.layout,
    });
    expect(inset).toHaveLength(4);
    const maxBottomInset = Math.max(...inset.map((p) => p.y + p.height));
    expect(maxBottomInset).toBeLessThan(2400 * 0.7);

    const twoOnePreset = PANEL_GRID_PRESETS.find((p) => p.id === 'grid-2-1-splash')!;
    const twoOne = buildPanelGridFrames(1800, 2400, twoOnePreset.rows, {
      gutterPx: 20,
      borderWidth: 4,
      layout: twoOnePreset.layout,
    });
    expect(twoOne).toHaveLength(3);
    const maxBottomTwoOne = Math.max(...twoOne.map((p) => p.y + p.height));
    expect(maxBottomTwoOne).toBeLessThan(2400 * 0.75);
  });

  it('skips stroking 0px borderless panels unless selected and strokes organic hand-drawn panels cleanly', () => {
    const stroke = vi.fn();
    const strokeRect = vi.fn();
    const quadraticCurveTo = vi.fn();
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo,
      closePath: vi.fn(),
      setLineDash: vi.fn(),
      stroke,
      strokeRect,
      strokeStyle: '#000',
      lineWidth: 1,
      lineJoin: 'miter',
      lineCap: 'butt',
    } as unknown as CanvasRenderingContext2D;

    const borderless: ComicPanelFrame = {
      id: 'p-borderless',
      x: 40,
      y: 40,
      width: 400,
      height: 300,
      borderWidth: 0,
      borderColor: '#171717',
    };
    renderPanelFrames(ctx, [borderless], null);
    expect(stroke).not.toHaveBeenCalled();
    expect(strokeRect).not.toHaveBeenCalled();

    const organic: ComicPanelFrame = {
      id: 'p-organic',
      x: 40,
      y: 40,
      width: 400,
      height: 300,
      borderWidth: 4,
      borderColor: '#6a1b4d',
      organic: true,
    };
    renderPanelFrames(ctx, [organic], null);
    expect(stroke).toHaveBeenCalledTimes(1);
    expect(quadraticCurveTo).toHaveBeenCalled();
    expect(strokeRect).not.toHaveBeenCalled();
  });

  it('slices a panel horizontally and vertically with the configured gutter', () => {
    const splash = buildPanelGridFrames(1000, 1400, [1], {
      gutterPx: 24,
      borderWidth: 4,
    });
    expect(splash).toHaveLength(1);

    const horizontalSplit = slicePanelsWithLine(
      splash,
      { x: 100, y: 700 },
      { x: 900, y: 705 },
      24,
    );
    expect(horizontalSplit).toHaveLength(2);
    expect(horizontalSplit[1]!.y - (horizontalSplit[0]!.y + horizontalSplit[0]!.height)).toBe(24);

    const verticalSplit = slicePanelsWithLine(
      horizontalSplit,
      { x: 500, y: 120 },
      { x: 502, y: 650 },
      24,
    );
    expect(verticalSplit).toHaveLength(3);

    // Adjusting gutter in place must preserve all 3 custom-cut panels and update their interior seams to 36px.
    const widened = adjustPanelGutterInPlace(verticalSplit, 36, 7);
    expect(widened).toHaveLength(3);
    expect(widened[0]!.borderWidth).toBe(7);
    expect(widened[1]!.x - (widened[0]!.x + widened[0]!.width)).toBe(36);
    expect(widened[2]!.y - (widened[0]!.y + widened[0]!.height)).toBe(36);
    // Outer margins remain anchored.
    expect(widened[0]!.x).toBe(verticalSplit[0]!.x);
    expect(widened[0]!.y).toBe(verticalSplit[0]!.y);
  });

  it('hit-tests bubble tail handles with priority over bubble body, including rect-speech and floating text', () => {
    const bubble: ComicSpeechBubble = {
      id: 'b1',
      kind: 'speech',
      text: 'Hello rain',
      x: 300,
      y: 250,
      width: 220,
      height: 110,
      tailX: 280,
      tailY: 360,
      fontFamily: 'sans-serif',
      fontSize: 28,
      textColor: '#171717',
      fillColor: '#ffffff',
      strokeColor: '#171717',
      strokeWidth: 3,
    };

    expect(hitTestSpeechBubbles([bubble], 282, 358)).toEqual({ kind: 'tail', bubble });
    expect(hitTestSpeechBubbles([bubble], 300, 250)).toEqual({ kind: 'body', bubble });
    expect(hitTestSpeechBubbles([bubble], 20, 20)).toBeNull();
    // Zoomed-out 300-DPI view (~0.24x) scales grab slop so tail & SFX remain clickable on screen.
    expect(hitTestSpeechBubbles([bubble], 280 + 36, 360 + 16, 0.24)).toEqual({ kind: 'tail', bubble });
    expect(hitTestSpeechBubbles([bubble], 300, 250 - 80, 0.24)).toEqual({ kind: 'body', bubble });

    const rectSpeech: ComicSpeechBubble = {
      ...bubble,
      id: 'b-rect',
      kind: 'rect-speech',
      x: 650,
      y: 260,
      tailX: 620,
      tailY: 370,
    };
    const floating: ComicSpeechBubble = {
      ...bubble,
      id: 'b-float',
      kind: 'floating',
      x: 650,
      y: 520,
      tailX: undefined,
      tailY: undefined,
      fillColor: 'transparent',
    };
    expect(hitTestSpeechBubbles([rectSpeech, floating], 622, 368)).toEqual({ kind: 'tail', bubble: rectSpeech });
    expect(hitTestSpeechBubbles([rectSpeech, floating], 650, 260)).toEqual({ kind: 'body', bubble: rectSpeech });
    expect(hitTestSpeechBubbles([rectSpeech, floating], 650, 520)).toEqual({ kind: 'body', bubble: floating });
  });

  it('keeps visible tail handles clickable even when bubble text has a long unbroken word', () => {
    const bubble: ComicSpeechBubble = {
      id: 'b-long',
      kind: 'speech',
      text: 'SUPERCALIFRAGILISTICEXPIALIDOCIOUSAAAAAABBBBBBB',
      x: 300,
      y: 250,
      width: 220,
      height: 100,
      tailX: 300,
      tailY: 345,
      fontFamily: 'sans-serif',
      fontSize: 28,
      textColor: '#171717',
      fillColor: '#ffffff',
      strokeColor: '#171717',
      strokeWidth: 3,
    };

    expect(hitTestSpeechBubbles([bubble], 300, 345, 1)).toEqual({ kind: 'tail', bubble });
  });
});
