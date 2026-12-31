import { test, expect, type Page } from '../labsTest';
import { installAudioBufferTap } from '../helpers/audioBufferTap';
import { clickStanzaLibraryCard } from '../helpers/stanzaLibrary';
import {
  FAKE_YT_FIRST_READING_SEC,
  routeFakeYouTube,
} from '../helpers/fakeYouTubePlayer';
import {
  STANZA_E2E_SECTION_BEATS_SONG_TITLE,
  STANZA_E2E_YOUTUBE_BEATS_SONG_TITLE,
} from '../../src/stanza/e2e/stanzaE2eBootstrap';

/**
 * CUJ-005 (src/stanza/CUJs.md): practise a song with the metronome and drums locked to the
 * recording, checked by what reaches the speaker.
 *
 * Timing itself is covered by `src/shared/audio/platform/hooks/playbackTiming.fuzz.test.ts`, which
 * plays the same schedulers through random songs, seeks, loops, stalls and speeds. These few cases
 * prove Stanza hands them the player's real clock, state, loop, speed and events.
 */

interface ScheduledHit {
  sample: string;
  /** Song time the hit sounds at, in seconds. */
  songTime: number;
  /** When the hit sounds, in seconds on the page clock (`performance.now()`). */
  soundsAt: number;
}

/** One reading of the media clock while playing: [page clock s, media s]. */
type ClockReading = [number, number];

declare global {
  interface Window {
    __stanzaHits?: ScheduledHit[];
    __stanzaClock?: ClockReading[];
  }
}

interface ProbeOptions {
  /** Draw no frame for this long after each time a local song says it plays, as a slow page does. */
  noFramesMs?: number;
}

async function installAudioProbe(
  page: Page,
  { noFramesMs = 0 }: ProbeOptions = {}
): Promise<void> {
  await installAudioBufferTap(page, { labelCreatedBuffersAs: 'made click' });
  await page.addInitScript((noFrames) => {
    localStorage.setItem('STANZA_E2E_HOOKS', '1');
    window.__stanzaHits = [];
    window.__stanzaClock = [];
    const media = () =>
      window.__fakeYouTubeMedia ??
      document.querySelector<HTMLAudioElement>('audio.stanza-local-audio');
    // The media clock, every few ms and not by frames: a page that draws nothing still has one.
    setInterval(() => {
      const m = media();
      if (m && !m.paused && !m.seeking) {
        window.__stanzaClock!.push([performance.now() / 1000, m.currentTime]);
      }
    }, 4);
    if (noFrames) {
      let until = 0;
      document.addEventListener(
        'playing',
        () => (until = performance.now() + noFrames),
        true
      );
      const nativeFrame = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (run) =>
        nativeFrame((at) => {
          if (performance.now() < until) window.requestAnimationFrame(run);
          else run(at);
        });
    }
    // A hit stopped before its start time never sounds: a pause, seek or retune called it off.
    const queued = new WeakMap<
      AudioBufferSourceNode,
      { hit: ScheduledHit; startAt: number }
    >();
    const tap = window.__labsAudioTap!;
    tap.onStart((event) => {
      const m = media();
      const now = event.context.currentTime;
      if (m && !m.paused) {
        const startAt = event.when;
        const hit = {
          sample: event.sample,
          songTime: m.currentTime + (startAt - now) * m.playbackRate,
          soundsAt: performance.now() / 1000 + (startAt - now),
        };
        window.__stanzaHits!.push(hit);
        queued.set(event.node, { hit, startAt });
      }
    });
    tap.onStop((event) => {
      const entry = queued.get(event.node);
      if (entry && event.when <= entry.startAt) {
        window.__stanzaHits = window.__stanzaHits!.filter(
          (h) => h !== entry.hit
        );
      }
    });
  }, noFramesMs);
}

