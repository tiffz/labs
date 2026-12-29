/**
 * StanzaBeatLane — a zoomed strip under the transport: the metronome grid two bars either side of
 * the playhead, over the music's onsets, so Beat 1 can be lined up by eye and dragged by hand.
 *
 * Owns: drawing (canvas, its own rAF loop while playing so the workspace does not re-render per
 * frame), drag, arrow-key nudges and "Beat 1 here".
 * Does not own: which calibration is edited or how it saves — the parent gets anchors back.
 * Math lives in `utils/stanzaBeatLane`.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Button from '@mui/material/Button';
import AppTooltip from '../../shared/components/AppTooltip';
import type { StanzaOnsetEnvelope } from '../hooks/useStanzaOnsetEnvelope';
import {
  STANZA_BEAT_LANE_NUDGE_SEC,
  beatLaneFraction,
  beatLaneTicks,
  beatLaneWindow,
  beatOneAnchorAt,
  beatPhaseFold,
  shiftBeatOneAnchor,
} from '../utils/stanzaBeatLane';

export interface StanzaBeatLaneProps {
  bpm: number;
  /** Absolute media time of Beat 1. */
  anchorSec: number;
  /** Track start (whole-song timing) or section start; Beat 1 is reported as the first downbeat after it. */
  scopeStart: number;
  currentTime: number;
  isPlaying: boolean;
  getMediaTime: () => number;
  /** Decoded onsets of a local upload; `null` while decoding or for YouTube. */
  envelope: StanzaOnsetEnvelope | null;
  /** Reserve the phase meter (local uploads) from the first paint, so the lane does not narrow when decoding ends. */
  showPhaseMeter: boolean;
  /** While dragging: the metronome should follow without saving. */
  onPreviewAnchor: (anchorSec: number) => void;
  /** Drag released, key pressed, or "Beat 1 here": save it. */
  onCommitAnchor: (anchorSec: number) => void;
  /** Nobody has said which beat is 1: draw every beat alike, and ask. */
  beatOneUnset?: boolean;
  /** The beat a "Beat 1 here" press meant. Defaults to the exact moment pressed. */
  alignPress?: (timeSec: number) => number;
  /** Something else is being asked about this lane: show the beats alone. */
  hideBeatOne?: boolean;
  /** Beat 1 was pressed. The parent saves it as known, even when the anchor does not move. */
  onSetBeatOne?: (anchorSec: number) => void;
}

const LANE_HEIGHT_PX = 56;
/** How long a committed anchor outranks the saved one while the save round-trips. */
const PENDING_ANCHOR_TTL_MS = 600;
const PHASE_METER_WIDTH_PX = 72;
/** Onsets below this (relative to the song's strong hits) are clutter in a busy mix. */
const ONSET_DRAW_FLOOR = 0.2;

interface LaneColors {
  bg: string;
  beat: string;
  bar: string;
  onset: string;
  playhead: string;
  label: string;
}

function readLaneColors(el: Element): LaneColors {
  const s = getComputedStyle(el);
  const v = (name: string, fallback: string) => s.getPropertyValue(name).trim() || fallback;
  return {
    bg: v('--stanza-beat-lane-bg', 'transparent'),
    beat: v('--stanza-ink-soft', 'gray'),
    bar: v('--stanza-rose', 'deeppink'),
    onset: v('--stanza-beat-lane-onset', 'gray'),
    playhead: v('--stanza-ink', 'black'),
    label: v('--stanza-rose-strong', 'deeppink'),
  };
}

