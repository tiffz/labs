import { Beam, Dot, Formatter, Renderer, Stave, StaveNote, Voice } from 'vexflow/core';
import { midiToPitchStringForKey } from '../../shared/music/scoreTypes';
import { ensureVexFlowFontsLoaded } from '../../shared/vexflow/vexFlowFontExport';
import { resizeVexFlowRenderer } from '../../shared/vexflow/resizeVexFlowRenderer';
import type { Placement, Tune } from '../types';
import { EDGE, LINE_HEIGHT, packBars } from './packBars';

const VEX_DURATION: Record<number, { duration: string; dots: number }> = {
  4: { duration: 'w', dots: 0 },
  3: { duration: 'h', dots: 1 },
  2: { duration: 'h', dots: 0 },
  1.5: { duration: 'q', dots: 1 },
  1: { duration: 'q', dots: 0 },
  0.75: { duration: '8', dots: 1 },
  0.5: { duration: '8', dots: 0 },
};
const STEP_HEIGHT = 5;

export interface NoteSpot {
  noteIndex: number;
  x: number;
  y: number;
  line: number;
  startBeat: number;
}

export interface StaffLine {
  /** Bottom line of the staff. Words under the notes hang from it. */
  bottom: number;
  top: number;
  right: number;
  endBeat: number;
}

export interface StaffLayout {
  width: number;
  height: number;
  /** Every note and rest, in order. */
  spots: NoteSpot[];
  lines: StaffLine[];
}

/** Draws in a fallback font if the music font fails. A rough staff beats a blank one. */
export async function loadStaffFonts(): Promise<void> {
  await ensureVexFlowFontsLoaded(['Bravura']).catch(() => {});
}

/** Draws every bar of the tune, wrapped to fit `width`, in the key it is sung in. */
export function drawStaff(host: HTMLDivElement, tune: Tune, placement: Placement, width: number): StaffLayout {
  host.replaceChildren();
  const barCount = tune.totalBeats / tune.beatsPerBar;
  const packed = packBars(tune, width);
  const height = packed.length * LINE_HEIGHT;
  const renderer = new Renderer(host, Renderer.Backends.SVG);
  resizeVexFlowRenderer(renderer, host, width, height);
  const ctx = renderer.getContext();
  const spots: NoteSpot[] = [];
  const lines: StaffLine[] = [];

  packed.forEach((bars, line) => {
    const y = line * LINE_HEIGHT - 12;
    const head = new Stave(EDGE, y, width - 2 * EDGE);
    head.addClef('treble').addKeySignature(placement.key);
    if (line === 0) head.addTimeSignature(`${tune.beatsPerBar}/4`);
    const headWidth = head.getNoteStartX() - EDGE;
    const wanted = bars.reduce((sum, bar) => sum + bar.minWidth, 0);
    const spare = width - 2 * EDGE - headWidth;
    let x = EDGE;

    bars.forEach(({ index: bar, minWidth }, i) => {
      const barWidth = (minWidth / wanted) * spare;
      const stave = new Stave(x, y, barWidth + (i === 0 ? headWidth : 0));
      if (i === 0) {
        stave.addClef('treble').addKeySignature(placement.key);
        if (line === 0) stave.addTimeSignature(`${tune.beatsPerBar}/4`);
      }
      if (bar === barCount - 1) stave.setEndBarType(3);
      stave.setContext(ctx).draw();
      x += barWidth + (i === 0 ? headWidth : 0);

      const from = bar * tune.beatsPerBar;
      const inBar = tune.notes
        .map((note, noteIndex) => ({ note, noteIndex }))
        .filter(({ note }) => note.startBeat >= from && note.startBeat < from + tune.beatsPerBar);
      const drawn = inBar.map(({ note }) => {
        const { duration, dots } = VEX_DURATION[note.beats]!;
        const rest = note.fromDo === null;
        return new StaveNote({
          keys: [rest ? 'b/4' : midiToPitchStringForKey(placement.writtenDoMidi + note.fromDo!, placement.key)],
          duration: rest ? `${duration}r` : duration,
          dots,
          autoStem: true,
        });
      });
      drawn.forEach((note, n) => {
        if (VEX_DURATION[inBar[n]!.note.beats]!.dots) Dot.buildAndAttach([note], { all: true });
      });
      const beams = Beam.generateBeams(drawn, { beamRests: false });
      const voice = new Voice({ numBeats: tune.beatsPerBar, beatValue: 4 }).addTickables(drawn);
      new Formatter().joinVoices([voice]).formatToStave([voice], stave);
      voice.draw(ctx, stave);
      beams.forEach((beam) => beam.setContext(ctx).draw());
      inBar.forEach(({ note, noteIndex }, n) => {
        const staveNote = drawn[n]!;
        const x = (staveNote.getNoteHeadBeginX() + staveNote.getNoteHeadEndX()) / 2;
        spots.push({ noteIndex, x, y: staveNote.getYs()[0]!, line, startBeat: note.startBeat });
      });
      if (i === bars.length - 1) {
        lines.push({
          top: stave.getYForLine(0),
          bottom: stave.getYForLine(4),
          right: x,
          endBeat: from + tune.beatsPerBar,
        });
      }
    });
  });

  const svg = host.querySelector('svg');
  if (svg) {
    svg.classList.add('melodia-staff-svg');
    svg.setAttribute('aria-hidden', 'true');
  }
  return { width, height, spots, lines };
}

const SCALE = [0, 2, 4, 5, 7, 9, 11];

/** Where a pitch falls on the scale, counted in steps from do. Between two notes it is a fraction. */
function scaleSteps(fromDo: number): number {
  const octave = Math.floor(fromDo / 12);
  const within = fromDo - octave * 12;
  const below = SCALE.filter((pitch) => pitch <= within).length - 1;
  const low = SCALE[below]!;
  const high = SCALE[below + 1] ?? 12;
  return octave * 7 + below + (within - low) / (high - low);
}

export interface Point {
  x: number;
  y: number;
  line: number;
}

/** The x and line for a moment in the tune. Between two notes it moves evenly. */
export function pointAtBeat(layout: StaffLayout, beat: number): { x: number; line: number } | null {
  const last = layout.spots.at(-1);
  if (!last || beat < 0 || beat > layout.lines[last.line]!.endBeat) return null;
  const spot = layout.spots.filter((s) => s.startBeat <= beat).at(-1) ?? layout.spots[0]!;
  const next = layout.spots[layout.spots.indexOf(spot) + 1];
  const line = layout.lines[spot.line]!;
  const sameLine = next && next.line === spot.line;
  const endX = sameLine ? next.x : line.right;
  const endBeat = sameLine ? next.startBeat : line.endBeat;
  return { x: spot.x + ((beat - spot.startBeat) / (endBeat - spot.startBeat)) * (endX - spot.x), line: spot.line };
}

/** Where a sung pitch falls on the staff, at a moment in the tune. */
export function pointForPitch(layout: StaffLayout, tune: Tune, beat: number, fromDo: number): Point | null {
  const at = pointAtBeat(layout, beat);
  const reference = layout.spots.find((s) => s.line === at?.line && tune.notes[s.noteIndex]!.fromDo !== null);
  if (!at || !reference) return null;
  const steps = scaleSteps(fromDo) - scaleSteps(tune.notes[reference.noteIndex]!.fromDo!);
  return { ...at, y: reference.y - steps * STEP_HEIGHT };
}
