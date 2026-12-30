import type { Page } from '@playwright/test';

/**
 * A stand-in for the YouTube IFrame player, with the state order and clock measured on the real one
 * (headless Chromium, 2026-12): Play, and every seek while playing, goes to BUFFERING within 20 ms
 * and holds the clock still for about 270 ms. The first reading after PLAYING is already 0.1-0.2 s
 * further on, because the music started before the page heard about it.
 *
 * Tests that only need YouTube to be absent should leave it blocked; this is for behaviour that
 * depends on how the player starts, stops and keeps time.
 */
export const FAKE_YT_FIRST_READING_SEC = 0.19;

/** The part of the player a test probe reads, shaped like a media element. */
export interface FakeYouTubeMedia {
  readonly currentTime: number;
  readonly paused: boolean;
  readonly seeking: boolean;
  readonly playbackRate: number;
  /** 0 to 100, as last set by the app. */
  readonly volume: number;
}

declare global {
  interface Window {
    __fakeYouTubeMedia?: FakeYouTubeMedia;
    /** Press Play or Pause inside the video itself: the app only hears state events. */
    __fakeYouTubePressInVideo?: () => void;
    /** Run out of data where it is, as on a slow connection: load, then carry on. */
    __fakeYouTubeStall?: () => void;
    /** Set once a stall has run. */
    __fakeYouTubeStalled?: boolean;
    /** While true, a video that starts to load keeps loading, however slow the machine is. */
    __fakeYouTubeHoldLoading?: boolean;
    /** Set true before the page opens, and the player is not ready until the test calls the next one. */
    __fakeYouTubeHoldReady?: boolean;
    __fakeYouTubeBecomeReady?: () => void;
    /** Draw no frame for this long after each time the player says it plays, as a slow page does. */
    __fakeYouTubeNoFramesMs?: number;
  }
}

