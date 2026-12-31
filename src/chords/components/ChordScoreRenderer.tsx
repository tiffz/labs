/**
 * VexFlow renderer for chord progressions
 * Renders grand staff (bass + treble clef) with proper measure-by-measure formatting
 */

import React, { useEffect, useRef, useCallback, useState } from 'react';
import { Renderer, Stave, StaveNote, StaveConnector, BarlineType } from 'vexflow/core';
import type { ChordProgressionState, Key } from '../types';
import { progressionToChordsInSongKey, harmonicModeFromSongKey, songKeyToTonic } from '../../shared/music/chordTheory';
import type { Chord } from '../../shared/music/chordTypes';
import { transposeMusicKey } from '../../shared/music/musicInputConstants';
import { generateVoicing } from '../../shared/music/chordVoicing';
import { generateStyledChordNotes } from '../utils/chordStyling';
import { getKeySignature } from '../utils/keySignature';
import { buildMeasure, formatMeasure, notesWidth, noteTopY } from '../utils/chordMeasures';
import { scrollPlaybackTarget, type PlaybackAutoScrollState } from '../../shared/utils/playbackAutoScroll';
import {
  setVexFlowNoteGroupColor,
  syncKeyedSvgHighlights,
} from '../../shared/notation/playbackSvgHighlight';
import { useVexFlowMusicFontReady } from '../../shared/notation/useVexFlowMusicFontReady';
import {
  generateChordClefBeams,
  redrawBeamedStemsIfMissing,
  removeBeamedNoteFlags,
  suppressBeamedNoteFlags,
} from '../utils/chordNotationBeams';
import { resizeVexFlowRenderer } from '../../shared/vexflow/resizeVexFlowRenderer';

interface ChordScoreRendererProps {
  state: ChordProgressionState;
  currentChordIndex?: number | null;
  activeNoteGroups?: Set<string>; // Set of "measureIndex:clef:groupIndex" strings
  isPlaying?: boolean;
}

function formatChordName(chord: Chord): string {
  let name = chord.root;
  const qualityMap: Record<string, string> = {
    'minor': 'm',
    'diminished': '°',
    'augmented': '+',
    'sus2': 'sus2',
    'sus4': 'sus4',
    'dominant7': '7',
    'major7': 'maj7',
    'minor7': 'm7',
  };
  name += qualityMap[chord.quality] || '';
  return name;
}

function normalizeKeyForVexFlow(key: string): string {
  const keyMap: Record<string, string> = {
    'A#': 'Bb',
    'C#': 'C#',
    'D#': 'Eb',
    'F#': 'F#',
    'G#': 'Ab',
  };
  return keyMap[key] || key;
}

function vexFlowKeyLabel(songKey: string): string {
  const tonic = songKeyToTonic(songKey);
  const normalized = normalizeKeyForVexFlow(tonic);
  return harmonicModeFromSongKey(songKey) === 'minor' ? `${normalized}m` : normalized;
}

function keySignatureForSongKey(songKey: string): ReturnType<typeof getKeySignature> {
  const tonic = songKeyToTonic(songKey) as Key;
  if (harmonicModeFromSongKey(songKey) === 'minor') {
    return getKeySignature(transposeMusicKey(tonic, 3) as Key);
  }
  return getKeySignature(tonic);
}

const HIGHLIGHT_COLOR = '#ef4444';
const DEFAULT_COLOR = '#000000';

/** Room for the brace before a line of staves, and for the bar line after it. */
const LINE_START_PX = 20;
const LINE_END_PX = 4;

/** Kept clear between the last note and the bar line. */
const MEASURE_END_PX = 25;

const CHORD_NAME_PX = 14;

