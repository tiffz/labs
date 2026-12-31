import type { RefObject } from 'react';
import type { SongKey } from '../../shared/music/songKeyFormat';
import type { TimeSignature } from '../../shared/rhythm/types';
import type { SubdivisionLevel } from '../../shared/audio/metronome/types';
import type { ExportSourceAdapter } from '../../shared/music/exportTypes';
import type { SongRhythmStatus } from '../hooks/useSongRhythmStatus';
import LyricScore from './LyricScore';
import WordsScoreActionsBar from './WordsScoreActionsBar';
import type { NotationSectionBlock } from '../utils/wordsChordExportText';

export type WordsNotationPanelProps = {
  rhythmStatus: SongRhythmStatus;
  onRetryRhythm: () => void;
  notationScrollRef: RefObject<HTMLElement | null>;
  scoreActionsRef: RefObject<HTMLDivElement | null>;
  isScoreActionsStuck: boolean;
  scoreMeasureCount: number;
  estimatedSongDuration: string;
  scoreZoom: number;
  onZoomOut: () => void;
  onZoomIn: () => void;
  exportButtonRef: RefObject<HTMLButtonElement | null>;
  exportMenuOpen: boolean;
  onToggleExportMenu: () => void;
  onCloseExportMenu: () => void;
  onCopyLyrics: () => void;
  onCopyAsciiChart: () => void;
  onDownloadPdf: () => void;
  onOpenSharedExport: () => void;
  sharedExportOpen: boolean;
  onCloseSharedExport: () => void;
  exportAdapter: ExportSourceAdapter;
  notationSectionBlocks: NotationSectionBlock[];
  notationSectionRefs: RefObject<Map<string, HTMLElement>>;
  timeSignature: TimeSignature;
  songKey: SongKey;
  metronomeEnabled: boolean;
  metronomeSubdivisionLevel: SubdivisionLevel;
  autoFollowPlayback: boolean;
  isPlaying: boolean;
  playbackScrollContainer: HTMLElement | null;
  notation: string;
  darbukaEditUrl: string;
  onScoreDrawn: () => void;
};

/** Stands in for the score while the song's words wait for their pronunciations. */
function WordsRhythmPending({
  status,
  onRetry,
}: {
  status: Exclude<SongRhythmStatus, 'ready'>;
  onRetry: () => void;
}) {
  return (
    <div className="words-rhythm-pending" role="status">
      {status === 'loading' ? (
        <p>Loading pronunciations…</p>
      ) : (
        <>
          <p>Could not load pronunciations. Check your connection and try again, or refresh the page.</p>
          <button type="button" className="words-button" onClick={onRetry}>
            try again
          </button>
        </>
      )}
    </div>
  );
}

export default function WordsNotationPanel({
  rhythmStatus,
  onRetryRhythm,
  notationScrollRef,
  scoreActionsRef,
  isScoreActionsStuck,
  scoreMeasureCount,
  estimatedSongDuration,
  scoreZoom,
  onZoomOut,
  onZoomIn,
  exportButtonRef,
  exportMenuOpen,
  onToggleExportMenu,
  onCloseExportMenu,
  onCopyLyrics,
  onCopyAsciiChart,
  onDownloadPdf,
  onOpenSharedExport,
  sharedExportOpen,
  onCloseSharedExport,
  exportAdapter,
  notationSectionBlocks,
  notationSectionRefs,
  timeSignature,
  songKey,
  metronomeEnabled,
  metronomeSubdivisionLevel,
  autoFollowPlayback,
  isPlaying,
  playbackScrollContainer,
  notation,
  darbukaEditUrl,
  onScoreDrawn,
}: WordsNotationPanelProps) {
  return (
    <article className="words-rhythm-card" ref={notationScrollRef}>
      <WordsScoreActionsBar
        hasRhythm={rhythmStatus === 'ready'}
        actionsRef={scoreActionsRef}
        isStuck={isScoreActionsStuck}
        scoreMeasureCount={scoreMeasureCount}
        estimatedSongDuration={estimatedSongDuration}
        scoreZoom={scoreZoom}
        onZoomOut={onZoomOut}
        onZoomIn={onZoomIn}
        exportButtonRef={exportButtonRef}
        exportMenuOpen={exportMenuOpen}
        onToggleExportMenu={onToggleExportMenu}
        onCloseExportMenu={onCloseExportMenu}
        onCopyLyrics={onCopyLyrics}
        onCopyAsciiChart={onCopyAsciiChart}
        onDownloadPdf={onDownloadPdf}
        onOpenSharedExport={onOpenSharedExport}
        sharedExportOpen={sharedExportOpen}
        onCloseSharedExport={onCloseSharedExport}
        exportAdapter={exportAdapter}
      />
      {rhythmStatus === 'ready' ? (
        <>
          <div className="words-notation-sections">
            {notationSectionBlocks.map((block) => (
              <section
                key={block.id}
                className={`words-notation-section${
                  block.isLoopActive ? ' is-active' : ''
                }`}
                ref={(element) => {
                  if (element) notationSectionRefs.current.set(block.id, element);
                  else notationSectionRefs.current.delete(block.id);
                }}
              >
                <h3 className="words-notation-section-title">{block.title}</h3>
                <LyricScore
                  rhythm={block.rhythm}
                  timeSignature={timeSignature}
                  chordKey={songKey}
                  measureNumberOffset={block.measureNumberOffset}
                  showMeasureNumbers={block.showMeasureNumbers}
                  currentNote={block.localCurrentNote}
                  currentMetronomeBeat={block.localCurrentMetronomeBeat}
                  metronomeEnabled={metronomeEnabled}
                  metronomeSubdivisionLevel={metronomeSubdivisionLevel}
                  chordLabelsByMeasure={block.localChordLabelsByMeasure}
                  chordStyleByMeasure={block.localChordStyleByMeasure}
                  activeChordMeasure={block.localActiveChordMeasure}
                  hitMap={block.localHitMap}
                  autoFollowPlayback={autoFollowPlayback}
                  isPlaying={isPlaying}
                  zoomLevel={scoreZoom}
                  scrollContainer={playbackScrollContainer}
                  onDrawn={onScoreDrawn}
                />
              </section>
            ))}
          </div>
          <div className="word-rhythm-output">
            <strong>Notation:</strong>{' '}
            <code>
              {/* Each bar is a box of its own, so a line ends after a bar line, never inside a bar. */}
              {notation.match(/[^|]+\|?|\|/g)?.map((bar, index) => (
                <span key={index} className="words-notation-bar">
                  {bar}
                </span>
              )) ?? '(empty)'}
            </code>{' '}
            <a
              className="words-edit-link"
              href={darbukaEditUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              Edit in Darbuka Trainer
            </a>
          </div>
        </>
      ) : (
        <WordsRhythmPending status={rhythmStatus} onRetry={onRetryRhythm} />
      )}
    </article>
  );
}