export default function StanzaBeatLane({
  bpm,
  anchorSec,
  scopeStart,
  currentTime,
  isPlaying,
  getMediaTime,
  envelope,
  showPhaseMeter,
  onPreviewAnchor,
  onCommitAnchor,
  beatOneUnset = false,
  alignPress,
  hideBeatOne = false,
  onSetBeatOne,
}: StanzaBeatLaneProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<HTMLCanvasElement | null>(null);
  const colorsRef = useRef<LaneColors | null>(null);
  /** Anchor while a drag is in flight; `null` = show the saved one. */
  const [dragAnchor, setDragAnchor] = useState<number | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startAnchor: number;
    lastAnchor: number;
    widthPx: number;
    spanSec: number;
  } | null>(null);
  /**
   * The anchor this lane last committed, until the saved value catches up. A save takes a few
   * frames to come back as `anchorSec`; without this, ten quick arrow presses each started from the
   * stale prop and moved Beat 1 by 20-60 ms instead of 100.
   */
  const [pendingAnchor, setPendingAnchor] = useState<number | null>(null);
  useEffect(() => {
    if (pendingAnchor == null) return;
    // Fallback for a save that never lands; the usual case clears on catching up, below.
    const timer = window.setTimeout(() => setPendingAnchor(null), PENDING_ANCHOR_TTL_MS);
    return () => window.clearTimeout(timer);
  }, [pendingAnchor, anchorSec]);
  // Caught up: the saved value leads again, so an undo right after shows at once.
  if (pendingAnchor != null && Math.abs(pendingAnchor - anchorSec) <= 1e-6) setPendingAnchor(null);
  const baseAnchor = pendingAnchor ?? anchorSec;
  const shownAnchor = dragAnchor ?? baseAnchor;

  const commit = (next: number) => {
    setPendingAnchor(next);
    onCommitAnchor(next);
  };

  // The rAF loop reads the newest props without restarting each frame.
  const latest = useRef({ bpm, anchor: shownAnchor, envelope, currentTime, beatOneUnset });
  useLayoutEffect(() => {
    latest.current = { bpm, anchor: shownAnchor, envelope, currentTime, beatOneUnset };
  }, [bpm, shownAnchor, envelope, currentTime, beatOneUnset]);

  const draw = useCallback((playhead: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const colors = (colorsRef.current ??= readLaneColors(canvas));
    const { bpm: b, anchor, envelope: env } = latest.current;
    const w = canvas.width;
    const h = canvas.height;
    const dpr = window.devicePixelRatio || 1;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, w, h);

    const win = beatLaneWindow(playhead, b);
    const x = (t: number) => beatLaneFraction(t, win) * w;

    if (env) {
      // Local peaks only: every 10 ms frame of a dense mix draws as grass, not hits.
      ctx.fillStyle = colors.onset;
      const first = Math.max(2, Math.floor(win.start / env.hopSec));
      const last = Math.min(env.values.length - 3, Math.ceil(win.end / env.hopSec));
      const barW = Math.max(2 * dpr, (env.hopSec / (win.end - win.start)) * w);
      for (let f = first; f <= last; f += 1) {
        const v = env.values[f]!;
        if (v < ONSET_DRAW_FLOOR) continue;
        let isPeak = true;
        for (let j = f - 2; j <= f + 2; j += 1) if (j !== f && env.values[j]! > v) isPeak = false;
        if (!isPeak) continue;
        const bh = v * (h - 14 * dpr);
        ctx.fillRect(x(f * env.hopSec) - barW / 2, h - bh, barW, bh);
      }
    }

    for (const tick of beatLaneTicks(anchor, b, win.start, win.end)) {
      const tx = Math.round(x(tick.time)) + 0.5;
      const isOne = tick.beatInBar === 1 && !latest.current.beatOneUnset;
      ctx.strokeStyle = isOne ? colors.bar : colors.beat;
      ctx.lineWidth = (isOne ? 2 : 1) * dpr;
      ctx.beginPath();
      ctx.moveTo(tx, isOne ? 0 : 12 * dpr);
      ctx.lineTo(tx, h);
      ctx.stroke();
      if (isOne) {
        ctx.fillStyle = colors.label;
        ctx.font = `600 ${11 * dpr}px system-ui, sans-serif`;
        ctx.fillText('1', tx + 3 * dpr, 11 * dpr);
      }
    }

    ctx.strokeStyle = colors.playhead;
    ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath();
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2, h);
    ctx.stroke();

    const meter = phaseRef.current;
    const mctx = meter?.getContext('2d');
    if (!meter || !mctx) return;
    const mw = meter.width;
    const mh = meter.height;
    mctx.clearRect(0, 0, mw, mh);
    mctx.fillStyle = colors.bg;
    mctx.fillRect(0, 0, mw, mh);
    if (env) {
      const { bins } = beatPhaseFold(env, anchor, b, playhead);
      const bw = mw / bins.length;
      mctx.fillStyle = colors.onset;
      for (let i = 0; i < bins.length; i += 1) {
        const bh = bins[i]! * (mh - 6 * dpr);
        mctx.fillRect(i * bw + 0.5, mh - bh, Math.max(1, bw - 1), bh);
      }
    }
    mctx.strokeStyle = colors.bar;
    mctx.lineWidth = 2 * dpr;
    mctx.beginPath();
    mctx.moveTo(mw / 2, 0);
    mctx.lineTo(mw / 2, mh);
    mctx.stroke();
  }, []);

  // Size the backing store to the element so lines stay crisp.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
      canvas.height = Math.round(LANE_HEIGHT_PX * dpr);
      const meter = phaseRef.current;
      if (meter) {
        meter.width = Math.round(PHASE_METER_WIDTH_PX * dpr);
        meter.height = Math.round(LANE_HEIGHT_PX * dpr);
      }
      draw(latest.current.currentTime);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [draw, showPhaseMeter]);

  // Playing: follow the media clock every frame. Paused: redraw when inputs change.
  useEffect(() => {
    if (!isPlaying) {
      draw(currentTime);
      return;
    }
    let raf = 0;
    const tick = () => {
      draw(getMediaTime());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [draw, getMediaTime, isPlaying, currentTime, shownAnchor, bpm, envelope, beatOneUnset]);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const canvas = e.currentTarget;
    canvas.setPointerCapture(e.pointerId);
    const win = beatLaneWindow(0, bpm);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startAnchor: baseAnchor,
      lastAnchor: baseAnchor,
      widthPx: canvas.clientWidth,
      spanSec: win.end - win.start,
    };
    setDragAnchor(baseAnchor);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId || !(d.widthPx > 0)) return;
    const deltaSec = ((e.clientX - d.startX) / d.widthPx) * d.spanSec;
    const next = shiftBeatOneAnchor(d.startAnchor, deltaSec, bpm, scopeStart);
    d.lastAnchor = next;
    setDragAnchor(next);
    onPreviewAnchor(next);
  };

  const endDrag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setDragAnchor(null);
    // The ref, not state: a pointerup can arrive before the last move's render.
    if (Math.abs(d.lastAnchor - d.startAnchor) > 1e-4) commit(d.lastAnchor);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    const step = e.shiftKey ? 60 / bpm : STANZA_BEAT_LANE_NUDGE_SEC;
    commit(shiftBeatOneAnchor(baseAnchor, dir * step, bpm, scopeStart));
  };

  /** Song time the button went down. The click fires on release, late by the length of the press. */
  const pressedAtRef = useRef<number | null>(null);
  const pressBeatOne = (at: number) => {
    const next = beatOneAnchorAt(alignPress ? alignPress(at) : at, bpm, scopeStart);
    if (!onSetBeatOne) {
      commit(next);
      return;
    }
    setPendingAnchor(next);
    onSetBeatOne(next);
  };

  const beatOneMs = Math.round((shownAnchor - scopeStart) * 1000);

  return (
    <>
    <div className="stanza-beat-lane">
      <AppTooltip title="Drag the beats to line them up with the music. Arrow keys nudge 10 ms; Shift+arrow moves Beat 1 by a beat.">
        <canvas
          ref={canvasRef}
          className={`stanza-beat-lane__canvas${dragAnchor != null ? ' is-dragging' : ''}`}
          role="slider"
          tabIndex={0}
          aria-label={beatOneUnset ? 'Click position' : 'Beat 1 position'}
          aria-valuemin={0}
          aria-valuemax={Math.round((240 / bpm) * 1000)}
          aria-valuenow={beatOneMs}
          aria-valuetext={`${beatOneUnset ? 'Click' : 'Beat 1'} at ${beatOneMs} ms`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={onKeyDown}
        />
      </AppTooltip>
      {showPhaseMeter ? (
        <AppTooltip title="Where the music's hits land around each click, over the last few bars. Drag until the peak sits on the line.">
          <canvas ref={phaseRef} className="stanza-beat-lane__phase" aria-hidden="true" />
        </AppTooltip>
      ) : null}
      {hideBeatOne ? null : (
        <AppTooltip title="Put Beat 1 on the playhead. Pause on the first beat of a bar, or press as it plays.">
          <Button
            size="small"
            variant={beatOneUnset ? 'contained' : 'outlined'}
            color={beatOneUnset ? 'primary' : 'inherit'}
            disableElevation
            className={`${beatOneUnset ? 'stanza-btn-pill ' : 'stanza-btn-soft-outline '}stanza-beat-lane__here`}
            onPointerDown={() => {
              pressedAtRef.current = getMediaTime();
            }}
            // Saved on the click, so a scroll that starts here saves nothing.
            onClick={(e) => {
              // Keyboard and screen readers send a click with no pointer.
              const pressedAt = e.detail === 0 ? null : pressedAtRef.current;
              pressedAtRef.current = null;
              pressBeatOne(pressedAt ?? getMediaTime());
            }}
          >
            Beat 1 here
          </Button>
        </AppTooltip>
      )}
    </div>
    {beatOneUnset && !hideBeatOne ? (
      <p className="stanza-beat-one-prompt">Press on the first beat of any bar.</p>
    ) : null}
    </>
  );
}
