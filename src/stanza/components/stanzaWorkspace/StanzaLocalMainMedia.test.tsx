// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Suspense, use, useState } from 'react';
import { expect, it, vi } from 'vitest';

import StanzaLocalMainMedia from './StanzaLocalMainMedia';

/**
 * React shows a Suspense fallback for an urgent update and keeps the old page for a transition, so
 * a page that suspends on its new playhead tells the two apart.
 */
const never = new Promise<never>(() => {});
function Page({ time }: { time: number }) {
  if (time > 0) use(never);
  return <p>old page</p>;
}

function Host() {
  const [playback, setPlayback] = useState({
    currentTime: 0,
    duration: 8,
    isPlaying: true,
    playbackRate: 1,
  });
  return (
    <>
      <StanzaLocalMainMedia
        songId="s"
        remountKey={0}
        localUrl="blob:x"
        isLocalVideo={false}
        videoRef={{ current: null }}
        audioRef={audioRef}
        knownHorizonSecRef={{ current: 0 }}
        setPlayback={setPlayback}
        onRequestPlay={vi.fn()}
        onRequestPause={vi.fn()}
        onMainPlay={vi.fn()}
        onMainPause={vi.fn()}
        onMainEnded={vi.fn()}
      />
      <Suspense fallback={<p>blocked</p>}>
        <Page time={playback.currentTime} />
      </Suspense>
      <p>{playback.isPlaying ? 'playing' : 'stopped'}</p>
    </>
  );
}
const audioRef: { current: HTMLAudioElement | null } = { current: null };

async function tickPlayhead(media: {
  paused: boolean;
  ended?: boolean;
  currentTime?: number;
}) {
  render(<Host />);
  const el = audioRef.current!;
  for (const [key, value] of Object.entries({
    currentTime: 3,
    ended: false,
    ...media,
  }))
    Object.defineProperty(el, key, { value });
  await act(async () => {
    fireEvent.timeUpdate(el);
  });
}

it('renders the playing playhead in a transition, so the page can still queue beats', async () => {
  await tickPlayhead({ paused: false });
  expect(screen.queryByText('blocked')).toBeNull();
});

it('renders a paused seek at once', async () => {
  await tickPlayhead({ paused: true });
  expect(screen.getByText('blocked')).toBeTruthy();
});

// The last `timeupdate` comes before `pause` and `ended`, with the element already paused. Read as a
// stop, it blocked the page for 330 ms at 4x CPU and a looping song lost beat 1.
it('at the song end, yields to the frames too', async () => {
  await tickPlayhead({ paused: true, ended: true });
  expect(screen.queryByText('blocked')).toBeNull();
});

it('at the song end, leaves it to `ended` to say whether the song stopped', async () => {
  // At time 0 the page does not suspend, so the transition commits and the state shows.
  await tickPlayhead({ paused: true, ended: true, currentTime: 0 });
  expect(screen.getByText('playing')).toBeTruthy();
});

it('ticks accompaniment on media playing and active timeupdate without waiting for rAF', () => {
  const onMainPlaying = vi.fn();
  const ref: { current: HTMLAudioElement | null } = { current: null };
  render(
    <StanzaLocalMainMedia
      songId="s"
      remountKey={0}
      localUrl="blob:x"
      isLocalVideo={false}
      videoRef={{ current: null }}
      audioRef={ref}
      knownHorizonSecRef={{ current: 0 }}
      setPlayback={vi.fn()}
      onRequestPlay={vi.fn()}
      onRequestPause={vi.fn()}
      onMainPlay={vi.fn()}
      onMainPlaying={onMainPlaying}
      onMainPause={vi.fn()}
      onMainEnded={vi.fn()}
    />
  );
  const el = ref.current!;
  fireEvent.playing(el);
  expect(onMainPlaying).toHaveBeenCalledTimes(1);

  Object.defineProperty(el, 'paused', { value: false, configurable: true });
  Object.defineProperty(el, 'ended', { value: false, configurable: true });
  fireEvent.timeUpdate(el);
  expect(onMainPlaying).toHaveBeenCalledTimes(2);

  Object.defineProperty(el, 'paused', { value: true, configurable: true });
  fireEvent.timeUpdate(el);
  expect(onMainPlaying).toHaveBeenCalledTimes(2);
});

