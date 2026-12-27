// @vitest-environment jsdom
import { Suspense, use, useRef, useState } from 'react';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StanzaLocalMainMedia, {
  type StanzaPlaybackViewState,
} from '../components/stanzaWorkspace/StanzaLocalMainMedia';
import {
  useStanzaTransportLoop,
  type UseStanzaTransportLoopRefs,
} from './useStanzaTransportLoop';

/**
 * A song that loops never stops: the element fires `pause` then `ended` at its end, and reporting
 * that as a stop re-rendered the whole workspace twice as the next pass began. On a slow CI runner
 * no frame ran for the first 467 ms of the pass, and beat 1 was lost (run 50382786943).
 */
const SONG_END = 8;
const ref = <T,>(current: T) => ({ current });

afterEach(() => vi.restoreAllMocks());

function setup(
  loopMode: 'loopAll' | 'through',
  media: Partial<HTMLMediaElement> = {},
  storedTime = media.currentTime ?? SONG_END,
  pauseAsked = false
) {
  const el = {
    duration: SONG_END,
    currentTime: SONG_END,
    paused: true,
    ended: true,
    ...media,
  } as HTMLMediaElement;
  let playback = {
    currentTime: SONG_END,
    duration: SONG_END,
    isPlaying: true,
    playbackRate: 1,
  };
  const before = playback;
  const playUnified = vi.fn();
  const refs = {
    playingRef: ref(true),
    pauseAskedRef: ref(pauseAsked),
    timeRef: ref(storedTime),
    durationRef: ref(SONG_END),
    knownHorizonSecRef: ref(SONG_END),
    loopModeRef: ref(loopMode),
    effectiveSelectionSpanRef: ref(null),
    segmentsRef: ref([]),
    skippedBySegmentIdRef: ref({}),
    hasAnySkippedSectionRef: ref(false),
    isYoutubeRef: ref(false),
    ytBufferingRef: ref(false),
    lastUserEnteredSectionIdRef: ref(null),
    seekUnifiedRef: ref((t: number) => {
      el.currentTime = t;
    }),
    playUnifiedRef: ref(playUnified),
    pauseStemAudiosRef: ref(() => {}),
    ytControllerRef: ref(null),
    transposeMirrorStopRef: ref(null),
    transposeStemBusStopRef: ref(null),
  } as unknown as UseStanzaTransportLoopRefs;
  const { result } = renderHook(() =>
    useStanzaTransportLoop({
      refsRef: ref(refs),
      readLiveTransportTime: () => el.currentTime,
      getLocalMainMedia: () => el,
      setPlayback: (next) => {
        playback = typeof next === 'function' ? next(playback) : next;
      },
    })
  );
  act(() => result.current.handleLocalMediaEnded());
  return {
    el,
    playUnified,
    unchanged: playback === before,
    isPlaying: playback.isPlaying,
  };
}

describe('the song end', () => {
  it('looping: restarts in the same turn and leaves the playback state alone', () => {
    const { el, playUnified, unchanged } = setup('loopAll');
    expect(el.currentTime).toBe(0);
    expect(playUnified).toHaveBeenCalledTimes(1);
    expect(unchanged).toBe(true);
  });

  // Measured at 4x CPU throttle: 7 of 30 songs stopped at their end instead of looping. Each render
  // writes the playhead it was given over the live one, and that can be 0.2 s old.
  it('looping: restarts even when the stored playhead is behind the end', () => {
    const { el, playUnified } = setup('loopAll', {}, SONG_END - 0.15);
    expect(el.currentTime).toBe(0);
    expect(playUnified).toHaveBeenCalledTimes(1);
  });

  // The frame loop can wrap first: the element queues `pause` and `ended`, and a frame runs before
  // they arrive.
  it('looping, already restarted by the frame loop: changes nothing', () => {
    const { playUnified, unchanged } = setup('loopAll', {
      currentTime: 0,
      ended: false,
      paused: false,
    });
    expect(playUnified).not.toHaveBeenCalled();
    expect(unchanged).toBe(true);
  });

  it('looping, wrapped but left paused: plays on', () => {
    const { playUnified, unchanged } = setup('loopAll', {
      currentTime: 0,
      ended: false,
    });
    expect(playUnified).toHaveBeenCalledTimes(1);
    expect(unchanged).toBe(true);
  });

  // An ended element ignores `pause()` and sends no event, so nothing else can tell.
  it('looping, paused as it ended: goes back to the start and stops', () => {
    const { el, playUnified, isPlaying } = setup('loopAll', {}, SONG_END, true);
    expect(el.currentTime).toBe(0);
    expect(playUnified).not.toHaveBeenCalled();
    expect(isPlaying).toBe(false);
  });

  it('playing through: reports the stop', () => {
    const { playUnified, isPlaying } = setup('through');
    expect(playUnified).not.toHaveBeenCalled();
    expect(isPlaying).toBe(false);
  });
});

