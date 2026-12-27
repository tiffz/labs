import { startTransition, useCallback, useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';

import { labsPlaybackSafeCall } from '../../shared/utils/labsPlaybackSafeCall';

import {
  readBestKnownMediaDurationSec,
  readMediaBufferedEndSec,
  readMediaSeekableEndSec,
  readPositiveFiniteMediaDurationSec,
  resolvePrematureMediaEndResume,
  STANZA_PREMATURE_RESUME_STALL_WINDOW_SEC,
} from '../utils/stanzaMediaDuration';
import type { DerivedSegment } from '../utils/segments';
import {
  isPastLoopWrapPoint,
  STANZA_LOOP_WRAP_TOLERANCE_SEC,
  STANZA_MIN_LOOP_SPAN_SEC,
  type StanzaPlaybackLoopMode,
} from '../utils/stanzaPlaybackLoop';
import type { StanzaPlaybackSnapshot } from '../utils/stanzaPlaybackStateMerge';
import { createStanzaLoopWrapGuard } from '../utils/stanzaLoopWrapGuard';
import { resolveEffectiveStanzaLoopMode } from '../utils/stanzaPlaybackFocus';
import { resolvePlayableWindowAnchors, type SkippedSegmentSet } from '../utils/stanzaSkippedSections';
import { evaluateStanzaTransportLoopTick, type StanzaSelectionSpan } from '../utils/stanzaTransportLoop';
import type { StanzaYouTubeController } from '../components/StanzaYouTubePlayer';

export type UseStanzaTransportLoopRefs = {
  playingRef: MutableRefObject<boolean>;
  /**
   * The listener pressed Pause and the player has not reported it yet. Nothing here may start the
   * song again meanwhile: a loop that restarts takes a frame, up to 0.46 s on a slow page.
   */
  pauseAskedRef: MutableRefObject<boolean>;
  timeRef: MutableRefObject<number>;
  durationRef: MutableRefObject<number>;
  /** Probed fingerprint / layout horizon — may exceed HTML5 metadata on VBR files. */
  knownHorizonSecRef: MutableRefObject<number>;
  loopModeRef: MutableRefObject<StanzaPlaybackLoopMode>;
  effectiveSelectionSpanRef: MutableRefObject<StanzaSelectionSpan | null>;
  segmentsRef: MutableRefObject<DerivedSegment[]>;
  skippedBySegmentIdRef: MutableRefObject<SkippedSegmentSet>;
  hasAnySkippedSectionRef: MutableRefObject<boolean>;
  isYoutubeRef: MutableRefObject<boolean>;
  /** YouTube is loading: `playingRef` says playing, but its clock holds still. */
  ytBufferingRef: MutableRefObject<boolean>;
  lastUserEnteredSectionIdRef: MutableRefObject<string | null>;
  seekUnifiedRef: MutableRefObject<(tRaw: number, opts?: { flushPlaybackState?: boolean }) => void>;
  playUnifiedRef: MutableRefObject<() => void>;
  pauseStemAudiosRef: MutableRefObject<() => void>;
  ytControllerRef: MutableRefObject<StanzaYouTubeController | null>;
  transposeMirrorStopRef: MutableRefObject<(() => void) | null>;
  transposeStemBusStopRef: MutableRefObject<(() => void) | null>;
};

export type UseStanzaTransportLoopOptions = {
  refsRef: MutableRefObject<UseStanzaTransportLoopRefs>;
  readLiveTransportTime: () => number;
  getLocalMainMedia: () => HTMLMediaElement | null;
  setPlayback: Dispatch<SetStateAction<StanzaPlaybackSnapshot>>;
};

export function useStanzaTransportLoop(opts: UseStanzaTransportLoopOptions): {
  /** Wraps if the loop mode says so. True when playback goes on from the loop start. */
  handleLoopAtMediaEnd: () => boolean;
  handleLocalMediaEnded: () => void;
} {
  const { refsRef, readLiveTransportTime, getLocalMainMedia, setPlayback } = opts;
  const loopWrapPrevTimeRef = useRef<number | null>(null);
  /** One warn per stall episode, reset when the clock recovers. */
  const loggedClockStallRef = useRef(false);
  const loopWrapStallFramesRef = useRef(0);
  const loopWrapGuardRef = useRef(createStanzaLoopWrapGuard());
  /**
   * `seekTo` of the last premature-end resume, so a media element that cannot advance past
   * its own hard `duration` (Drive mp4 whose container end is shorter than the decoded
   * horizon) stops at its authoritative end instead of an endless `ended`→resume→clamp loop.
   * Cleared during normal advancing playback so a new song/position is never blocked.
   */
  const lastPrematureResumeTargetRef = useRef<number | null>(null);
  /** Media element the guard's target belongs to — a new element means a new song/source. */
  const prematureResumeMediaElRef = useRef<HTMLMediaElement | null>(null);

  const playUnlessPauseAsked = useCallback(() => {
    const refs = refsRef.current;
    if (!refs.pauseAskedRef.current) refs.playUnifiedRef.current();
  }, [refsRef]);

  const performLoopWrap = useCallback((seekTarget: number) => {
    if (!loopWrapGuardRef.current.tryPerform()) return;
    // The seek runs now. Only the render it asks for is a transition: beat 1 is due within 100 ms,
    // and an urgent render of the page would hold it up.
    startTransition(() => {
      refsRef.current.seekUnifiedRef.current(seekTarget, { flushPlaybackState: true });
    });
    // The song's end paused the element. Restart it now: a frame can be 200-460 ms away on a slow
    // page (measured on CI), all of it silence.
    const main = refsRef.current.isYoutubeRef.current ? null : getLocalMainMedia();
    if (main?.paused) playUnlessPauseAsked();
    else requestAnimationFrame(playUnlessPauseAsked);
    loopWrapPrevTimeRef.current = null;
    loopWrapStallFramesRef.current = 0;
  }, [getLocalMainMedia, playUnlessPauseAsked, refsRef]);

  const resolveReportedTransportDuration = useCallback((): number => {
    const refs = refsRef.current;
    let d = Math.max(refs.durationRef.current, refs.knownHorizonSecRef.current);
    if (!refs.isYoutubeRef.current) {
      const el = getLocalMainMedia();
      const fd = el ? readBestKnownMediaDurationSec(el) : null;
      if (fd != null) d = Math.max(d, fd);
    }
    return d;
  }, [getLocalMainMedia, refsRef]);

  /**
   * Local `<audio>` / `<video>` `ended` — resume past premature metadata ends when we have
   * evidence (decoded/fingerprint horizon or longer seekable/buffered), else loop wrap.
   */
  const tryResumePastPrematureLocalEnd = useCallback((): boolean => {
    if (refsRef.current.isYoutubeRef.current || refsRef.current.pauseAskedRef.current) return false;
    const el = getLocalMainMedia();
    if (!el) return false;
    const t = Number.isFinite(el.currentTime) ? el.currentTime : refsRef.current.timeRef.current;
    const reported = readPositiveFiniteMediaDurationSec(el);
    const knownHorizon = Math.max(
      refsRef.current.knownHorizonSecRef.current,
      refsRef.current.durationRef.current,
    );
    const resume = resolvePrematureMediaEndResume({
      currentTime: t,
      reportedDuration: reported,
      seekableEnd: readMediaSeekableEndSec(el),
      bufferedEnd: readMediaBufferedEndSec(el),
      knownHorizonSec: knownHorizon > 0 ? knownHorizon : null,
      previousResumeTargetSec: lastPrematureResumeTargetRef.current,
    });
    if (!resume) {
      // Element reached its authoritative end (or cannot advance past it). Let it stop.
      // Keep the target: if the element re-fires `ended` at the same freeze, the guard must
      // trip again. The transport tick clears the target on genuine motion (advance / earlier
      // landing / element swap / pause), so a later premature end elsewhere still resumes.
      return false;
    }
    lastPrematureResumeTargetRef.current = resume.seekTo;
    prematureResumeMediaElRef.current = el;

    refsRef.current.durationRef.current = Math.max(
      refsRef.current.durationRef.current,
      resume.nextDuration,
    );
    setPlayback((p) =>
      p.duration >= resume.nextDuration
        ? { ...p, isPlaying: true }
        : { ...p, duration: resume.nextDuration, isPlaying: true },
    );
    try {
      el.currentTime = resume.seekTo;
    } catch (err) {
      console.warn('[stanza] premature-end seek failed', err);
      return false;
    }
    refsRef.current.timeRef.current = resume.seekTo;
    // Use playUnified so transpose mirror / stems restart after onEnded stopped them.
    requestAnimationFrame(playUnlessPauseAsked);
    return true;
  }, [getLocalMainMedia, playUnlessPauseAsked, refsRef, setPlayback]);

  /** `ended`: the element itself says it is at its end, so the stored playhead has no say. */
  const loopAtEnd = useCallback((ended: boolean): boolean => {
    const refs = refsRef.current;
    const mode = refs.loopModeRef.current;
    const span = refs.effectiveSelectionSpanRef.current;
    const effective = resolveEffectiveStanzaLoopMode({ loopMode: mode, selectionSpan: span });
    const segs = refs.segmentsRef.current;
    const skipped = refs.skippedBySegmentIdRef.current;
    if (effective === 'through') return false;
    if (effective === 'loopAll') {
      const d = resolveReportedTransportDuration();
      const t = refs.timeRef.current;
      if (!ended && d > 0 && t < d - STANZA_LOOP_WRAP_TOLERANCE_SEC * 2) {
        return false;
      }
      if (!(d > 0)) return false;
      const { start } = resolvePlayableWindowAnchors(segs, skipped, 0, d);
      performLoopWrap(start);
      return !refs.pauseAskedRef.current;
    }
    if (effective === 'loopSelection' && span != null && span.end - span.start >= STANZA_MIN_LOOP_SPAN_SEC) {
      const { start } = resolvePlayableWindowAnchors(segs, skipped, span.start, span.end);
      performLoopWrap(start);
      return !refs.pauseAskedRef.current;
    }
    return false;
  }, [performLoopWrap, refsRef, resolveReportedTransportDuration]);

  const handleLoopAtMediaEnd = useCallback(() => loopAtEnd(false), [loopAtEnd]);

  const handleLocalMediaEnded = useCallback(() => {
    const refs = refsRef.current;
    const el = getLocalMainMedia();
    const looping =
      resolveEffectiveStanzaLoopMode({
        loopMode: refs.loopModeRef.current,
        selectionSpan: refs.effectiveSelectionSpanRef.current,
      }) !== 'through';
    if (looping && el?.ended === false) {
      // The frame loop wrapped before this event arrived: the song is already on its next pass.
      if (el.paused) playUnlessPauseAsked();
      return;
    }
    if (tryResumePastPrematureLocalEnd()) return;
    if (loopAtEnd(el?.ended === true)) return;
    // The song is over. `StanzaLocalMainMedia` leaves the `pause` that comes with `ended` to us.
    setPlayback((p) => (p.isPlaying ? { ...p, isPlaying: false } : p));
  }, [getLocalMainMedia, loopAtEnd, playUnlessPauseAsked, refsRef, setPlayback, tryResumePastPrematureLocalEnd]);

  useEffect(() => {
    let raf = 0;
    let idleTimeout = 0;
    let pausedForSkipExhausted = false;

    const cancelScheduled = () => {
      if (raf !== 0) {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
      if (idleTimeout !== 0) {
        window.clearTimeout(idleTimeout);
        idleTimeout = 0;
      }
    };

    const scheduleNext = (idle: boolean) => {
      cancelScheduled();
      if (idle) idleTimeout = window.setTimeout(tick, 250);
      else raf = window.requestAnimationFrame(tick);
    };

    const tick = () => {
      labsPlaybackSafeCall('transport RAF tick', () => {
        const refs = refsRef.current;
        if (!refs.playingRef.current) refs.pauseAskedRef.current = false;
        const loopMode = refs.loopModeRef.current;
        const hasAnySkipped = refs.hasAnySkippedSectionRef.current;
        const idle = loopMode === 'through' && !hasAnySkipped && !refs.playingRef.current;
        if (idle) {
          scheduleNext(true);
          return;
        }
        // A clock held by loading is no position to wrap from, and no fault to report.
        const loading = refs.isYoutubeRef.current && refs.ytBufferingRef.current;
        if (!refs.playingRef.current || loading) {
          pausedForSkipExhausted = false;
          loopWrapPrevTimeRef.current = null;
          loopWrapStallFramesRef.current = 0;
          // A real pause (not the stutter — the element stays "playing" through it) clears the
          // guard so a later legitimate premature end resumes.
          lastPrematureResumeTargetRef.current = null;
          prematureResumeMediaElRef.current = null;
          scheduleNext(true);
          return;
        }

        const tLive = readLiveTransportTime();
        refs.timeRef.current = tLive;
        const d = resolveReportedTransportDuration();
        if (d > refs.durationRef.current) {
          refs.durationRef.current = d;
        }
        // Clear the premature-end resume guard only on GENUINE motion relative to the stored
        // target — the element advanced past it (real VBR tail / streaming caught up) or landed
        // well before it (manual seek / new song), or the media element itself changed (song
        // swap). Never clear while the playhead sits at/just below the target: that IS the
        // frozen-bug state the guard exists to catch, and clearing there would let the next
        // `ended` resume again (endless ended -> resume -> clamp loop).
        const resumeTarget = lastPrematureResumeTargetRef.current;
        if (resumeTarget != null) {
          const mediaEl = refs.isYoutubeRef.current ? null : getLocalMainMedia();
          const elementChanged = mediaEl !== prematureResumeMediaElRef.current;
          const advancedPastTarget =
            Number.isFinite(tLive) && tLive > resumeTarget + STANZA_PREMATURE_RESUME_STALL_WINDOW_SEC;
          const landedEarlier =
            Number.isFinite(tLive) && tLive < resumeTarget - STANZA_PREMATURE_RESUME_STALL_WINDOW_SEC;
          if (elementChanged || advancedPastTarget || landedEarlier) {
            lastPrematureResumeTargetRef.current = null;
            prematureResumeMediaElRef.current = null;
          }
        }
        const segs = refs.segmentsRef.current;
        const skipped = refs.skippedBySegmentIdRef.current;
        const span = refs.effectiveSelectionSpanRef.current;

        const effectiveLoopMode = resolveEffectiveStanzaLoopMode({ loopMode, selectionSpan: span });
        if (
          effectiveLoopMode === 'through' &&
          Number.isFinite(tLive) &&
          tLive > d + STANZA_LOOP_WRAP_TOLERANCE_SEC
        ) {
          refs.durationRef.current = Math.max(refs.durationRef.current, tLive);
          setPlayback((p) => (p.duration >= tLive ? p : { ...p, duration: tLive }));
        }

        const tickResult = evaluateStanzaTransportLoopTick({
          transportTime: tLive,
          duration: d,
          loopMode,
          segments: segs,
          skipped,
          selectionSpan: span,
          previousTransportTime: loopWrapPrevTimeRef.current,
          stalledFrames: loopWrapStallFramesRef.current,
          userEnteredSectionId: refs.lastUserEnteredSectionIdRef.current,
        });

        if (tickResult.clearUserEnteredSection) {
          refs.lastUserEnteredSectionIdRef.current = null;
        }

        if (tickResult.skipSeekTarget != null) {
          pausedForSkipExhausted = false;
          try {
            refs.seekUnifiedRef.current(tickResult.skipSeekTarget, { flushPlaybackState: true });
          } catch (err) {
            console.warn('[stanza] skip-advance seek failed', err);
          }
          scheduleNext(false);
          return;
        }

        if (tickResult.skipExhaustedPause) {
          if (!pausedForSkipExhausted) {
            pausedForSkipExhausted = true;
            try {
              if (refs.isYoutubeRef.current) refs.ytControllerRef.current?.pause();
              else {
                const main = getLocalMainMedia();
                main?.pause();
                refs.pauseStemAudiosRef.current();
                refs.transposeMirrorStopRef.current?.();
                refs.transposeStemBusStopRef.current?.();
              }
              setPlayback((p) => (p.isPlaying ? { ...p, isPlaying: false } : p));
            } catch (err) {
              console.warn('[stanza] skip-advance pause failed', err);
            }
          }
          scheduleNext(false);
          return;
        }

        pausedForSkipExhausted = false;

        if (tickResult.grownDuration != null) {
          refs.durationRef.current = tickResult.grownDuration;
          setPlayback((p) =>
            p.duration >= tickResult.grownDuration! ? p : { ...p, duration: tickResult.grownDuration! },
          );
        }
        loopWrapPrevTimeRef.current = tickResult.nextPreviousTransportTime;
        loopWrapStallFramesRef.current = tickResult.nextStalledFrames;

        /*
         * The section-loop clock stopped being believable. Decisions are already suppressed inside
         * the tick; this is the breadcrumb, logged once per stall so a practice session cannot
         * flood the console. The prod crash log showed the YouTube controller degrading
         * (`getPlayerState is not a function`) with nothing recording that playback had gone blind,
         * which is why this took a report to find rather than a log to read.
         */
        if (tickResult.transportClockStalled) {
          if (!loggedClockStallRef.current) {
            loggedClockStallRef.current = true;
            console.warn(
              '[stanza] section-loop transport clock stopped advancing; loop bounds are unenforceable until it recovers',
              { youtube: refs.isYoutubeRef.current, lastBelievedTime: loopWrapPrevTimeRef.current },
            );
          }
        } else {
          loggedClockStallRef.current = false;
        }

        if (tickResult.seekBeforeLoopStart != null) {
          refs.seekUnifiedRef.current(tickResult.seekBeforeLoopStart, { flushPlaybackState: true });
        } else if (tickResult.wrapSeekTarget != null) {
          performLoopWrap(tickResult.wrapSeekTarget);
        }

        scheduleNext(false);
      });
    };
    scheduleNext(false);
    return () => cancelScheduled();
  }, [getLocalMainMedia, performLoopWrap, readLiveTransportTime, refsRef, resolveReportedTransportDuration, setPlayback]);

  return { handleLoopAtMediaEnd, handleLocalMediaEnded };
}

/** Re-anchor playhead before resuming when past the playable loop end. */
export function shouldReanchorStanzaPlayhead(opts: {
  loopMode: StanzaPlaybackLoopMode;
  transportTime: number;
  duration: number;
  selectionSpan: StanzaSelectionSpan | null;
  segments: DerivedSegment[];
  skipped: SkippedSegmentSet;
}): number | null {
  const { loopMode, transportTime: t, duration: d, selectionSpan: span, segments, skipped } = opts;
  const effectiveLoopMode = resolveEffectiveStanzaLoopMode({ loopMode, selectionSpan: span });
  if (effectiveLoopMode === 'loopAll' && d > 0) {
    const { start, end } = resolvePlayableWindowAnchors(segments, skipped, 0, d);
    if (t < 0 || isPastLoopWrapPoint(t, end)) return start;
    return null;
  }
  if (effectiveLoopMode === 'loopSelection' && span) {
    const { start, end } = resolvePlayableWindowAnchors(segments, skipped, span.start, span.end);
    if (t < start - 0.05 || isPastLoopWrapPoint(t, end)) return start;
    return null;
  }
  return null;
}