/** The songs run at 120 BPM from 0, with a drum and a click on every beat. */
const BEAT_SEC = 60 / 120;
/** The media clock and the audio clock are read a few ms apart; a missed beat is 500 ms out. */
const TOLERANCE_SEC = 0.03;
/**
 * How late every drum sample arrives, as on a cold first load. Long enough that Play is
 * always pressed before they decode: Stanza must wait for them, or beat 1 is lost.
 */
const SAMPLE_DELAY_MS = 400;
/**
 * How far beat 1 of a loop pass may sound ahead of the music: read jitter only. It is held until the
 * media clock is really playing, so an early one was timed from the seek or the creep after it.
 */
const WRAP_EARLY_SEC = 0.03;
/**
 * How far behind it may sound. Late is the price of never guessing, and the choice over skipping it
 * on a slow page. Measured on a Mac, up to 3x CPU throttle: 60 to 79 ms late
 * over 76 wraps on the production build, 60 to 119 ms over 36 on the dev server.
 */
const WRAP_LATE_SEC = 0.2;
/**
 * How far beat 1 may sound from the moment the page sees the song start. A plain start trusts the
 * media clock's first motion, and how long before the music that comes is up to the machine: 49-94 ms
 * on Linux, at most 41 ms on a Mac (measured). So the page's clock is the judge, not the music.
 * Measured against it over 30 starts each: 6 ms early to 22 ms late at 1x CPU, 45 early to 38 late
 * at 4x throttle.
 */
const START_TOLERANCE_SEC = 0.08;
/**
 * The drum samples, by name. A production build adds an 8-character hash
 * (`dum-ByyThUrk.wav`); without it here the prod lane never delayed them and so never tested this.
 */
const SAMPLE_URL = /\/(?:dum|tak|ka|slap2)(?:-[\w-]{8})?\.wav/;

type SeedHook = 'seedSongWithSectionBeats' | 'seedSongWithYoutubeBeats';

async function openSeededSong(
  page: Page,
  seed: SeedHook,
  title: string
): Promise<void> {
  await page.route(SAMPLE_URL, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, SAMPLE_DELAY_MS));
    await route.fallback();
  });
  await page.goto('/stanza/');
  await page.waitForFunction(
    () => (window as Window & { __stanzaE2e?: unknown }).__stanzaE2e != null
  );
  await page.evaluate(async (hook) => {
    const w = window as Window & {
      __stanzaE2e?: Record<SeedHook, () => Promise<string>>;
    };
    await w.__stanzaE2e![hook]();
  }, seed);
  await clickStanzaLibraryCard(page, title);
  await expect(page.locator('.stanza-playback-stack')).toBeVisible({
    timeout: 15_000,
  });
}

/**
 * Sections that start on a beat (fixture: Verse is 2-4 s at 120 BPM). Measured on a real song
 * before the fix: looping a section played the NEXT section's beat 1 at the loop end and this
 * section's beat 1 after the wrap, both 30-110 ms before the music came back; playing from the
 * section start lost beat 1.
 *
 * "When the music restarts" is read off the media clock once it runs steadily, extrapolated back to
 * the section start. Right after a seek the clock reads the target while it is still seeking, then
 * runs a few ms ahead before it settles, so no single early reading can be trusted.
 */
const VERSE_START_SEC = 2;
const VERSE_END_SEC = 4;
const SONG_END_SEC = 8;
const SAMPLES = ['dum.wav', 'made click'] as const;
/** Hits within this of a restart are that restart's downbeat, or a stray copy of it. */
const DOWNBEAT_WINDOW_SEC = 0.4;

/** Page-clock time the media clock passed `songSec`, by its steady readings just after it. */
function steadyCrossing(
  readings: ClockReading[],
  songSec: number
): number | null {
  const offsets = readings
    // Up to 1 s past the point, so a slow page with sparse readings still has a few.
    .filter(([, media]) => media > songSec + 0.15 && media < songSec + 1)
    .map(([at, media]) => at - media)
    .sort((a, b) => a - b);
  if (offsets.length < 2) return null;
  return songSec + offsets[Math.floor(offsets.length / 2)];
}