describe('the render a loop wrap asks for', () => {
  const never = new Promise<never>(() => {});
  function Page({ time }: { time: number }) {
    if (time === 0) use(never);
    return <p>old page</p>;
  }

  // An urgent update that suspends shows the fallback; a transition keeps the old page.
  it('is a transition, so it cannot hold up beat 1', async () => {
    const el = { duration: SONG_END, currentTime: SONG_END, paused: true, ended: true };
    function Host() {
      const [time, setTime] = useState(SONG_END);
      const refs = {
        durationRef: ref(SONG_END),
        knownHorizonSecRef: ref(SONG_END),
        timeRef: ref(SONG_END),
        loopModeRef: ref('loopAll'),
        effectiveSelectionSpanRef: ref(null),
        segmentsRef: ref([]),
        skippedBySegmentIdRef: ref({}),
        hasAnySkippedSectionRef: ref(false),
        isYoutubeRef: ref(false),
        ytBufferingRef: ref(false),
        playingRef: ref(false),
        pauseAskedRef: ref(false),
        seekUnifiedRef: ref((t: number) => {
          el.currentTime = t;
          setTime(t);
        }),
        playUnifiedRef: ref(() => {}),
      } as unknown as UseStanzaTransportLoopRefs;
      const { handleLocalMediaEnded } = useStanzaTransportLoop({
        refsRef: ref(refs),
        readLiveTransportTime: () => el.currentTime,
        getLocalMainMedia: () => el as HTMLMediaElement,
        setPlayback: () => {},
      });
      return (
        <>
          <button onClick={handleLocalMediaEnded}>end</button>
          <Suspense fallback={<p>blocked</p>}>
            <Page time={time} />
          </Suspense>
        </>
      );
    }
    render(<Host />);
    await act(async () => {
      fireEvent.click(screen.getByText('end'));
    });
    expect(el.currentTime).toBe(0);
    expect(screen.queryByText('blocked')).toBeNull();
  });
});

describe('StanzaLocalMainMedia pause', () => {
  function Host() {
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const [playback, setPlayback] = useState<StanzaPlaybackViewState>({
      currentTime: 0,
      duration: SONG_END,
      isPlaying: true,
      playbackRate: 1,
    });
    return (
      <>
        <output>{playback.isPlaying ? 'playing' : 'stopped'}</output>
        <StanzaLocalMainMedia
          songId="s"
          remountKey={0}
          localUrl="blob:x"
          isLocalVideo={false}
          videoRef={useRef(null)}
          audioRef={audioRef}
          knownHorizonSecRef={useRef(0)}
          setPlayback={setPlayback}
          onRequestPlay={() => {}}
          onRequestPause={() => {}}
          onMainPlay={() => {}}
          onMainPause={() => {}}
          onMainEnded={() => {}}
        />
      </>
    );
  }

  it.each([
    ['at the song end', { ended: true, paused: true }, 'playing'],
    [
      'that arrives after the song restarted',
      { ended: false, paused: false },
      'playing',
    ],
    ['by the listener', { ended: false, paused: true }, 'stopped'],
  ])('%s leaves the song %j -> %s', (_when, state, expected) => {
    render(<Host />);
    const audio = screen.getByLabelText('Local audio track');
    for (const [key, value] of Object.entries(state))
      Object.defineProperty(audio, key, { value });
    fireEvent.pause(audio);
    expect(screen.getByRole('status')).toHaveTextContent(expected);
  });
});
