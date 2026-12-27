// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Suspense, use, useState } from 'react';
import { beforeEach, expect, it } from 'vitest';
import { showStanzaYoutubePlayback } from './stanzaPlaybackStateMerge';

/**
 * React shows a Suspense fallback for an urgent update and keeps the old page for a transition, so
 * a page that suspends on its new playhead tells the two apart.
 */
let ready: Promise<void>;
let finish: () => void;
beforeEach(() => {
  ready = new Promise((resolve) => (finish = resolve));
});
function Page({ time }: { time: number }) {
  if (time > 0) use(ready);
  return <p>at {time}</p>;
}

function Host({ isPlaying }: { isPlaying: boolean }) {
  const [playback, setPlayback] = useState({
    currentTime: 0,
    duration: 8,
    isPlaying: true,
    playbackRate: 1,
  });
  const report = () =>
    showStanzaYoutubePlayback(setPlayback, {
      currentTime: 3,
      duration: 8,
      isPlaying,
      playbackRate: 1,
    });
  return (
    <>
      <button onClick={report}>report</button>
      <Suspense fallback={<p>blocked</p>}>
        <Page time={playback.currentTime} />
      </Suspense>
    </>
  );
}

async function report(isPlaying: boolean) {
  render(<Host isPlaying={isPlaying} />);
  await act(async () => fireEvent.click(screen.getByText('report')));
}

it('renders a playing video in a transition, so the page can still queue beats', async () => {
  await report(true);
  expect(screen.queryByText('blocked')).toBeNull();
  // Put off, not thrown away.
  await act(async () => finish());
  expect(screen.getByText('at 3')).toBeTruthy();
});

it('renders a pause at once', async () => {
  await report(false);
  expect(screen.getByText('blocked')).toBeTruthy();
});