/** Split the clock trace into passes at every jump back (a loop wrap). */
function passes(readings: ClockReading[]): ClockReading[][] {
  const out: ClockReading[][] = [[]];
  for (const reading of readings) {
    const pass = out[out.length - 1];
    const last = pass[pass.length - 1];
    if (last && reading[1] < last[1] - 0.5) out.push([]);
    out[out.length - 1].push(reading);
  }
  return out.filter((pass) => pass.length > 0);
}

/** Each sample sounds exactly once near `restartAt`, at most `early` before it and `late` after. */
function expectOneDownbeat(
  hits: ScheduledHit[],
  restartAt: number,
  { early, late }: { early: number; late: number },
  label: string
): void {
  for (const sample of SAMPLES) {
    const near = hits
      .filter(
        (h) =>
          h.sample === sample &&
          Math.abs(h.soundsAt - restartAt) < DOWNBEAT_WINDOW_SEC
      )
      .map((h) => Math.round((h.soundsAt - restartAt) * 1000));
    const what = `${label}: ${sample} at ${near.join(', ')} ms from the music`;
    expect(near, what).toHaveLength(1);
    expect(near[0] / 1000, what).toBeGreaterThan(-early);
    expect(near[0] / 1000, what).toBeLessThan(late);
  }
}

/** Each sample sounds once at a start, by the time the page's own clock left `songSec`. */
function expectBeatAsClockStarts(
  hits: ScheduledHit[],
  clock: ClockReading[],
  songSec: number,
  late: number
): void {
  const moved = clock.findIndex(([, song]) => song > songSec + 0.001);
  expect(moved, 'the reading that shows the song moving').toBeGreaterThan(-1);
  const movedAt = clock[moved][0];
  // It moved somewhere between two readings.
  const stillAt = clock[Math.max(0, moved - 1)][0];
  for (const sample of SAMPLES) {
    const near = hits
      .filter(
        (h) =>
          h.sample === sample &&
          h.soundsAt > stillAt - DOWNBEAT_WINDOW_SEC &&
          h.soundsAt < movedAt + DOWNBEAT_WINDOW_SEC
      )
      .map((h) => h.soundsAt);
    const what = `start: ${sample} at ${near.map((at) => Math.round((at - movedAt) * 1000)).join(', ')} ms from the clock's first motion`;
    expect(near, what).toHaveLength(1);
    expect(near[0] - stillAt, what).toBeGreaterThan(-START_TOLERANCE_SEC);
    expect(near[0] - movedAt, what).toBeLessThan(late);
  }
}

async function openSection(
  page: Page,
  section = 'Verse',
  startSec = VERSE_START_SEC,
  probe: ProbeOptions = {}
): Promise<void> {
  await installAudioProbe(page, probe);
  await openSeededSong(
    page,
    'seedSongWithSectionBeats',
    STANZA_E2E_SECTION_BEATS_SONG_TITLE
  );
  await page
    .locator(`button[aria-label^="Section ${section}"]`)
    .first()
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.querySelector<HTMLAudioElement>('audio.stanza-local-audio')
            ?.currentTime
      )
    )
    .toBeCloseTo(startSec, 3);
}

/** The Chorus, as seeded, and the click on it that moves a playing song there. */
const CHORUS_START_SEC = 4;
async function jumpAhead(page: Page): Promise<void> {
  await page.locator('button[aria-label^="Section Chorus"]').first().click();
  // The song must jump: playing on would reach the Chorus too, on the same beat grid.
  await page.waitForFunction(
    (target) =>
      window.__stanzaClock!.some(([at, song], i, all) => {
        if (i === 0) return false;
        const [beforeAt, beforeSong] = all[i - 1];
        return song >= target && song - beforeSong - (at - beforeAt) > 1;
      }),
    CHORUS_START_SEC,
    { timeout: 20_000 }
  );
  await page.waitForFunction(
    (until) => (window.__stanzaClock!.at(-1)?.[1] ?? 0) > until,
    CHORUS_START_SEC + 1.1,
    { timeout: 20_000 }
  );
}