const ChordScoreRenderer: React.FC<ChordScoreRendererProps> = ({
  state,
  currentChordIndex,
  activeNoteGroups = new Set(),
  isPlaying = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<string>('');
  const scrollContainerRef = useRef<HTMLElement | null>(null);
  const noteElementMapRef = useRef<Map<string, SVGElement>>(new Map());
  const measureAnchorMapRef = useRef<Map<number, SVGElement>>(new Map());
  const autoScrollStateRef = useRef<PlaybackAutoScrollState>({
    lastMarker: null,
    lastScrollAtMs: 0,
    lastTargetTop: null,
  });
  const prevHighlightedRef = useRef<Set<string>>(new Set());
  const [layoutWidth, setLayoutWidth] = useState(0);
  // Hold the first draw until the Bravura music font is usable: VexFlow 5 paints
  // noteheads as `<text>` in that font, so drawing early flashes fallback glyphs
  // (see useVexFlowMusicFontReady). In-session remounts are synchronous.
  const musicFontReady = useVexFlowMusicFontReady();

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateLayoutWidth = () => {
      const nextWidth = el.clientWidth;
      setLayoutWidth((prev) => (prev === nextWidth ? prev : nextWidth));
    };

    updateLayoutWidth();
    window.addEventListener('resize', updateLayoutWidth);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(updateLayoutWidth);
      resizeObserver.observe(el);
    }

    return () => {
      window.removeEventListener('resize', updateLayoutWidth);
      resizeObserver?.disconnect();
    };
  }, []);

  const applyHighlights = useCallback((groups: Set<string>) => {
    syncKeyedSvgHighlights({
      elementMap: noteElementMapRef.current,
      activeKeys: groups,
      previousKeysRef: prevHighlightedRef,
      highlightColor: HIGHLIGHT_COLOR,
      defaultColor: DEFAULT_COLOR,
      applyColor: setVexFlowNoteGroupColor,
    });
  }, []);

  // Main render effect — only runs when musical content changes (NOT on highlight changes)
  useEffect(() => {
    if (!containerRef.current) return;
    // Wait for the music font so noteheads never paint in a detached fallback glyph.
    if (!musicFontReady) return;

    if (!scrollContainerRef.current) {
      let element: HTMLElement | null = containerRef.current;
      while (element && element !== document.body) {
        const style = window.getComputedStyle(element);
        if (style.overflowY === 'auto' || style.overflowY === 'scroll' || 
            style.overflow === 'auto' || style.overflow === 'scroll') {
          scrollContainerRef.current = element;
          break;
        }
        element = element.parentElement;
      }
      if (!scrollContainerRef.current) {
        scrollContainerRef.current = document.documentElement;
      }
    }
    
    const currentStateKey = JSON.stringify({
      progression: state.progression.progression,
      key: state.key,
      tempo: state.tempo,
      timeSignature: state.timeSignature,
      stylingStrategy: state.stylingStrategy,
      measuresPerChord: state.measuresPerChord,
      voicingOptions: state.voicingOptions,
      layoutWidth,
    });
    
    if (stateRef.current === currentStateKey) return;
    stateRef.current = currentStateKey;
    
    containerRef.current.innerHTML = '';
    noteElementMapRef.current.clear();
    measureAnchorMapRef.current.clear();
    prevHighlightedRef.current.clear();

    try {
      const chords = progressionToChordsInSongKey(state.progression.progression, state.key);
      
      if (chords.length === 0) {
        console.warn('No chords to render');
        return;
      }
      
      const trebleVoicings = chords.map(chord => generateVoicing(chord, state.voicingOptions, 'treble'));
      const bassVoicings = chords.map(chord => generateVoicing(chord, state.voicingOptions, 'bass'));
      
      const styledChords = chords.map((chord, index) => 
        generateStyledChordNotes(chord, trebleVoicings[index], bassVoicings[index], state.stylingStrategy, state.timeSignature)
      );
      
      const measuresPerChord = state.measuresPerChord || 1;
      const expandedStyledChords: typeof styledChords = [];
      const expandedChords: typeof chords = [];
      const expandedChordNames: string[] = [];
      
      chords.forEach((chord, chordIndex) => {
        const styledChord = styledChords[chordIndex];
        const chordNameString = formatChordName(chord);
        
        for (let i = 0; i < measuresPerChord; i++) {
          expandedStyledChords.push(styledChord);
          expandedChords.push(chord);
          expandedChordNames.push(i === 0 ? chordNameString : '');
        }
      });
      
      const totalMeasures = expandedStyledChords.length;
      
      const maxNotesPerMeasure = Math.max(...styledChords.map(sc => 
        sc.trebleNotes.length + sc.bassNotes.length
      ));
      
      const complexityScore = totalMeasures * 0.5 + maxNotesPerMeasure * 2 + measuresPerChord * 2;
      
      const baseComplexity = 10;
      const maxComplexity = 40;
      const minScale = 0.75;
      const maxScale = 1.0;
      const complexityScale = Math.max(minScale, maxScale - ((complexityScore - baseComplexity) / (maxComplexity - baseComplexity)) * (maxScale - minScale));
      
      const densityScale = 0.85;
      const idealScale = complexityScale * densityScale;
      
      const measuredWidth = layoutWidth > 0 ? layoutWidth : containerRef.current.clientWidth;
      const containerWidth = measuredWidth > 0 ? measuredWidth : 1200;
      const baseMeasureWidth = 320;
      const defaultMeasuresPerLine = 4;
      
      const idealMeasureWidth = (baseMeasureWidth + Math.max(0, (maxNotesPerMeasure - 4) * 15)) * idealScale;
      
      const maxMeasuresByWidth = Math.floor((containerWidth - 120) / idealMeasureWidth);
      const mostPerLine = Math.max(1, Math.min(defaultMeasuresPerLine, maxMeasuresByWidth));
      const numLines = Math.ceil(totalMeasures / mostPerLine);
      // Share the measures out over those lines: four go two and two, not three and one alone.
      const measuresPerLine = numLines > 1 ? Math.ceil(totalMeasures / numLines) : mostPerLine;
      // When the screen sets the line length, fill it: a busy measure ran off a phone's edge, and a
      // plain one stopped short.
      const measureWidth = mostPerLine === defaultMeasuresPerLine
        ? idealMeasureWidth
        : (containerWidth - LINE_START_PX - LINE_END_PX) / measuresPerLine;

      const normalizedKey = vexFlowKeyLabel(state.key);
      const keySig = keySignatureForSongKey(state.key);
      const createStave = (
        clef: 'treble' | 'bass',
        x: number,
        y: number,
        width: number,
        { opensLine, opensScore }: { opensLine: boolean; opensScore: boolean },
      ) => {
        const stave = new Stave(x, y, width);
        if (!opensLine) return stave;
        stave.addClef(clef);
        if (keySig.count > 0) {
          try {
            stave.addKeySignature(normalizedKey);
          } catch (e) {
            console.warn('Failed to add key signature:', e);
          }
        }
        // The meter never changes, so it is printed once.
        return opensScore
          ? stave.addTimeSignature(`${state.timeSignature.numerator}/${state.timeSignature.denominator}`)
          : stave;
      };

      // Twelve eighths after three sharps are wider than a phone. Draw the whole score smaller, so
      // every note stays on the staff and every line stays the same size.
      const opening = createStave('treble', 0, 0, measureWidth / idealScale, { opensLine: true, opensScore: true })
        .getNoteStartX();
      const roomPx = measureWidth - MEASURE_END_PX;
      const finalScale = styledChords.reduce((scale, styledChord) => {
        const measure = buildMeasure(styledChord, state);
        formatMeasure(measure, Math.max(30, roomPx / idealScale - opening));
        return Math.min(scale, roomPx / (opening + notesWidth(measure)));
      }, idealScale);
      
      const baseLineHeight = 240;
      // One measure to a line leaves a tall score, so close it up. A chord's name keeps its size as
      // the staff shrinks, so a small score needs a little of the space back.
      const baseLineSpacing = measuresPerLine === 1
        ? Math.max(0, 2 * (CHORD_NAME_PX / finalScale - 20))
        : 40;
      const baseStaffSpacing = 100;
      const lineHeight = baseLineHeight * finalScale;
      const lineSpacing = baseLineSpacing * finalScale;
      const staffSpacing = baseStaffSpacing * finalScale;
      const totalHeight = (lineHeight * numLines) + (lineSpacing * (numLines - 1)) + 40;
      
      const renderer = new Renderer(containerRef.current, Renderer.Backends.SVG);
      resizeVexFlowRenderer(renderer, containerRef.current, containerWidth, totalHeight);
      const context = renderer.getContext();
      
      context.scale(finalScale, finalScale);
      
      const scaleFactor = 1 / finalScale;
      
      let lastTrebleStaveGlobal: Stave | null = null;
      let lastBassStaveGlobal: Stave | null = null;
      
      for (let lineIndex = 0; lineIndex < numLines; lineIndex++) {
        const startMeasure = lineIndex * measuresPerLine;
        const endMeasure = Math.min(startMeasure + measuresPerLine, totalMeasures);
        
        const trebleY = (30 * scaleFactor) + (lineIndex * ((lineHeight + lineSpacing) * scaleFactor));
        const bassY = trebleY + (staffSpacing * scaleFactor);
        
        const trebleStaves: Stave[] = [];
        const bassStaves: Stave[] = [];
        
        for (let measureIndex = startMeasure; measureIndex < endMeasure; measureIndex++) {
          const localMeasureIndex = measureIndex - startMeasure;
          const xPosition = (LINE_START_PX * scaleFactor) + (localMeasureIndex * (measureWidth * scaleFactor));
          const isLastMeasure = measureIndex === totalMeasures - 1;
          
          const opens = { opensLine: localMeasureIndex === 0, opensScore: measureIndex === 0 };
          const endBar = isLastMeasure ? BarlineType.REPEAT_END : BarlineType.SINGLE;
          const staveWidth = measureWidth * scaleFactor;

          const trebleStave = createStave('treble', xPosition, trebleY, staveWidth, opens);
          trebleStave.setEndBarType(endBar);
          trebleStaves.push(trebleStave);

          const bassStave = createStave('bass', xPosition, bassY, staveWidth, opens);
          bassStave.setEndBarType(endBar);
          bassStaves.push(bassStave);
        }
        
        trebleStaves.forEach(stave => stave.setContext(context).draw());
        bassStaves.forEach(stave => stave.setContext(context).draw());
        
        if (trebleStaves.length > 0 && bassStaves.length > 0) {
          const connector = new StaveConnector(trebleStaves[0], bassStaves[0]);
          connector.setType(StaveConnector.type.BRACE);
          connector.setContext(context).draw();
        }
        
        for (let i = 0; i < trebleStaves.length - 1; i++) {
          const connector = new StaveConnector(trebleStaves[i], trebleStaves[i + 1]);
          connector.setType(StaveConnector.type.SINGLE);
          connector.setContext(context).draw();
        }
        for (let i = 0; i < bassStaves.length - 1; i++) {
          const connector = new StaveConnector(bassStaves[i], bassStaves[i + 1]);
          connector.setType(StaveConnector.type.SINGLE);
          connector.setContext(context).draw();
        }
        
        if (endMeasure === totalMeasures) {
          lastTrebleStaveGlobal = trebleStaves[trebleStaves.length - 1];
          lastBassStaveGlobal = bassStaves[bassStaves.length - 1];
        }
        
        const firstNoteRefs: Map<number, { note: StaveNote; trebleNotes: StaveNote[] }> = new Map();
        
        for (let measureIndex = startMeasure; measureIndex < endMeasure; measureIndex++) {
          const localMeasureIndex = measureIndex - startMeasure;
          const trebleStave = trebleStaves[localMeasureIndex];
          const bassStave = bassStaves[localMeasureIndex];
          const styledChord = expandedStyledChords[measureIndex];
          
          const measure = buildMeasure(styledChord, state);
          const { trebleNotes, bassNotes, trebleVoice, bassVoice } = measure;
          
          const formatWidth = trebleStave.getX() + trebleStave.getWidth()
            - trebleStave.getNoteStartX() - MEASURE_END_PX * scaleFactor;
          formatMeasure(measure, Math.max(30 * scaleFactor, formatWidth));

          const trebleBeams = generateChordClefBeams(trebleNotes, state.timeSignature, 'treble');
          const bassBeams = generateChordClefBeams(bassNotes, state.timeSignature, 'bass');
          suppressBeamedNoteFlags(trebleBeams);
          suppressBeamedNoteFlags(bassBeams);
          
          trebleVoice.draw(context, trebleStave);
          bassVoice.draw(context, bassStave);

          redrawBeamedStemsIfMissing(trebleNotes, context);
          redrawBeamedStemsIfMissing(bassNotes, context);
          
          trebleBeams.forEach(beam => beam.setContext(context).draw());
          bassBeams.forEach(beam => beam.setContext(context).draw());
          removeBeamedNoteFlags([...trebleBeams, ...bassBeams]);

          // Capture SVG element references for later highlight toggling
          for (const [clef, notes] of [['treble', trebleNotes], ['bass', bassNotes]] as const) {
            notes.forEach((note, groupIndex) => {
              const svgEl = note.getSVGElement();
              if (svgEl) noteElementMapRef.current.set(`${measureIndex}:${clef}:${groupIndex}`, svgEl);
            });
          }
          
          const firstNote = trebleNotes.length > 0 ? trebleNotes[0] : (bassNotes.length > 0 ? bassNotes[0] : null);
          if (firstNote) {
            firstNoteRefs.set(measureIndex, { note: firstNote, trebleNotes });
            const anchorElement = firstNote.getSVGElement();
            if (anchorElement) {
              measureAnchorMapRef.current.set(measureIndex, anchorElement);
            }
          }
        }
        
        const svgElement = containerRef.current?.querySelector('svg');
        if (svgElement) {
          for (let measureIndex = startMeasure; measureIndex < endMeasure; measureIndex++) {
            const chordName = expandedChordNames[measureIndex];
            if (!chordName) continue;
            
            const localMeasureIndex = measureIndex - startMeasure;
            const trebleStave = trebleStaves[localMeasureIndex];
            
            let xPosition: number;
            const noteRef = firstNoteRefs.get(measureIndex);
            if (noteRef) {
              try {
                const bounds = noteRef.note.getBoundingBox();
                if (bounds) {
                  xPosition = bounds.getX();
                } else {
                  xPosition = trebleStave.getX() + (localMeasureIndex === 0 ? (60 + (keySig.count * 4)) * scaleFactor : 40 * scaleFactor);
                }
              } catch {
                xPosition = trebleStave.getX() + (localMeasureIndex === 0 ? (100 + (keySig.count * 7)) * scaleFactor : 25 * scaleFactor);
              }
            } else {
              xPosition = trebleStave.getX() + (localMeasureIndex === 0 ? 100 + (keySig.count * 7) : 25);
            }
            
            const nameEndX = xPosition + chordName.length * CHORD_NAME_PX * 0.7 * scaleFactor;
            const notesTopY = Math.min(
              Infinity,
              ...(noteRef?.trebleNotes ?? [])
                .filter((note) => note.getAbsoluteX() < nameEndX)
                .map(noteTopY)
            );
            const yPosition = Math.min(trebleY + 5 * scaleFactor, notesTopY - 5 * scaleFactor);
            
            const textElement = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            textElement.setAttribute('x', String(xPosition));
            textElement.setAttribute('y', String(yPosition));
            textElement.setAttribute('font-family', 'Arial, sans-serif');
            textElement.setAttribute('font-size', String(CHORD_NAME_PX * scaleFactor));
            textElement.setAttribute('font-weight', 'bold');
            textElement.setAttribute('fill', '#1e293b');
            textElement.setAttribute('text-anchor', 'start');
            textElement.setAttribute('dominant-baseline', 'baseline');
            textElement.textContent = chordName;
            svgElement.appendChild(textElement);
          }
        }
      }
      
      if (lastTrebleStaveGlobal && lastBassStaveGlobal) {
        const barlineConnector = new StaveConnector(lastTrebleStaveGlobal, lastBassStaveGlobal);
        barlineConnector.setType(StaveConnector.type.SINGLE_RIGHT);
        barlineConnector.setContext(context).draw();
      }

      // Apply initial highlights if any are active right now
      if (activeNoteGroups.size > 0) {
        applyHighlights(activeNoteGroups);
      }
      
    } catch (error) {
      console.error('Error rendering chord score:', error);
      console.error('Error details:', {
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
        state: {
          progression: state.progression.progression,
          key: state.key,
          timeSignature: state.timeSignature,
          stylingStrategy: state.stylingStrategy,
        },
      });
      if (containerRef.current) {
        containerRef.current.innerHTML = `<p style="color: red; padding: 2rem;">Chord score failed to render: ${error instanceof Error ? error.message : String(error)}. Try again.</p>`;
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- activeNoteGroups handled separately to avoid full re-render
  }, [state, layoutWidth, musicFontReady]);

  // Lightweight highlight effect — toggles fill/stroke on existing SVG elements without re-rendering
  useEffect(() => {
    applyHighlights(activeNoteGroups);
  }, [activeNoteGroups, applyHighlights]);

  useEffect(() => {
    if (!isPlaying || currentChordIndex === null || currentChordIndex === undefined) return;
    const target =
      measureAnchorMapRef.current.get(currentChordIndex)
      ?? containerRef.current?.querySelector(`[data-measure-index="${currentChordIndex}"]`) as SVGElement | null;
    if (!target) return;
    scrollPlaybackTarget({
      marker: currentChordIndex,
      target,
      state: autoScrollStateRef.current,
      scrollContainer: scrollContainerRef.current,
      minIntervalMs: 100,
      minDeltaPx: 40,
      preferredTopRatio: 0.3,
      allowBackward: true,
    });
  }, [isPlaying, currentChordIndex]);

  useEffect(() => {
    if (isPlaying) return;
    autoScrollStateRef.current.lastMarker = null;
    autoScrollStateRef.current.lastScrollAtMs = 0;
    autoScrollStateRef.current.lastTargetTop = null;
  }, [isPlaying]);

  return (
    <div className="chord-score-container" ref={containerRef} />
  );
};

export default ChordScoreRenderer;
