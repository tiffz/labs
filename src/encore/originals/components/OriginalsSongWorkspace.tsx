import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { alpha, useTheme } from '@mui/material/styles';
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import type { ChartPlaybackStep } from '../../../shared/music/chordPro/chartPlaybackSequence';
import { serializeChartLayoutToChordPro } from '../../../shared/music/chordPro/chordChartLayout';
import {
  applySectionChordsToSameType,
  applySectionDrumsToSameType,
  countSameTypeSections,
  sectionCountLabel,
} from '../applySectionToSameType';
import { useLabsUndo } from '../../../shared/undo/LabsUndoContext';
import {
  encoreSurfaceBandPadY,
  encoreSurfaceContentPad,
  encoreSurfacePadX,
} from '../../theme/encoreM3Layout';
import { encoreHairline, encoreRadius, encoreShadowSurface } from '../../theme/encoreUiTokens';
import { useOriginalsChordNotation } from '../hooks/useOriginalsChordNotation';
import { useOriginalsChartLayout } from '../hooks/useOriginalsChartLayout';
import {
  isStageComplete,
  toggleStageCompletion,
} from '../originalsWorkflowCompletion';
import { applicableWorkflowStage, workflowStageCaption, workflowStageShortLabel, type OriginalsWorkflowStage } from '../originalsWorkflowStages';
import {
  persistWorkflowStage,
  readPersistedWorkflowStage,
} from '../originalsWorkflowStagePersistence';
import type { EncoreOriginalSong } from '../types';
import { originalSongTimeSignature } from '../types';
import { setOriginalsSectionPlaybackOverride, type OriginalsSectionPlaybackOverride } from '../sectionPlaybackOverrides';
import { OriginalsChartPlaybackProvider } from '../context/OriginalsChartPlaybackContext';
import { OriginalsBrainstormStage } from './OriginalsBrainstormStage';
import { OriginalsChordPalette } from './chart/OriginalsChordPalette';
import { OriginalsChordsStageToolbar } from './OriginalsChordsStageToolbar';
import { OriginalsPaintChordsEditor } from './OriginalsPaintChordsEditor';
import { OriginalsTakesStage } from './OriginalsTakesStage';
import { OriginalsWriteLyricsEditor } from './OriginalsWriteLyricsEditor';

const ORIGINALS_CHORD_PLAYBACK_STORAGE_KEY = 'encore-originals-chord-playback-settings';

export type OriginalsSongWorkspaceProps = {
  song: EncoreOriginalSong;
  /** When set (e.g. from view-mode section Edit), opens write workspace at this stage. */
  initialWorkflowStage?: OriginalsWorkflowStage;
  /** Chords stage: toolbar + chart are direct children of the page scroll region. */
  integratedPageScroll?: boolean;
  /** Lyrics / brainstorm stages: workspace grows with content inside the page scroll region. */
  pageScrollIntegrated?: boolean;
  onWorkflowStageChange?: (stage: OriginalsWorkflowStage) => void;
  /** Flush pending chart/history autosave before switching workflow tabs. */
  onBeforeWorkflowStageChange?: () => void;
  onChartChange: (chordPro: string) => void;
  onSongChange: (patch: Partial<EncoreOriginalSong>) => void;
  onPersist: (next: EncoreOriginalSong) => void | Promise<void>;
  /** Shown by the page: an import changes stage, which remounts this workspace. */
  onChartPasteMessage: (message: string) => void;
};