test.describe('Stanza metronome and drums on an uploaded song', () => {
  test('a looped section sounds one downbeat per pass, with the music', async ({
    page,
  }) => {
    await openSection(page);
    await page.getByRole('button', { name: 'Loop selection span' }).click();
    await page.locator('button.stanza-play-btn').click();
    const WRAPS = 2;
    await page.waitForFunction(
      (wraps) => {
        const clock = window.__stanzaClock!;
        let seen = 0;
        for (let i = 1; i < clock.length; i++)
          if (clock[i][1] < clock[i - 1][1] - 0.5) seen++;
        const last = clock[clock.length - 1];
        // Past the window `steadyCrossing` reads (up to 1 s after the 2 s restart): it has samples.
        return seen >= wraps && last != null && last[1] > 3.1;
      },
      WRAPS,
      { timeout: 30_000 }
    );
    const { hits, clock } = await page.evaluate(() => ({
      hits: window.__stanzaHits!,
      clock: window.__stanzaClock!,
    }));
    const wrapped = passes(clock).slice(1);
    expect(wrapped.length).toBeGreaterThanOrEqual(WRAPS);
    wrapped.forEach((pass, i) => {
      const restartAt = steadyCrossing(pass, VERSE_START_SEC);
      expect(restartAt, `pass ${i + 2} clock`).not.toBeNull();
      expectOneDownbeat(
        hits,
        restartAt!,
        { early: WRAP_EARLY_SEC, late: WRAP_LATE_SEC },
        `wrap ${i + 1}`
      );
    });
    // The loop end is the next section's beat 1: it belongs to a pass that never plays.
    for (const sample of SAMPLES) {
      expect(
        hits.filter(
          (h) => h.sample === sample && h.songTime > VERSE_END_SEC - 0.05
        ),
        `${sample} past the loop end`
      ).toHaveLength(0);
    }
  });

  /** Play on from the selected section until the song is `past`, and return what sounded. */
  async function playThrough(page: Page, past: number) {
    await page.getByRole('button', { name: 'Play through (loop off)' }).click();
    await page.locator('button.stanza-play-btn').click();
    await page.waitForFunction(
      (until) => (window.__stanzaClock!.at(-1)?.[1] ?? 0) > until,
      past,
      { timeout: 20_000 }
    );
  }
  const heard = (page: Page) =>
    page.evaluate(() => ({
      hits: window.__stanzaHits!,
      clock: window.__stanzaClock!,
    }));

  /*
   * Play waits for the samples, and re-renders the workspace: beat 1 at the start position was behind
   * the playhead by the time either layer looked. The media `play` event cues both, and the song's
   * own reports make them look before the page draws again.
   */
  for (const { name, noFramesMs, late } of [
    { name: '', noFramesMs: 0, late: START_TOLERANCE_SEC },
    // A layer that waited for a frame would sound it after the window.
    { name: ' while the page draws nothing', noFramesMs: 500, late: 0.4 },
  ]) {
    test(`playing from a section sounds its beat 1${name}`, async ({
      page,
    }) => {
      await openSection(page, 'Verse', VERSE_START_SEC, { noFramesMs });
      await playThrough(page, VERSE_START_SEC + 1.1);
      const { hits, clock } = await heard(page);
      expectBeatAsClockStarts(hits, clock, VERSE_START_SEC, late);
    });
  }

  test('at half speed the next beat is a full second away', async ({
    page,
  }) => {
    await openSection(page);
    await page
      .getByRole('button', { name: /Open menu to change speed/ })
      .click();
    await page
      .getByRole('group', { name: 'Common playback speed presets' })
      .getByRole('button', { name: '0.5×', exact: true })
      .click();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.querySelector<HTMLAudioElement>('audio.stanza-local-audio')
              ?.playbackRate
        )
      )
      .toBe(0.5);
    await playThrough(page, VERSE_START_SEC + 1.1);
    const { hits } = await heard(page);
    for (const sample of SAMPLES) {
      const beats = hits
        .filter((h) => h.sample === sample)
        .map((h) => (h.songTime - VERSE_START_SEC) / BEAT_SEC)
        .filter((beat) => beat > 0.6 && beat < 2.5);
      const what = `${sample} at beats ${beats.map((b) => b.toFixed(2)).join(', ')}`;
      expect(beats, what).toHaveLength(2);
      beats.forEach((beat, i) =>
        expect(Math.abs(beat - (i + 1)) * BEAT_SEC, what).toBeLessThan(
          TOLERANCE_SEC
        )
      );
    }
  });

  test('jumping ahead while it plays holds the beat for the music', async ({
    page,
  }) => {
    await openSection(page, 'Intro', 0);
    await playThrough(page, 0.7);
    await jumpAhead(page);
    const { hits, clock } = await heard(page);
    const restartAt = steadyCrossing(clock, CHORUS_START_SEC);
    expect(restartAt, 'clock after the jump').not.toBeNull();
    const landed = hits.filter((h) => h.songTime > CHORUS_START_SEC - 0.1);
    const tooSoon = landed.filter(
      (h) => h.soundsAt < restartAt! - WRAP_EARLY_SEC
    );
    expect(tooSoon, 'sounded before the music').toEqual([]);
    // The click that jumps also draws the page, which at 3x CPU throttle took 620-830 ms (measured).
    // By then beat 2 has passed, and a layer rightly leaves beat 1 out.
    const firstLook = clock.find(([, t]) => t >= CHORUS_START_SEC)![0];
    if (firstLook - restartAt! < 0.3) {
      expectOneDownbeat(
        landed,
        restartAt!,
        { early: WRAP_EARLY_SEC, late: DOWNBEAT_WINDOW_SEC },
        'jump ahead'
      );
    }
  });
});

