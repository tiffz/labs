import { useEffect, useMemo, useState, type ReactNode } from 'react';
import LabsSelect from '../LabsSelect';
import AnchoredPopover from '../AnchoredPopover';
import './sharedExportPopover.css';
import {
  DEFAULT_EXPORT_QUALITY,
  EXPORT_FORMATS,
  isScoreExportFormat,
  type ExportFormat,
  type ExportSourceAdapter,
} from '../../music/exportTypes';
import { executeExport, formatDuration } from '../../music/exportService';

interface SharedExportPopoverProps {
  open: boolean;
  anchorEl: HTMLElement | null;
  onClose: () => void;
  adapter: ExportSourceAdapter;
  persistKey?: string;
  /** Hide loop count for full-length sources (e.g. Stanza uploads). */
  hideLoopCount?: boolean;
  headerSlot?: ReactNode;
  footerSlot?: ReactNode;
}

interface PersistedSettings {
  format: ExportFormat;
  loopCount: number;
  selectedStemIds: string[];
  separateStemFiles: boolean;
  mp3BitrateKbps: number;
  scoreTitle?: string;
}

const DEFAULT_SETTINGS: PersistedSettings = {
  format: 'wav',
  loopCount: 1,
  selectedStemIds: [],
  separateStemFiles: false,
  mp3BitrateKbps: DEFAULT_EXPORT_QUALITY.mp3BitrateKbps,
};

function safeParsePersisted(raw: string | null): Partial<PersistedSettings> | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Partial<PersistedSettings>;
  } catch {
    return null;
  }
}

