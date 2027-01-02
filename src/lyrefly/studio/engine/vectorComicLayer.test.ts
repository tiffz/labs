import { describe, expect, it } from 'vitest';

import {
  adjustPanelGutterInPlace,
  buildPanelGridFrames,
  buildUnifiedEllipseSpeechPath,
  hitTestSpeechBubbles,
  slicePanelsWithLine,
} from './vectorComicLayer';
import type { ComicSpeechBubble } from '../types';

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

  it('hit-tests bubble tail handles with priority over bubble body', () => {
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