/**
 * YouTube songs, which are most of what gets practised. The player holds its clock still for about
 * 270 ms at every start and loop wrap, then reads 0.1-0.2 s further on. Stanza took that hold for a
 * stop, so it missed beat 1 of every play and every loop pass (measured on the real player, 6 of 6
 * plays and 4 of 4 passes).
 */
test.describe('Stanza metronome and drums on a YouTube song', () => {
  /** Beat 1 can sound no sooner than the first reading that shows the music has started. */
  const YT_LATE_SEC = FAKE_YT_FIRST_READING_SEC + 0.1;
  const playButton = (page: Page) => page.locator('button.stanza-play-btn');
  const songPast = (page: Page, sec: number) =>
    page.waitForFunction(
      (until) => {
        const m = window.__fakeYouTubeMedia;
        return m != null && !m.paused && m.currentTime > until;
      },
      sec,
      { timeout: 20_000 }
    );
  const collect = (page: Page) =>
    page.evaluate(() => ({
      hits: window.__stanzaHits!,
      clock: window.__stanzaClock!,
    }));

  async function openYoutubeSong(page: Page): Promise<void> {
    await installAudioProbe(page);
    await routeFakeYouTube(page, SONG_END_SEC);
    await openSeededSong(
      page,
      'seedSongWithYoutubeBeats',
      STANZA_E2E_YOUTUBE_BEATS_SONG_TITLE
    );
    await page.waitForFunction(() => window.__fakeYouTubeMedia != null);
    await expect(playButton(page)).toBeEnabled();
  }

  /** Play and pause once: until then YouTube starts by itself on a seek. Then select the Verse. */
  async function openVersePaused(page: Page): Promise<void> {
    await openYoutubeSong(page);
    await playButton(page).click();
    await songPast(page, 0.4);
    // Pressed while a slow page still says Play, it plays on to the end of the song.
    await expect(playButton(page)).toHaveAccessibleName('Pause');
    await playButton(page).click();
    await page.waitForFunction(() => window.__fakeYouTubeMedia!.paused);
    await page.locator('button[aria-label^="Section Verse"]').first().click();
    await expect
      .poll(() => page.evaluate(() => window.__fakeYouTubeMedia!.currentTime))
      .toBeCloseTo(VERSE_START_SEC, 3);
    await page.evaluate(() => {
      window.__stanzaHits = [];
      window.__stanzaClock = [];
    });
  }

  function expectDownbeatAt(
    { hits, clock }: { hits: ScheduledHit[]; clock: ClockReading[] },
    songSec: number,
    label: string
  ): void {
    const startedAt = steadyCrossing(clock, songSec);
    expect(startedAt, `${label} clock`).not.toBeNull();
    expectOneDownbeat(
      hits,
      startedAt!,
      { early: TOLERANCE_SEC, late: YT_LATE_SEC },
      label
    );
    // The next beat is on time: a late beat 1 must not drag the rest with it.
    expectOneDownbeat(
      hits.filter((h) => h.soundsAt > startedAt! + YT_LATE_SEC),
      startedAt! + BEAT_SEC,
      { early: TOLERANCE_SEC, late: TOLERANCE_SEC },
      `${label}, beat 2`
    );
  }

  /*
   * Both layers used to look at the clock only when the page drew a frame. On a CI runner that came
   * 160 ms after the player said it was playing, and beat 1 was late by as much (run 52135544849).
   */
  test('beat 1 does not wait for a slow page to draw', async ({ page }) => {
    await openYoutubeSong(page);
    await page.evaluate(() => {
      window.__fakeYouTubeNoFramesMs = 200;
    });
    await playButton(page).click();
    await songPast(page, 1.1);
    expectDownbeatAt(await collect(page), 0, 'start on a slow page');
  });

  test('jumping ahead while it plays holds the beat for the music', async ({
    page,
  }) => {
    await openYoutubeSong(page);
    await playButton(page).click();
    await songPast(page, 0.7);
    await jumpAhead(page);
    const { hits, clock } = await collect(page);
    expectDownbeatAt(
      {
        hits: hits.filter((h) => h.songTime > CHORUS_START_SEC - 0.1),
        clock: clock.filter(([, t]) => t >= CHORUS_START_SEC),
      },
      CHORUS_START_SEC,
      'jump ahead'
    );
  });

  test('Play inside the video at a chosen section sounds only its beat 1', async ({
    page,
  }) => {
    await openYoutubeSong(page);
    await page.locator('button[aria-label^="Section Verse"]').first().click();
    await page.evaluate(() => window.__fakeYouTubePressInVideo!());
    await songPast(page, VERSE_START_SEC + 1.1);
    const { hits, clock } = await collect(page);
    expectDownbeatAt(
      { hits, clock: clock.filter(([, t]) => t >= VERSE_START_SEC) },
      VERSE_START_SEC,
      'section start in the video'
    );
    // The player says 0:00 for a moment first. The beat there must stay silent.
    expect(hits.filter((h) => h.songTime < VERSE_START_SEC - 0.05)).toEqual([]);
  });

  test('pausing while the video loads sounds nothing', async ({ page }) => {
    await openVersePaused(page);
    // Held, so the press lands while loading: a slow click once outlasted the real 270 ms.
    await page.evaluate(() => {
      window.__fakeYouTubeHoldLoading = true;
    });
    await playButton(page).click();
    await page.waitForFunction(() => window.__fakeYouTubeMedia!.seeking);
    await page.evaluate(() => window.__fakeYouTubePressInVideo!());
    await expect(playButton(page)).toHaveAccessibleName('Play');
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => window.__stanzaHits)).toEqual([]);
  });
});