export default function SharedExportPopover({
  open,
  anchorEl,
  onClose,
  adapter,
  persistKey,
  hideLoopCount = false,
  headerSlot,
  footerSlot,
}: SharedExportPopoverProps) {
  const storageKey = useMemo(() => (
    persistKey ? `music-export:${persistKey}` : null
  ), [persistKey]);
  const persisted = useMemo(
    () => safeParsePersisted(storageKey ? window.localStorage.getItem(storageKey) : null),
    [storageKey]
  );
  const [format, setFormat] = useState<ExportFormat>(
    (persisted?.format ?? adapter.defaultFormat ?? DEFAULT_SETTINGS.format)
  );
  const [loopCount, setLoopCount] = useState<number>(persisted?.loopCount ?? DEFAULT_SETTINGS.loopCount);
  const [selectedStemIds, setSelectedStemIds] = useState<string[]>(() => {
    if (persisted?.selectedStemIds && persisted.selectedStemIds.length > 0) {
      return persisted.selectedStemIds;
    }
    return adapter.stems
      .filter((stem) => stem.defaultSelected !== false)
      .map((stem) => stem.id);
  });
  const [separateStemFiles, setSeparateStemFiles] = useState<boolean>(
    persisted?.separateStemFiles ?? DEFAULT_SETTINGS.separateStemFiles
  );
  const [mp3BitrateKbps, setMp3BitrateKbps] = useState<number>(
    persisted?.mp3BitrateKbps ?? DEFAULT_SETTINGS.mp3BitrateKbps
  );
  const [scoreTitle, setScoreTitle] = useState(
    () => persisted?.scoreTitle ?? '',
  );
  const [isExporting, setIsExporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const supported = EXPORT_FORMATS.filter((item) => adapter.supportsFormat(item.id)).map((item) => item.id);
    if (!supported.includes(format)) {
      setFormat(supported[0] ?? 'wav');
    }
  }, [adapter, format]);

  useEffect(() => {
    const validStemIds = new Set(adapter.stems.map((stem) => stem.id));
    setSelectedStemIds((prev) => {
      const next = prev.filter((id) => validStemIds.has(id));
      if (next.length > 0) return next;
      return adapter.stems
        .filter((stem) => stem.defaultSelected !== false)
        .map((stem) => stem.id);
    });
  }, [adapter.stems]);

  useEffect(() => {
    if (!open) return;
    const storedTitle = storageKey
      ? safeParsePersisted(window.localStorage.getItem(storageKey))?.scoreTitle
      : undefined;
    if (storedTitle !== undefined) {
      setScoreTitle(storedTitle);
      return;
    }
    setScoreTitle((previous) => (
      previous.trim()
        ? previous
        : adapter.defaultScoreTitle?.trim() || adapter.fileBaseName || ''
    ));
  }, [open, storageKey, adapter.defaultScoreTitle, adapter.fileBaseName]);

  useEffect(() => {
    if (!storageKey) return;
    const payload: PersistedSettings = {
      format,
      loopCount,
      selectedStemIds,
      separateStemFiles,
      mp3BitrateKbps,
      scoreTitle,
    };
    window.localStorage.setItem(storageKey, JSON.stringify(payload));
  }, [storageKey, format, loopCount, selectedStemIds, separateStemFiles, mp3BitrateKbps, scoreTitle]);

  const stemCount = adapter.stems.length;
  const supportsStems = stemCount > 1;
  const effectiveStemSelection = selectedStemIds.length > 0
    ? selectedStemIds
    : adapter.stems.filter((stem) => stem.defaultSelected !== false).map((stem) => stem.id);
  const effectiveLoopCount = hideLoopCount ? 1 : loopCount;
  const previewSeconds = adapter.estimateDurationSeconds(effectiveLoopCount, effectiveStemSelection);
  const supportedFormats = EXPORT_FORMATS.filter((item) => adapter.supportsFormat(item.id));
  const scoreFormatSelected = isScoreExportFormat(format);
  const canExport = supportedFormats.length > 0 && (
    scoreFormatSelected
      ? Boolean(adapter.renderScoreSheet)
      : format === 'midi'
        ? Boolean(adapter.renderMidi)
        : effectiveStemSelection.length > 0
  );

  const handleToggleStem = (stemId: string) => {
    setSelectedStemIds((prev) => {
      if (prev.includes(stemId)) {
        return prev.filter((id) => id !== stemId);
      }
      return [...prev, stemId];
    });
  };

  const handleExport = async () => {
    if (!canExport || isExporting) return;
    setErrorMessage(null);
    setIsExporting(true);
    try {
      await executeExport({
        adapter,
        format,
        loopCount: effectiveLoopCount,
        selectedStemIds: effectiveStemSelection,
        separateStemFiles: separateStemFiles && supportsStems && format !== 'midi',
        quality: { mp3BitrateKbps },
        scoreTitle: scoreFormatSelected ? scoreTitle : undefined,
      });
      onClose();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Export failed');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <AnchoredPopover
      open={open}
      anchorEl={anchorEl}
      onClose={onClose}
      placement="bottom-end"
      paperClassName={`shared-export-popover shared-export-popover-${adapter.id}`}
    >
      <div className={`shared-export-panel shared-export-panel-${adapter.id}`}>
        <div className="shared-export-title">{adapter.title}</div>
        {headerSlot}
        <div className="shared-export-subtitle">Export file type</div>
        <div className="shared-export-format-list">
          {supportedFormats.map((item) => (
              <label
                key={item.id}
                className="shared-export-format-row"
                title={item.description}
              >
                <input
                  type="radio"
                  name={`shared-export-format-${adapter.id}`}
                  value={item.id}
                  checked={format === item.id}
                  onChange={() => setFormat(item.id)}
                />
                <div className="shared-export-format-label">{item.label}</div>
              </label>
            ))}
        </div>

        {!hideLoopCount && !scoreFormatSelected ? (
        <div className="shared-export-row shared-export-row-inline">
          <label htmlFor={`loops-${adapter.id}`}>Loops</label>
          <input
            id={`loops-${adapter.id}`}
            type="number"
            min={1}
            max={128}
            value={loopCount}
            onChange={(event) => {
              const next = Number.parseInt(event.target.value, 10);
              if (!Number.isNaN(next)) {
                setLoopCount(Math.max(1, Math.min(128, next)));
              }
            }}
          />
        </div>
        ) : null}

        {scoreFormatSelected ? (
          <div className="shared-export-row shared-export-row-stack shared-export-score-title-row">
            <label htmlFor={`score-title-${adapter.id}`}>Score title</label>
            <input
              id={`score-title-${adapter.id}`}
              className="shared-export-score-title-input"
              type="text"
              value={scoreTitle}
              maxLength={120}
              placeholder="Rhythm name"
              onChange={(event) => setScoreTitle(event.target.value)}
            />
          </div>
        ) : null}

        {format === 'mp3' ? (
          <div className="shared-export-row shared-export-row-inline">
            <label htmlFor={`mp3-bitrate-${adapter.id}`}>MP3 quality</label>
            <LabsSelect
              id={`mp3-bitrate-${adapter.id}`}
              value={mp3BitrateKbps}
              onChange={(event) => setMp3BitrateKbps(Number(event.target.value))}
            >
              {[128, 160, 192, 256, 320].map((rate) => (
                <option key={rate} value={rate}>
                  {rate} kbps
                </option>
              ))}
            </LabsSelect>
          </div>
        ) : null}

        {supportsStems && !scoreFormatSelected ? (
          <div className="shared-export-stems">
            <div className="shared-export-subtitle">Parts / stems</div>
            {adapter.stems.map((stem) => (
              <label key={stem.id} className="shared-export-stem-row">
                <input
                  type="checkbox"
                  checked={effectiveStemSelection.includes(stem.id)}
                  onChange={() => handleToggleStem(stem.id)}
                />
                <span>{stem.label}</span>
              </label>
            ))}
            {supportsStems && format !== 'midi' ? (
              <label className="shared-export-stem-row">
                <input
                  type="checkbox"
                  checked={separateStemFiles}
                  onChange={(event) => setSeparateStemFiles(event.target.checked)}
                />
                <span>Export selected stems as separate files</span>
              </label>
            ) : null}
          </div>
        ) : null}

        <div className="shared-export-preview">
          {scoreFormatSelected ? (
            <>Score sheet: <strong>print-ready {format.toUpperCase()}</strong></>
          ) : (
            <>Preview duration: <strong>{formatDuration(previewSeconds)}</strong></>
          )}
        </div>
        {footerSlot}
        {errorMessage ? <div className="shared-export-error">{errorMessage}</div> : null}
        <button
          className="shared-export-action"
          type="button"
          onClick={() => void handleExport()}
          disabled={!canExport || isExporting}
        >
          {isExporting ? 'Exporting…' : 'Export'}
        </button>
      </div>
    </AnchoredPopover>
  );
}
