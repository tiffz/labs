// @vitest-environment jsdom
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import StanzaLiveDrums from './StanzaLiveDrums';

const drums = vi.hoisted(() =>
  vi.fn<(props: Record<string, unknown>) => null>(() => null)
);
vi.mock('../../../shared/components/music/DrumAccompaniment', () => ({
  default: drums,
}));

let frames: FrameRequestCallback[] = [];
beforeEach(() => {
  frames = [];
  drums.mockClear();
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) =>
    frames.push(cb)
  );
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => vi.unstubAllGlobals());

function setup(hasGrid: boolean) {
  const live = { time: 2 };
  let pageRenders = 0;
  function Page() {
    pageRenders += 1;
    return (
      <StanzaLiveDrums
        bpm={120}
        timeSignature={{ numerator: 4, denominator: 4 }}
        isPlaying
        transportPlaying
        getTime={() => live.time}
        anchorMediaTime={2}
        hasGrid={hasGrid}
        pausedTime={2}
      />
    );
  }
  render(<Page />);
  const playTo = (time: number) => {
    live.time = time;
    const due = frames;
    frames = [];
    act(() => due.forEach((cb) => cb(0)));
  };
  return { playTo, pageRenders: () => pageRenders };
}

it('moves the highlight with the live clock without rendering the page', () => {
  const { playTo, pageRenders } = setup(true);
  playTo(3.1);
  expect(drums.mock.lastCall?.[0]).toMatchObject({ currentBeat: 2 });
  expect(drums.mock.lastCall?.[0].currentBeatTime).toBeCloseTo(1.1);
  playTo(4.6);
  expect(drums.mock.lastCall?.[0]).toMatchObject({ currentBeat: 1 });
  expect(pageRenders()).toBe(1);
});

it('keeps the dots on beat 1 without a grid', () => {
  const { playTo } = setup(false);
  playTo(3.1);
  expect(drums.mock.lastCall?.[0]).toMatchObject({ currentBeat: 0 });
});
