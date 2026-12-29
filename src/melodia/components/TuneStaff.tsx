import { useEffect, useRef, useState, type ReactElement } from 'react';
import { syllable } from '../placement';
import type { Placement, Tune } from '../types';
import type { TracePoint } from '../traceFor';
import { LINE_HEIGHT, packBars } from './packBars';
import type { Point, StaffLayout } from './staffDraw';

type StaffCode = typeof import('./staffDraw');

export type NoteMark = 'right' | 'low' | 'high' | 'missed' | 'unheard';

/** Each mark has its own shape, so colour is never the only sign. */
const MARKS: Record<NoteMark, string> = { right: '✓', low: '↓', high: '↑', missed: '✕', unheard: '?' };

export interface TuneStaffProps {
  tune: Tune;
  placement: Placement;
  showSyllables: boolean;
  /** One per sung note, by index into `tune.notes`. */
  marks?: Map<number, NoteMark>;
  /** Beats into the tune, or `null` for no playhead. */
  beat?: number | null;
  /** What was sung: beats against semitones above do. */
  trace?: TracePoint[];
}

/** Joins neighbouring points, and lifts the pen at a silence, a new line or a jump. */
function tracePath(points: (Point | null)[]): string {
  let path = '';
  let previous: Point | null = null;
  for (const point of points) {
    if (point) {
      const joined = previous && previous.line === point.line && Math.abs(previous.y - point.y) < 12;
      path += `${joined ? 'L' : 'M'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
    }
    previous = point;
  }
  return path;
}

export default function TuneStaff({
  tune,
  placement,
  showSyllables,
  marks,
  beat = null,
  trace,
}: TuneStaffProps): ReactElement {
  const frameRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [code, setCode] = useState<StaffCode | null>(null);
  const [layout, setLayout] = useState<StaffLayout | null>(null);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return undefined;
    const measure = () => setWidth(Math.floor(frame.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let live = true;
    void import('./staffDraw').then(async (staff) => {
      await staff.loadStaffFonts();
      if (live) setCode(staff);
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (code && hostRef.current && width > 0) setLayout(code.drawStaff(hostRef.current, tune, placement, width));
  }, [code, placement, tune, width]);

  const bars = tune.totalBeats / tune.beatsPerBar;
  const playhead = code && layout && beat !== null ? code.pointAtBeat(layout, beat) : null;
  const path =
    code && layout && trace
      ? tracePath(trace.map((p) => (p.fromDo === null ? null : code.pointForPitch(layout, tune, p.beat, p.fromDo))))
      : '';

  return (
    <div
      ref={frameRef}
      className="melodia-staff"
      role="img"
      aria-label={`${bars} bars in ${placement.key.replace('b', ' flat')} major`}
      // Hold the staff's height while its code and font load, so the buttons below do not jump.
      style={{ minHeight: width > 0 ? packBars(tune, width).length * LINE_HEIGHT : LINE_HEIGHT }}
    >
      <div ref={hostRef} />
      {layout && (
        <svg className="melodia-overlay" viewBox={`0 0 ${layout.width} ${layout.height}`} aria-hidden="true">
          {playhead && (
            <line
              className="melodia-playhead"
              x1={playhead.x}
              x2={playhead.x}
              y1={layout.lines[playhead.line]!.top - 12}
              y2={layout.lines[playhead.line]!.bottom + 12}
            />
          )}
          {path && <path className="melodia-trace" d={path} />}
          {layout.spots.map((spot) => {
            const { fromDo } = tune.notes[spot.noteIndex] ?? { fromDo: null };
            if (fromDo === null) return null;
            const mark = marks?.get(spot.noteIndex);
            const { bottom } = layout.lines[spot.line]!;
            return (
              <g key={spot.noteIndex} textAnchor="middle">
                {showSyllables && (
                  <text className="melodia-syllable" x={spot.x} y={bottom + 34}>
                    {syllable(fromDo)}
                  </text>
                )}
                {mark && (
                  <text className={`melodia-mark is-${mark}`} data-mark={mark} x={spot.x} y={bottom + 54}>
                    {MARKS[mark]}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}
