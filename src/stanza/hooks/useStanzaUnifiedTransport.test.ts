// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  useStanzaUnifiedTransport,
  type UseStanzaUnifiedTransportOptions,
} from './useStanzaUnifiedTransport';

/** An uploaded song playing at 1 s, and what the drums and the click are told, with its state then. */
function playing() {
  const media = {
    currentTime: 1,
    duration: 60,
    paused: false,
    playbackRate: 1,
  };
  const told: { what: string; currentTime: number }[] = [];
  const tell = (what: string) => () =>
    void told.push({ what, currentTime: media.currentTime });
  const element = Object.assign(media, {
    pause: () => {
      media.paused = true;
      told.push({ what: 'element paused', currentTime: media.currentTime });
    },
  });
  const given: Partial<UseStanzaUnifiedTransportOptions> = {
    usesYoutubeTransport: false,
    getLocalMainMedia: () => element as unknown as HTMLMediaElement,
    setPlayback: vi.fn(),
    durationRef: { current: 60 },
    seekDisplayRafRef: { current: 0 },
    stemAudioRefs: { current: new Map() },
    accompanimentRef: {
      current: { seeking: tell('seek'), pausing: tell('pause') },
    },
  };
  // Every other option is a ref with nothing in it, the same one on every render.
  const options = new Proxy(given, {
    get: (target, name) =>
      ((target as Record<PropertyKey, unknown>)[name] ??= { current: null }),
  }) as UseStanzaUnifiedTransportOptions;
  const { result } = renderHook(() => useStanzaUnifiedTransport(options));
  return { transport: result.current, told };
}

it('tells the drums and the click of a seek at once, with the song already sent there', () => {
  const { transport, told } = playing();
  transport.seekUnified(4, { flushPlaybackState: true });
  expect(told).toEqual([{ what: 'seek', currentTime: 4 }]);
});

it('stops the drums and the click as it pauses, not when the page shows it', () => {
  const { transport, told } = playing();
  transport.pauseUnified();
  expect(told.map((t) => t.what)).toEqual(['pause', 'element paused']);
});
