// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { Suspense, use, useState } from 'react';
import { expect, it } from 'vitest';
import {
  showStanzaYoutubePlayback,
  type StanzaPlaybackSnapshot,
} from './stanzaPlaybackStateMerge';

/**
 * React shows a Suspense fallback for an urgent update and keeps the old page for a transition, so
 * a page that suspends on its new playhead tells the two apart.
 */
const never = new Promise<never>(() => {});
function Page({ time }: { time: number }) {
  if (time > 0) use(never);
  return <p>old page</p>;
}

let show: (next: StanzaPlaybackSnapshot) => void;
function Host() {
  const [playback, setPlayback] = useState({
    currentTime: 0,
    duration: 8,
    isPlaying: true,
    playbackRate: 1,
  });
  show = (next) => showStanzaYoutubePlayback(setPlayback, next);
  return (
    <Suspense fallback={<p>blocked</p>}>
      <Page time={playback.currentTime} />
    </Suspense>
  );
}

async function report(isPlaying: boolean) {
  render(<Host />);
  await act(async () =>
    show({ currentTime: 3, duration: 8, isPlaying, playbackRate: 1 })
  );
}

it('renders a playing video in a transition, so the page can still queue beats', async () => {
  await report(true);
  expect(screen.queryByText('blocked')).toBeNull();
});

it('renders a pause at once', async () => {
  await report(false);
  expect(screen.getByText('blocked')).toBeTruthy();
});