export function OriginalsSongWorkspace({
  song,
  initialWorkflowStage,
  integratedPageScroll = false,
  pageScrollIntegrated = false,
  onWorkflowStageChange,
  onBeforeWorkflowStageChange,
  onChartChange,
  onSongChange,
  onPersist,
  onChartPasteMessage,
}: OriginalsSongWorkspaceProps): ReactElement {
  const theme = useTheme();
  const [storedStage, setStage] = useState<OriginalsWorkflowStage>(
    () => initialWorkflowStage ?? readPersistedWorkflowStage(song.id, song),
  );
  // An instrumental has no "Write lyrics" stage; a song left there (or just switched) shows chords.
  const stage = applicableWorkflowStage(song, storedStage);
  const [applySnack, setApplySnack] = useState<string | null>(null);
  const { undo: undoLast } = useLabsUndo();
  const { notation: chordNotation, setNotation: setChordNotation } = useOriginalsChordNotation(song.id);
  const [activePlaybackStep, setActivePlaybackStep] = useState<ChartPlaybackStep | null>(null);
  const chart = useOriginalsChartLayout(song.lyricsAndChords, onChartChange, song.key);

  useEffect(() => {
    if (initialWorkflowStage != null && initialWorkflowStage !== stage) {
      setStage(initialWorkflowStage);
    }
  }, [initialWorkflowStage, stage]);

  useEffect(() => {
    onWorkflowStageChange?.(stage);
  }, [onWorkflowStageChange, stage]);

  useEffect(() => {
    persistWorkflowStage(song.id, stage);
  }, [song.id, stage]);

  const handleArmChord = useCallback(
    (chord: string | null) => {
      if (chord && chart.selectedChord) {
        chart.onSwapChord(chart.selectedChord, chord);
        return;
      }
      if (chord && chart.selectedWord) {
        chart.onPlaceChord(chart.selectedWord, chord);
        return;
      }
      if (chord) {
        chart.setArmedChord(chord);
        chart.onClearSelection();
        return;
      }
      chart.setArmedChord(null);
    },
    [chart],
  );

  const onDeleteSelectedChord = useCallback(() => {
    const sel = chart.selectedChord;
    if (!sel) return;
    chart.onRemoveChord(sel.sectionId, sel.lineId, sel.chordId);
  }, [chart]);

  const onSectionPlaybackOverrideChange = useCallback(
    (sectionId: string, override: OriginalsSectionPlaybackOverride | null) => {
      onSongChange({
        sectionPlaybackOverrides: setOriginalsSectionPlaybackOverride(
          song.sectionPlaybackOverrides,
          sectionId,
          override,
        ),
      });
    },
    [onSongChange, song.sectionPlaybackOverrides],
  );

  // Bulk apply runs through onPersist (structural, undoable) so one Cmd+Z reverts the whole apply.
  // The apply fully replaces the siblings, so we confirm with a snackbar that carries Undo.
  const onApplyChordsToSameType = useCallback(
    (sectionId: string) => {
      const source = chart.layout.sections.find((s) => s.sectionId === sectionId);
      if (!source) return;
      const nextChordPro = serializeChartLayoutToChordPro(
        applySectionChordsToSameType(chart.layout, sectionId),
      );
      if (nextChordPro === song.lyricsAndChords) return;
      void onPersist({
        ...song,
        lyricsAndChords: nextChordPro,
        updatedAt: new Date().toISOString(),
      });
      const affected = Math.max(0, countSameTypeSections(chart.layout, sectionId) - 1);
      setApplySnack(`Chords copied to ${sectionCountLabel(source.type, affected)}.`);
    },
    [chart.layout, onPersist, song],
  );

  const onApplyDrumsToSameType = useCallback(
    (sectionId: string) => {
      const source = chart.layout.sections.find((s) => s.sectionId === sectionId);
      if (!source) return;
      const nextOverrides = applySectionDrumsToSameType(
        song.sectionPlaybackOverrides,
        chart.layout,
        sectionId,
      );
      if (
        JSON.stringify(nextOverrides ?? null) ===
        JSON.stringify(song.sectionPlaybackOverrides ?? null)
      ) {
        return;
      }
      void onPersist({
        ...song,
        sectionPlaybackOverrides: nextOverrides,
        updatedAt: new Date().toISOString(),
      });
      const affected = Math.max(0, countSameTypeSections(chart.layout, sectionId) - 1);
      setApplySnack(`Drums copied to ${sectionCountLabel(source.type, affected)}.`);
    },
    [chart.layout, onPersist, song],
  );

  const onUndoApply = useCallback(() => {
    setApplySnack(null);
    void undoLast();
  }, [undoLast]);

  const songTimeSignature = useMemo(() => originalSongTimeSignature(song), [song]);

  const onStageChange = useCallback(
    (next: OriginalsWorkflowStage) => {
      if (next !== stage) {
        if (stage === 'write') {
          chart.flushWriteReconcile();
        }
        onBeforeWorkflowStageChange?.();
      }
      setStage(next);
      if (next !== 'chords') {
        chart.setArmedChord(null);
        chart.onClearSelection();
      }
    },
    [chart, onBeforeWorkflowStageChange, stage],
  );

  const onImportPastedChart = useCallback(
    (raw: string) => {
      const result = chart.onImportPastedChart(raw);
      if (result.ok) {
        // The import message says it read these, so save them with the chart.
        const { key, bpm } = result.metadata ?? {};
        if (key || bpm) onSongChange({ ...(key ? { key } : {}), ...(bpm ? { tempo: bpm } : {}) });
        onStageChange('chords');
      }
      if (result.notifyUser) {
        onChartPasteMessage(result.message);
      }
      return result;
    },
    [chart, onChartPasteMessage, onSongChange, onStageChange],
  );

  const onPastePlainTextChart = useCallback(
    (raw: string) => onImportPastedChart(raw).ok,
    [onImportPastedChart],
  );

  useEffect(() => {
    const flush = chart.flushWriteReconcile;
    return () => {
      flush();
    };
  }, [chart.flushWriteReconcile]);

  const onToggleStageComplete = useCallback(() => {
    void onPersist(toggleStageCompletion(song, stage));
  }, [onPersist, song, stage]);

  const stageTitle = useMemo(() => workflowStageShortLabel(stage), [stage]);
  const stageCaption = useMemo(() => workflowStageCaption(stage), [stage]);
  const stageDone = isStageComplete(song, stage);
  const isBrainstorm = stage === 'brainstorm';
  const isChords = stage === 'chords';
  const isWrite = stage === 'write';
  const chordsIntegratedScroll = isChords && integratedPageScroll;
  const growsWithPageScroll = pageScrollIntegrated && !chordsIntegratedScroll;
  const showStageTitleBand = Boolean(stageCaption) || isBrainstorm;
  /** Chords keeps “Mark complete” on the stage toolbar only (saves a band of height). */
  const showMarkCompleteRow = !showStageTitleBand && !isChords;

  return (
    <Box
      className={[
        'encore-originals-workspace',
        isBrainstorm ? 'encore-originals-workspace--brainstorm' : '',
        isChords ? 'encore-originals-workspace--chords' : '',
        chordsIntegratedScroll ? 'encore-originals-workspace--chords-integrated' : '',
        isWrite ? 'encore-originals-workspace--write' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      sx={
        chordsIntegratedScroll
          ? { display: 'contents' }
          : growsWithPageScroll
            ? {
                flexShrink: 0,
                display: 'flex',
                flexDirection: 'column',
                bgcolor: 'background.paper',
              }
            : {
                flex: 1,
                minHeight: 0,
                display: 'flex',
                flexDirection: 'column',
                borderRadius: encoreRadius,
                border: 1,
                borderColor: encoreHairline,
                boxShadow: encoreShadowSurface,
                bgcolor: 'background.paper',
                overflow: 'hidden',
              }
      }
    >
      {showStageTitleBand ? (
        <Stack
          direction="row"
          spacing={3}
          sx={{
            alignItems: "flex-start",
            justifyContent: "space-between",
            px: encoreSurfacePadX,
            py: encoreSurfaceBandPadY,
            borderBottom: 1,
            borderColor: encoreHairline
          }}>
          <Stack spacing={1} sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="h6" component="h2" sx={{ fontWeight: 700, lineHeight: 1.3, letterSpacing: '-0.01em' }}>
              {stageTitle}
            </Typography>
            {stageCaption ? (
              <Typography
                variant="body2"
                sx={{
                  color: "text.secondary",
                  lineHeight: 1.65,
                  maxWidth: '40rem'
                }}>
                {stageCaption}
              </Typography>
            ) : null}
          </Stack>
          <Button
            size="small"
            variant="text"
            onClick={onToggleStageComplete}
            startIcon={stageDone ? <CheckCircleIcon fontSize="small" /> : <CheckCircleOutlineIcon fontSize="small" />}
            sx={{
              flexShrink: 0,
              alignSelf: 'flex-start',
              mt: 0.5,
              textTransform: 'none',
              fontWeight: 600,
              color: stageDone ? 'primary.main' : 'text.secondary',
              '&:hover': {
                bgcolor: alpha(theme.palette.primary.main, stageDone ? 0.08 : 0.04),
              },
            }}
          >
            {stageDone ? 'Completed' : 'Mark complete'}
          </Button>
        </Stack>
      ) : showMarkCompleteRow ? (
        <Stack
          direction="row"
          sx={{
            justifyContent: "flex-end",
            px: encoreSurfacePadX,
            py: 0.75,
            borderBottom: 1,
            borderColor: encoreHairline,
            flexShrink: 0
          }}>
          <Button
            size="small"
            variant="text"
            onClick={onToggleStageComplete}
            startIcon={stageDone ? <CheckCircleIcon fontSize="small" /> : <CheckCircleOutlineIcon fontSize="small" />}
            sx={{
              textTransform: 'none',
              fontWeight: 600,
              color: stageDone ? 'primary.main' : 'text.secondary',
              '&:hover': {
                bgcolor: alpha(theme.palette.primary.main, stageDone ? 0.08 : 0.04),
              },
            }}
          >
            {stageDone ? 'Completed' : 'Mark complete'}
          </Button>
        </Stack>
      ) : null}
      <Box
        className={[
          'encore-originals-workspace-content',
          isChords ? 'encore-originals-workspace-content--chords' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        sx={
          chordsIntegratedScroll
            ? { display: 'contents' }
            : growsWithPageScroll
              ? {
                  flexShrink: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  px: isBrainstorm || isChords ? 0 : encoreSurfaceContentPad,
                  py: isBrainstorm || isChords ? 0 : encoreSurfaceContentPad,
                }
              : {
                  flex: 1,
                  minHeight: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  px: isBrainstorm || isChords ? 0 : encoreSurfaceContentPad,
                  py: isBrainstorm || isChords ? 0 : encoreSurfaceContentPad,
                }
        }
      >
        {stage === 'brainstorm' ? (
          <OriginalsBrainstormStage
            song={song}
            onBrainstormHtmlChange={(brainstormHtml) => onSongChange({ brainstormHtml })}
            onSongChange={(next) => void onPersist(next)}
            onPastePlainTextChart={onPastePlainTextChart}
          />
        ) : stage === 'write' ? (
          <OriginalsWriteLyricsEditor
            value={chart.writeDocument}
            onChange={chart.onWriteChange}
            onImportPastedChart={onImportPastedChart}
            minRows={12}
            fillViewportHeight={!growsWithPageScroll}
          />
        ) : stage === 'chords' ? (
          <>
            <OriginalsChartPlaybackProvider
              layout={chart.layout}
              tempo={song.tempo}
              storageKey={ORIGINALS_CHORD_PLAYBACK_STORAGE_KEY}
              sectionPlaybackOverrides={song.sectionPlaybackOverrides}
              onActiveStepChange={setActivePlaybackStep}
            >
              <Box className="in-scroll-region__sticky-surface encore-originals-chords-sticky-chrome encore-originals-no-print">
                <Box className="encore-originals-chords-toolbar-band">
                  <OriginalsChordsStageToolbar
                    song={song}
                    layout={chart.layout}
                    stageDone={stageDone}
                    onActivePlaybackStepChange={setActivePlaybackStep}
                    onSongChange={onSongChange}
                    onPersist={onPersist}
                    onToggleStageComplete={onToggleStageComplete}
                  />
                </Box>
                <Box className="encore-originals-chord-palette">
                  <OriginalsChordPalette
                    songKey={song.key}
                    armedChord={chart.armedChord}
                    notation={chordNotation}
                    selectedChord={chart.selectedChord}
                    selectedWord={chart.selectedWord}
                    onArm={handleArmChord}
                    onNotationChange={setChordNotation}
                    onClearSelection={chart.onClearSelection}
                  />
                </Box>
              </Box>
              <Box className="encore-originals-chords-chart-surface encore-originals-chart-surface--flat">
                <OriginalsPaintChordsEditor
                  layout={chart.layout}
                  songKey={song.key}
                  notation={chordNotation}
                  armedChord={chart.armedChord}
                  selectedChord={chart.selectedChord}
                  selectedWord={chart.selectedWord}
                  activePlaybackStep={activePlaybackStep}
                  tempo={song.tempo}
                  timeSignature={songTimeSignature}
                  sectionPlaybackOverrides={song.sectionPlaybackOverrides}
                  onArm={handleArmChord}
                  onClearSelection={chart.onClearSelection}
                  onStamp={chart.onStamp}
                  onSelectChord={(sectionId, lineId, charIndex, chordId) =>
                    chart.onSelectChord({ sectionId, lineId, charIndex, chordId })
                  }
                  onSelectWord={(sectionId, lineId, charIndex) =>
                    chart.onSelectWord({ sectionId, lineId, charIndex })
                  }
                  onDeleteSelected={onDeleteSelectedChord}
                  onApplySectionProgression={chart.onApplySectionProgression}
                  onSectionPlaybackOverrideChange={onSectionPlaybackOverrideChange}
                  onApplyChordsToSameType={onApplyChordsToSameType}
                  onApplyDrumsToSameType={onApplyDrumsToSameType}
                />
              </Box>
            </OriginalsChartPlaybackProvider>
          </>
        ) : (
          <OriginalsTakesStage
            song={song}
            onChange={(next) => void onPersist(next)}
            onOpenBrainstorm={() => onStageChange('brainstorm')}
          />
        )}
      </Box>
      <Snackbar
        open={Boolean(applySnack)}
        autoHideDuration={6000}
        message={applySnack ?? ''}
        onClose={() => setApplySnack(null)}
        action={
          <Button color="secondary" size="small" onClick={onUndoApply}>
            Undo
          </Button>
        }
      />
    </Box>
  );
}
