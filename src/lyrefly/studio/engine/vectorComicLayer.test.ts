import { describe, expect, it } from 'vitest';

import {
  buildPanelGridFrames,
  hitTestSpeechBubbles,
  slicePanelsWithLine,
} from './vectorComicLayer';
import type { ComicSpeechBubble } from '../types';

describe('vectorComicLayer', () => {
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
  });
});