function installFakeYouTube(options: {
  durationSec: number;
  firstReadingSec: number;
}): void {
  const { durationSec, firstReadingSec } = options;
  const State = {
    UNSTARTED: -1,
    ENDED: 0,
    PLAYING: 1,
    PAUSED: 2,
    BUFFERING: 3,
    CUED: 5,
  };
  type Events = { onReady?: () => void; onStateChange?: (e: unknown) => void };

  let noFramesUntil = 0;
  const nativeFrame = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (run) =>
    nativeFrame((at) => {
      if (performance.now() < noFramesUntil) window.requestAnimationFrame(run);
      else run(at);
    });

  class Player {
    private state = State.CUED;
    private position = 0;
    private playingSince = 0;
    private staleUntil = 0;
    private starts = 0;
    private rate = 1;
    private volume = 100;
    private knowsLength = true;
    private timers: number[] = [];
    private readonly events: Events;

    constructor(elementId: string, playerOptions: { events?: Events }) {
      this.events = playerOptions.events ?? {};
      const frame = document.createElement('iframe');
      frame.title = 'Stand-in YouTube player';
      document.getElementById(elementId)?.replaceWith(frame);
      const read = {
        time: () => this.getCurrentTime(),
        state: () => this.state,
        rate: () => this.rate,
        volume: () => this.volume,
      };
      window.__fakeYouTubeMedia = {
        get currentTime() {
          return read.time();
        },
        get paused() {
          return (
            read.state() !== State.PLAYING && read.state() !== State.BUFFERING
          );
        },
        /** Loading: it will play, and its clock holds still. */
        get seeking() {
          return read.state() === State.BUFFERING;
        },
        get playbackRate() {
          return read.rate();
        },
        get volume() {
          return read.volume();
        },
      };
      window.__fakeYouTubePressInVideo = () =>
        this.state === State.PLAYING || this.state === State.BUFFERING
          ? this.pauseVideo()
          : this.playVideo();
      window.__fakeYouTubeStall = () => {
        this.cancelTimers();
        this.position = this.getCurrentTime();
        this.enter(State.BUFFERING);
        window.__fakeYouTubeStalled = true;
        this.playAfter(270, 0.02);
      };
      if (window.__fakeYouTubeHoldReady) {
        this.knowsLength = false;
        window.__fakeYouTubeBecomeReady = () => {
          this.knowsLength = true;
          this.events.onReady?.();
        };
      } else this.later(50, () => this.events.onReady?.());
    }

    private later(ms: number, run: () => void): void {
      this.timers.push(window.setTimeout(run, ms));
    }

    private cancelTimers(): void {
      this.timers.forEach((id) => window.clearTimeout(id));
      this.timers = [];
    }

    private enter(state: number): void {
      this.state = state;
      if (state === State.PLAYING)
        noFramesUntil =
          performance.now() + (window.__fakeYouTubeNoFramesMs ?? 0);
      this.events.onStateChange?.({ data: state });
    }

    private start(): void {
      this.cancelTimers();
      const fresh = this.state === State.CUED;
      if (fresh) this.later(15, () => this.enter(State.UNSTARTED));
      this.later(20, () => this.enter(State.BUFFERING));
      if (window.__fakeYouTubeHoldLoading) return;
      this.playAfter(290, firstReadingSec);
    }

    private playAfter(ms: number, aheadSec: number): void {
      // Measured: now and then the new time shows a frame or two before the player says PLAYING.
      const timeFirst = this.starts++ % 2 === 1;
      if (timeFirst) this.later(ms - 40, () => (this.position += aheadSec));
      this.later(ms, () => {
        if (!timeFirst) this.position += aheadSec;
        this.playingSince = performance.now();
        this.enter(State.PLAYING);
        const left = (durationSec - this.position) / this.rate;
        this.later(left * 1000, () => {
          this.position = durationSec;
          this.enter(State.ENDED);
        });
      });
    }

    playVideo(): void {
      if (this.state === State.PLAYING || this.state === State.BUFFERING)
        return;
      this.start();
    }

    pauseVideo(): void {
      this.cancelTimers();
      this.position = this.getCurrentTime();
      this.later(6, () => this.enter(State.PAUSED));
    }

    seekTo(seconds: number): void {
      // Measured: a video that has not played yet still says 0 for 50-100 ms after this.
      if (this.state === State.CUED || this.state === State.UNSTARTED)
        this.staleUntil = performance.now() + 80;
      this.position = Math.min(seconds, durationSec);
      this.playingSince = performance.now();
      // Only a paused video stays put: a cued one starts to play, as the real one does.
      if (this.state !== State.PAUSED) this.start();
    }

    getCurrentTime(): number {
      if (performance.now() < this.staleUntil) return 0;
      if (this.state !== State.PLAYING) return this.position;
      const played =
        ((performance.now() - this.playingSince) / 1000) * this.rate;
      return Math.min(durationSec, this.position + played);
    }

    setPlaybackRate(rate: number): void {
      this.position = this.getCurrentTime();
      this.playingSince = performance.now();
      this.rate = rate;
    }

    getDuration = () => (this.knowsLength ? durationSec : 0);
    getPlayerState = () => this.state;
    getPlaybackRate = () => this.rate;
    getVolume = () => this.volume;
    setVolume = (volume: number) => {
      this.volume = volume;
    };
    mute = () => undefined;
    unMute = () => undefined;
    destroy = () => this.cancelTimers();
  }

  const w = window as unknown as {
    YT: unknown;
    onYouTubeIframeAPIReady?: () => void;
  };
  w.YT = { Player, PlayerState: State };
  w.onYouTubeIframeAPIReady?.();
}

/** Serve the stand-in in place of YouTube's own script. Call before opening the page. */
export async function routeFakeYouTube(
  page: Page,
  durationSec: number
): Promise<void> {
  const options = { durationSec, firstReadingSec: FAKE_YT_FIRST_READING_SEC };
  await page.route('https://www.youtube.com/iframe_api', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `(${installFakeYouTube.toString()})(${JSON.stringify(options)});`,
    })
  );
}
