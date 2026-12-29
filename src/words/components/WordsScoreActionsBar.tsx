import { lazy, Suspense, type RefObject } from 'react';
import AnchoredPopover from '../../shared/components/AnchoredPopover';
import '../../shared/components/labsMenuItem.css';
import type { ExportSourceAdapter } from '../../shared/music/exportTypes';

// Its audio encoders are ~60 KB, so they load when someone exports.
const SharedExportPopover = lazy(() => import('../../shared/components/music/SharedExportPopover'));

export type WordsScoreActionsBarProps = {
  /** False while the song waits for the dictionary: there is nothing to measure or export yet. */
  hasRhythm: boolean;
  actionsRef: RefObject<HTMLDivElement | null>;
  isStuck: boolean;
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
};

export default function WordsScoreActionsBar({
  hasRhythm,
  actionsRef,
  isStuck,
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
}: WordsScoreActionsBarProps) {
  return (
    <div ref={actionsRef} className={`words-score-actions${isStuck ? ' is-stuck' : ''}`}>
      <div className="words-score-stats">
        {hasRhythm ? (
          <>
            <span>{scoreMeasureCount} measures</span>
            <span>~{estimatedSongDuration}</span>
          </>
        ) : null}
      </div>
      <div className="words-score-zoom">
        <button
          className="words-button words-button-icon"
          type="button"
          onClick={onZoomOut}
          aria-label="Zoom out notation"
        >
          <span className="material-symbols-outlined">remove</span>
        </button>
        <span>{Math.round(scoreZoom * 100)}%</span>
        <button
          className="words-button words-button-icon"
          type="button"
          onClick={onZoomIn}
          aria-label="Zoom in notation"
        >
          <span className="material-symbols-outlined">add</span>
        </button>
      </div>
      <button
        ref={exportButtonRef}
        className="words-button"
        type="button"
        onClick={onToggleExportMenu}
        disabled={!hasRhythm}
      >
        Export song
      </button>
      <AnchoredPopover
        open={exportMenuOpen && hasRhythm}
        anchorEl={exportButtonRef.current}
        onClose={onCloseExportMenu}
        placement="bottom-end"
        paperClassName="words-dropdown-menu words-export-menu"
      >
        <div className="words-export-menu-list">
          <button
            type="button"
            className="labs-menu-item"
            onClick={onCopyLyrics}
          >
            Copy lyrics
          </button>
          <button
            type="button"
            className="labs-menu-item"
            onClick={onCopyAsciiChart}
          >
            Copy ASCII chord chart
          </button>
          <button
            type="button"
            className="labs-menu-item"
            onClick={onDownloadPdf}
          >
            Download chord chart PDF
          </button>
          <button
            type="button"
            className="labs-menu-item"
            onClick={onOpenSharedExport}
          >
            Export audio / MIDI…
          </button>
        </div>
      </AnchoredPopover>
      {sharedExportOpen && hasRhythm ? (
        <Suspense fallback={null}>
          <SharedExportPopover
            open
            anchorEl={exportButtonRef.current}
            onClose={onCloseSharedExport}
            adapter={exportAdapter}
            persistKey="words"
          />
        </Suspense>
      ) : null}
    </div>
  );
}
