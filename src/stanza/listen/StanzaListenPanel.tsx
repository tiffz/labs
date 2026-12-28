/**
 * Listen for tempo on a YouTube song (beta): share this tab, play, and the tempo appears.
 *
 * Owns: the browser prompt, the listening session, detection at 20, 30 and 40 s heard, stopping once sure.
 * Does not own: saving, playback, or silencing the click while it listens. The parent does those.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Button from '@mui/material/Button';
import { analyzeBeat } from '../../shared/beat/findTheBeatAnalyzer';
import { heardOnsets, type StanzaHeardOnsets } from './stanzaListenBeats';
import {
  judgeBeat,
  trainingSpan,
  type StanzaBeatVerdict,
} from './stanzaBeatConfidence';
import type { StanzaBeatGrid } from './stanzaBeatFixes';
import {
  StanzaListenError,
  startTabListener,
  type StanzaHeardAudio,
  type StanzaTabListener,
} from './stanzaTabListen';

export interface StanzaListenResult extends StanzaBeatVerdict {
  onsets: StanzaHeardOnsets;
}

export interface StanzaListenPanelProps {
  getMediaTime: () => number;
  isPlaying: () => boolean;
  getPlaybackRate: () => number;
  /** Silence the click and drums, so Stanza does not hear itself. */
  onListeningChange: (listening: boolean) => void;
  /** Permission given: play at normal speed. */
  onStartPlayback: () => void;
  onResult: (result: StanzaListenResult) => void;
  /** It ended with no tempo, and why. */
  onNoTempo?: (reason: StanzaListenProblem) => void;
  onTapInstead: () => void;
  onTypeInstead: () => void;
  onCancel?: () => void;
}

const LISTEN_SEC = 40;
/** Seconds heard at which to look for a tempo; the last one finishes. */
const CHECK_AT_SEC = [20, 30, LISTEN_SEC];
/**
 * A sure answer still waits for this much. Two listens to one song differ by up to 0.15 BPM after
 * 20 s and 0.07 after 30: over four minutes, a third of a beat against a tenth.
 */
const ENOUGH_SEC = 30;
/** Playing this long with nothing new heard: a short loop, a slowed song or a stuck player. */
const STALL_MS = 25_000;
const PAUSE_LIMIT_MS = 60_000;
const POLL_MS = 400;
/** Quieter than this at its loudest is silence, not music. */
const SILENCE_PEAK = 0.01;
const MIN_BEATS = 8;

type Phase =
  | { name: 'idle'; problem?: string }
  | { name: 'asking' }
  | {
      name: 'listening';
      heardSec: number;
      bpm: number | null;
      paused: boolean;
    };

const PROBLEMS = {
  declined:
    'Stanza needs the tab shared to hear the song. Try again, or tap the tempo.',
  'no-audio':
    'The tab was shared without its sound. Try again with tab audio turned on.',
  failed: "Couldn't start listening. Try again, or tap the tempo.",
  silent: "Stanza can't hear the song. Check that the video isn't muted.",
  'no-beat': "Couldn't find a steady beat. Try a part with drums, or tap it.",
  broken:
    'Stanza needs 30 seconds of the song without a break, at 1× speed. Turn off looping and try again.',
  paused: 'Listening stopped because the song was paused. Try again.',
  stopped:
    'Sharing stopped before Stanza was sure of the tempo. Try again, or tap it.',
} as const;
export type StanzaListenProblem = keyof typeof PROBLEMS;

const isSilent = (heard: StanzaHeardAudio) =>
  !heard.samples.some((s) => Math.abs(s) > SILENCE_PEAK);

/** The detector's reading of the sound between two song times. */
async function detect(
  heard: StanzaHeardAudio,
  fromSec: number,
  toSec: number
): Promise<StanzaBeatGrid | null> {
  const at = (sec: number) =>
    Math.round((sec - heard.startSec) * heard.sampleRate);
  const samples = heard.samples.subarray(Math.max(0, at(fromSec)), at(toSec));
  const buffer = new AudioBuffer({
    length: samples.length,
    sampleRate: heard.sampleRate,
    numberOfChannels: 1,
  });
  buffer.getChannelData(0).set(samples);
  const beat = await analyzeBeat(buffer);
  if (!(beat.bpm >= 40 && beat.bpm <= 280) || beat.beats.length < MIN_BEATS)
    return null;
  return { bpm: beat.bpm, anchorSec: fromSec + beat.beats[0]! };
}

/** A tempo only once it predicts music it has not heard. A guess that changes costs trust. */
async function listen(
  heard: StanzaHeardAudio
): Promise<StanzaListenResult | null> {
  const end = heard.startSec + heard.samples.length / heard.sampleRate;
  const { from, to } = trainingSpan(heard.startSec, end);
  const onsets = heardOnsets(heard);
  const verdict = judgeBeat(onsets, await detect(heard, from, to));
  return verdict?.sure ? { ...verdict, onsets } : null;
}

export default function StanzaListenPanel({
  getMediaTime,
  isPlaying,
  getPlaybackRate,
  onListeningChange,
  onStartPlayback,
  onResult,
  onNoTempo,
  onTapInstead,
  onTypeInstead,
  onCancel,
}: StanzaListenPanelProps) {
  const [phase, setPhase] = useState<Phase>({ name: 'idle' });
  const listenerRef = useRef<StanzaTabListener | null>(null);
  const mainRef = useRef<HTMLButtonElement | null>(null);
  // Each step replaces the button that led to it. Without this, focus falls to the page.
  useEffect(() => {
    if (phase.name !== 'asking' && document.activeElement === document.body)
      mainRef.current?.focus({ preventScroll: true });
  }, [phase.name]);
  const aliveRef = useRef(true);
  const latest = useRef({
    getPlaybackRate,
    getMediaTime,
    isPlaying,
    onListeningChange,
    onResult,
    onNoTempo,
  });
  useEffect(() => {
    latest.current = {
      getPlaybackRate,
      getMediaTime,
      isPlaying,
      onListeningChange,
      onResult,
      onNoTempo,
    };
  });

  const end = useCallback((problem?: StanzaListenProblem) => {
    listenerRef.current?.stop();
    listenerRef.current = null;
    latest.current.onListeningChange(false);
    if (aliveRef.current) {
      setPhase({ name: 'idle', problem: problem && PROBLEMS[problem] });
      if (problem) latest.current.onNoTempo?.(problem);
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (listenerRef.current) end();
    };
  }, [end]);

  const listening = phase.name === 'listening';
  useEffect(() => {
    if (!listening) return;
    let next = 0;
    let busy = false;
    let sure: StanzaListenResult | null = null;
    let most = 0;
    let movedAt = performance.now();
    let playedAt = performance.now();
    const finish = (problem: StanzaListenProblem) => {
      const result = sure;
      end(result ? undefined : problem);
      if (result) latest.current.onResult(result);
    };
    const id = window.setInterval(() => {
      const listener = listenerRef.current;
      if (!listener || busy) return;
      const now = performance.now();
      const paused = !latest.current.isPlaying();
      const heardSec = listener.heardSec();
      if (heardSec > most + 0.2) {
        most = heardSec;
        movedAt = now;
      }
      if (paused) movedAt = now;
      else playedAt = now;
      setPhase((p) =>
        p.name === 'listening' ? { ...p, heardSec, paused } : p
      );
      if (now - playedAt > PAUSE_LIMIT_MS) {
        finish('paused');
        return;
      }
      if (now - movedAt > STALL_MS) {
        finish('broken');
        return;
      }
      if (heardSec < CHECK_AT_SEC[next]!) return;
      const heard = listener.heard();
      if (!heard) return;
      const last = next === CHECK_AT_SEC.length - 1;
      next += 1;
      if (isSilent(heard)) {
        end('silent');
        return;
      }
      busy = true;
      void listen(heard)
        .catch((err: unknown) => {
          console.warn('[Stanza] Listening could not read a tempo', err);
          return null;
        })
        .then((result) => {
          busy = false;
          movedAt = performance.now();
          // Stopped, or another session, while it worked.
          if (listenerRef.current !== listener) return;
          sure = result ?? sure;
          if (last || (result && heardSec >= ENOUGH_SEC)) {
            finish('no-beat');
          } else if (result) {
            setPhase((p) =>
              p.name === 'listening' ? { ...p, bpm: result.bpm } : p
            );
          }
        });
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [listening, end]);

  const start = async () => {
    setPhase({ name: 'asking' });
    latest.current.onListeningChange(true);
    try {
      const listener = await startTabListener({
        getMediaTime: () => latest.current.getMediaTime(),
        isPlaying: () => latest.current.isPlaying(),
        getPlaybackRate: () => latest.current.getPlaybackRate(),
        onEnded: () => end('stopped'),
      });
      if (!aliveRef.current) {
        listener.stop();
        latest.current.onListeningChange(false);
        return;
      }
      listenerRef.current = listener;
      setPhase({ name: 'listening', heardSec: 0, bpm: null, paused: false });
      onStartPlayback();
    } catch (err) {
      end(err instanceof StanzaListenError ? err.kind : 'failed');
    }
  };

  if (phase.name === 'listening') {
    const { bpm, heardSec, paused } = phase;
    return (
      <div className="stanza-listen">
        <div className="stanza-listen__row" aria-live="polite">
          <span className="stanza-listen__bpm">
            {bpm ? bpm.toFixed(1) : '--'}
          </span>
          <span className="stanza-listen__unit">BPM</span>
          <span className="stanza-listen__note">
            {paused
              ? 'Paused. Press play to go on.'
              : bpm
                ? 'Nearly done'
                : 'Listening'}
          </span>
        </div>
        <progress
          className="stanza-listen__progress"
          max={LISTEN_SEC}
          value={Math.min(LISTEN_SEC, heardSec)}
          aria-label="Listening progress"
        />
        <div className="stanza-listen__row">
          <Button
            className="stanza-btn-pill"
            size="small"
            color="inherit"
            ref={mainRef}
            onClick={() => end()}
          >
            Stop listening
          </Button>
        </div>
      </div>
    );
  }

  const problem = phase.name === 'idle' ? phase.problem : undefined;
  return (
    <div className="stanza-listen">
      {problem ? (
        <p className="stanza-listen__problem" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="stanza-listen__row">
        <Button
          className="stanza-btn-pill"
          variant="contained"
          disableElevation
          ref={mainRef}
          disabled={phase.name === 'asking'}
          onClick={() => void start()}
        >
          Listen for tempo
        </Button>
        <Button
          className="stanza-btn-pill"
          color="inherit"
          onClick={onTapInstead}
        >
          Tap it
        </Button>
        <Button
          className="stanza-btn-pill"
          color="inherit"
          onClick={onTypeInstead}
        >
          Type it
        </Button>
        {onCancel ? (
          <Button
            className="stanza-btn-pill"
            color="inherit"
            onClick={onCancel}
          >
            Cancel
          </Button>
        ) : null}
      </div>
      <p className="stanza-listen__hint">
        <span className="stanza-listen__beta">Beta</span> Takes about 30
        seconds. Your browser will ask to share this tab. No audio is saved.
      </p>
    </div>
  );
}
