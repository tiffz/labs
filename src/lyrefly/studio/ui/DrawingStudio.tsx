import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';

import type { ComicPalette } from '../../../shared/palette';
import { LyreflyComicBookPreviewDialog } from '../../components/LyreflyComicBookPreviewDialog';
import {
  createPageNode,
  deleteLyreflyProject,
  deletePageNode,
  renameLyreflyProject,
  reorderComicPages,
  saveLyreflyProject,
  togglePageSpread,
} from '../../db/lyreflyProjectMutations';
import { updateSketchbookSeed } from '../../db/sketchbookMutations';
import { useLyreflyIdentities } from '../../hooks/useLyreflyIdentities';
import {
  useLyreflyArchive,
  useLyreflyPageNodes,
  useLyreflyPageRevisions,
  useLyreflyProject,
  useLyreflyScriptDocument,
  useLyreflyVisualDevAssets,
  useSketchbookSeeds,
} from '../../hooks/useLyreflyProjectData';
import { useLyreflyProjects } from '../../hooks/useLyreflyProjects';
import {
  lyreflyDrawHref,
  lyreflyGalleryHref,
  navigateLyreflyHash,
} from '../../routes/lyreflyHash';
import type { ComicProject, PageNode } from '../../types';
import { BUILT_IN_BRUSHES } from '../engine/pentelBrushPhysics';
import { sendSketchToComic } from '../storage/lyreflyCanvasStorage';
import type { ComicSpeechBubble } from '../types';
import { BookAndExportSheet } from './BookAndExportSheet';
import { BrushFeelPopover } from './BrushFeelPopover';
import { BubbleEditBar } from './BubbleEditBar';
import { ComicLettersPanelsPopover } from './ComicLettersPanelsPopover';
import { FlattingOverlayHud } from './FlattingOverlayHud';
import { FlattingPopover } from './FlattingPopover';
import { LayersPopover } from './LayersPopover';
import { PageFilmstripBar } from './PageFilmstripBar';
import { QuickShapeEditBar } from './QuickShapeEditBar';
import { ScopedPalettePopover } from './ScopedPalettePopover';
import { saveLastStudioSession } from './studioLastSession';
import { StudioLeftRail } from './StudioLeftRail';
import { StudioSideDrawers, type StudioDrawerKind } from './StudioSideDrawers';
import { StudioTopBar, type StudioPopoverKind } from './StudioTopBar';
import { StudioViewHud } from './StudioViewHud';
import { TexturesPopover } from './TexturesPopover';
import { useDrawingStudioController } from './useDrawingStudioController';
import { useStudioComicPalette } from './useStudioLayersAndColors';

export type DrawingStudioProps = {
  mode: 'comic' | 'sketch';
  projectId?: string;
  pageNodeId?: string;
  sketchSeedId?: string;
  pocketMode?: boolean;
  initialDrawer?: 'script' | 'reference' | 'book';
};

export default function DrawingStudio({
  mode,
  projectId,
  pageNodeId,
  sketchSeedId,
  pocketMode = false,
  initialDrawer,
}: DrawingStudioProps): ReactElement {
  const isNarrowPhone = useMediaQuery('(max-width: 599px)');
  const isPocket = pocketMode;
  const hostRef = useRef<HTMLDivElement | null>(null);

  const { projects: allProjects } = useLyreflyProjects();
  const { project, projectHydrated } = useLyreflyProject(mode === 'comic' ? (projectId ?? null) : null);
  const { pageNodes } = useLyreflyPageNodes(mode === 'comic' ? (projectId ?? null) : null);
  const { seeds } = useSketchbookSeeds();
  const { identities } = useLyreflyIdentities();

  const orderedPages = useMemo(() => {
    if (!project) return pageNodes;
    const byId = new Map(pageNodes.map((n) => [n.id, n]));
    const ordered = project.layoutOrder
      .map((id) => byId.get(id))
      .filter((n): n is PageNode => Boolean(n));
    for (const node of pageNodes) {
      if (!ordered.some((o) => o.id === node.id)) ordered.push(node);
    }
    return ordered;
  }, [pageNodes, project]);

  const activePage = useMemo(() => {
    if (mode !== 'comic') return null;
    if (pageNodeId) {
      const match = orderedPages.find((p) => p.id === pageNodeId);
      if (match) return match;
    }
    return orderedPages[0] ?? null;
  }, [mode, orderedPages, pageNodeId]);

  useEffect(() => {
    if (mode !== 'comic' || !project) return;
    if (orderedPages.length === 0 && project.layoutOrder.length === 0) {
      void createPageNode(project, 'Page 1').then((created) => {
        navigateLyreflyHash(lyreflyDrawHref(project.id, created.id));
      });
    }
  }, [mode, orderedPages.length, project]);

  const activeSeed = useMemo(
    () => (mode === 'sketch' && sketchSeedId ? seeds.find((s) => s.id === sketchSeedId) ?? null : null),
    [mode, seeds, sketchSeedId],
  );
  const activeSeries = useMemo(
    () => (project?.seriesId ? identities.series.find((s) => s.id === project.seriesId) ?? null : null),
    [identities.series, project],
  );

  const pageNodeIds = useMemo(() => orderedPages.map((p) => p.id), [orderedPages]);
  const { revisions } = useLyreflyPageRevisions(pageNodeIds);
  const { script } = useLyreflyScriptDocument(project?.scriptDocumentId ?? null);
  const { assets: visualAssets } = useLyreflyVisualDevAssets(project?.id ?? null);
  const { archive } = useLyreflyArchive(project?.archiveId);

  const [openPopover, setOpenPopover] = useState<StudioPopoverKind>(null);
  const [popoverAnchor, setPopoverAnchor] = useState<HTMLElement | null>(null);
  const [openDrawer, setOpenDrawer] = useState<StudioDrawerKind>(
    initialDrawer === 'script' || initialDrawer === 'reference' ? initialDrawer : null,
  );
  const [bookSheetOpen, setBookSheetOpen] = useState(initialDrawer === 'book');
  const [filmstripOpen, setFilmstripOpen] = useState(false);
  const [bookPreviewOpen, setBookPreviewOpen] = useState(false);

  const ctrl = useDrawingStudioController({
    hostRef, mode, project, activePage, sketchSeedId: sketchSeedId ?? null, sketchTitle: activeSeed?.title, brandKit: activeSeries?.brandKit ?? null,
  });

  useEffect(() => {
    if (mode === 'comic' && project && activePage) {
      saveLastStudioSession({
        kind: 'comic', projectId: project.id, pageNodeId: activePage.id, title: project.title,
        pageLabel: activePage.displayName || 'Page 1', updatedAt: new Date().toISOString(),
      });
    } else if (mode === 'sketch' && sketchSeedId) {
      saveLastStudioSession({
        kind: 'sketch', seedId: sketchSeedId, title: activeSeed?.title || 'Untitled sketch', updatedAt: new Date().toISOString(),
      });
    }
  }, [activePage, activeSeed?.title, mode, project, sketchSeedId]);

  const saveProjectPalette = useCallback(
    (nextPalette: ComicPalette) => {
      if (project) void saveLyreflyProject({ ...project, colorPalette: nextPalette });
    },
    [project],
  );
  const comicPaletteCtrl = useStudioComicPalette(project, saveProjectPalette);

  if (mode === 'comic' && projectHydrated && !project) {
    return (
      <main id="main" className="lyrefly-studio-missing" data-testid="lyrefly-comic-not-found">
        <Typography variant="h6" component="h1">Comic not found</Typography>
        <Typography variant="body2" color="text.secondary">
          This comic may have been deleted or lives on another device before sync.
        </Typography>
        <Button variant="contained" onClick={() => navigateLyreflyHash(lyreflyGalleryHref())}>Back to gallery</Button>
      </main>
    );
  }

  const togglePopover = (kind: StudioPopoverKind, anchor: HTMLElement): void => {
    if (openPopover === kind) { setOpenPopover(null); setPopoverAnchor(null); return; }
    if (kind === 'flat' && !['bucket', 'lasso-fill', 'close-fill', 'scribble-flat', 'unfill-sweep', 'gradient'].includes(ctrl.activeTool)) {
      ctrl.setTool('bucket');
    }
    setOpenPopover(kind); setPopoverAnchor(anchor);
  };
  const closePopover = (): void => { setOpenPopover(null); setPopoverAnchor(null); };

  const panelsLayer = ctrl.doc?.layers.find((l) => l.kind === 'vector-panels' && !l.deletedAt) ?? null;
  const panelCount = panelsLayer?.panels?.length ?? 0;
  const hasPanels = panelCount > 0;
  const lettersLayer = ctrl.doc?.layers.find((l) => l.kind === 'vector-letters' && !l.deletedAt) ?? null;
  const selectedBubble: ComicSpeechBubble | null =
    lettersLayer && ctrl.snapshot.selectedBubbleId
      ? lettersLayer.bubbles?.find((b) => b.id === ctrl.snapshot.selectedBubbleId) ?? null
      : null;

  const {
    effectiveComicPalette,
    saveSwatches: handleSaveComicSwatches,
    addSwatch: handleAddComicSwatch,
    extractSwatches: handleExtractReferencePalette,
  } = comicPaletteCtrl;

  const handleTitleBlur = (nextTitle: string): void => {
    const trimmed = nextTitle.trim();
    if (mode === 'comic' && project && trimmed && trimmed !== project.title) {
      void renameLyreflyProject(project.id, trimmed);
    } else if (mode === 'sketch' && activeSeed && trimmed !== (activeSeed.title ?? '')) {
      void updateSketchbookSeed({ ...activeSeed, title: trimmed });
    }
  };

  const activePageIndex = activePage ? Math.max(0, orderedPages.findIndex((p) => p.id === activePage.id)) : 0;
  const activeStartPage = orderedPages.slice(0, activePageIndex).reduce((n, p) => n + (p.isSpread ? 2 : 1), 1);
  const totalPrintedPages = Math.max(1, orderedPages.reduce((n, p) => n + (p.isSpread ? 2 : 1), 0));
  const isComicHydrating = mode === 'comic' && !projectHydrated;
  const isCanvasLoading = ctrl.isLoadingDocument || isComicHydrating;
  const rawPageName = activePage?.displayName?.trim() || '';
  const isDefaultPageName = !rawPageName || /^Page\s+\d+$/i.test(rawPageName);
  const displayPageName = isDefaultPageName
    ? activePage?.isSpread ? `Pages ${activeStartPage}–${activeStartPage + 1}` : `Page ${activeStartPage}`
    : rawPageName;
  const pageSpan = activePage?.isSpread ? `${activeStartPage}–${activeStartPage + 1}` : String(activeStartPage);
  const pagePillLabel =
    mode === 'comic' ? (activePage ? `${displayPageName} (${pageSpan}/${totalPrintedPages})` : 'Loading…') : 'Loose Sketch';
  const compactPagePillLabel =
    mode === 'comic' ? (activePage ? `${pageSpan}/${totalPrintedPages}` : '…') : 'Sketch';

  const pencilBrush = BUILT_IN_BRUSHES.find((b) => b.id === 'non-photo-pencil') ?? BUILT_IN_BRUSHES[0]!;
  const pentelBrush = BUILT_IN_BRUSHES[0]!;
  const headingText =
    mode === 'comic' ? (project?.title || 'Comic drawing studio') : (activeSeed?.title || 'Quick sketch');

  return (
    <div
      className={`lyrefly-drawing-studio ${ctrl.snapshot.isDrawing ? 'lyrefly-drawing-studio--drawing' : ''} ${isPocket ? 'lyrefly-drawing-studio--pocket' : ''} ${ctrl.cleanCanvas ? 'lyrefly-drawing-studio--clean' : ''}`}
      data-testid="lyrefly-drawing-studio"
    >
      <h1 className="lyrefly-sr-only">{headingText}</h1>
      <StudioTopBar
        mode={mode}
        isPocket={isPocket}
        titleKey={mode === 'comic' ? (project?.id ?? 'comic-loading') : (activeSeed?.id ?? 'sketch')}
        titleDefaultValue={mode === 'comic' ? (isComicHydrating ? '' : (project?.title ?? 'Untitled comic')) : (activeSeed?.title ?? '')}
        pagePillLabel={pagePillLabel}
        compactPagePillLabel={compactPagePillLabel}
        filmstripOpen={filmstripOpen}
        bookSheetOpen={bookSheetOpen}
        saving={ctrl.saving}
        activeTool={ctrl.activeTool}
        activeColor={ctrl.activeColor}
        openPopover={openPopover}
        openDrawer={openDrawer}
        onBack={() => void ctrl.flushSave().finally(() => navigateLyreflyHash(lyreflyGalleryHref()))}
        onTitleBlur={handleTitleBlur}
        onToggleFilmstrip={() => setFilmstripOpen((v) => !v)}
        onOpenPenPopover={(anchor) => {
          if (ctrl.activeTool !== 'pen') {
            ctrl.setTool('pen');
            closePopover();
          } else {
            togglePopover('brush', anchor);
          }
        }}
        onSelectEraser={() => {
          ctrl.setTool('eraser');
          closePopover();
        }}
        onTogglePopover={togglePopover}
        onToggleDrawer={(kind) => setOpenDrawer((d) => (d === kind ? null : kind))}
        onOpenBookSheet={() => setBookSheetOpen(true)}
        onColorDropMove={ctrl.flatting.handleColorDropMove}
        onColorDropCommit={ctrl.flatting.handleColorDropCommit}
        onColorDropCancel={ctrl.flatting.handleColorDropCancel}
      />

      {ctrl.multiTabNotice ? (
        <div className="lyrefly-studio-notice" role="status">
          This page is open in another tab. Changes will save separately on reload.
        </div>
      ) : null}

      <div className="lyrefly-studio-workspace">
        {!isPocket ? (
          <StudioLeftRail
            brushSize={ctrl.activeBrush.params.size}
            brushOpacity={ctrl.activeBrush.params.opacity}
            canUndo={ctrl.snapshot.canUndo}
            canRedo={ctrl.snapshot.canRedo}
            penOnlyMode={ctrl.penOnlyMode}
            onChangeSize={(size) => ctrl.tuneBrushParams({ size })}
            onChangeOpacity={(opacity) => ctrl.tuneBrushParams({ opacity })}
            onUndo={ctrl.undo}
            onRedo={ctrl.redo}
            onTogglePenOnly={ctrl.togglePenOnlyMode}
            onFitToView={ctrl.fitToView}
          />
        ) : null}

        <div className="lyrefly-studio-canvas-stage">
          <FlattingOverlayHud
            activeTool={ctrl.activeTool}
            hasSelectedBubble={Boolean(selectedBubble)}
            hideModeHud={openPopover !== null}
            onBackToPen={() => ctrl.setTool('pen')}
            scribbleCount={ctrl.snapshot.scribbleCount}
            scribbleBgMode={ctrl.flatting.scribbleBgMode}
            onToggleScribbleBgMode={ctrl.flatting.toggleScribbleBgMode}
            onClearScribbles={ctrl.flatting.clearScribbles}
            onSolveScribbles={ctrl.flatting.solveScribbles}
            missedPocketCount={ctrl.snapshot.missedPocketCount}
            onAutoFillMissedPockets={ctrl.flatting.autoFillMissedPockets}
            onDismissMissedPockets={ctrl.flatting.dismissMissedPockets}
            colorDropState={ctrl.flatting.colorDropState}
          />

          <QuickShapeEditBar
            quickShape={ctrl.snapshot.quickShape}
            onEnterEdit={ctrl.quickShape.enterEdit}
            onSelectVariant={ctrl.quickShape.selectVariant}
            onRevertFreehand={ctrl.quickShape.revertFreehand}
            onDone={ctrl.quickShape.done}
          />

          {selectedBubble && lettersLayer ? (
            <BubbleEditBar
              bubble={selectedBubble}
              onUpdate={(patch) => ctrl.upsertBubble(lettersLayer.id, { ...selectedBubble, ...patch })}
              onDelete={() => ctrl.deleteBubble(lettersLayer.id, selectedBubble.id)}
              onDone={() => {
                ctrl.selectBubble(null);
                ctrl.setTool('pen');
              }}
            />
          ) : null}

          {ctrl.engineNotice ? (
            <div className="lyrefly-flatting-hud lyrefly-flatting-hud--notice" role="status" data-testid="lyrefly-engine-notice">
              <span className="lyrefly-flatting-hud__text">{ctrl.engineNotice}</span>
            </div>
          ) : null}
          <StudioViewHud
            transform={ctrl.snapshot.transform}
            fitScale={ctrl.fitScale}
            cleanCanvas={ctrl.cleanCanvas}
            onFitToView={ctrl.fitToView}
            onResetRotation={ctrl.resetRotation}
            onToggleFlipHorizontal={ctrl.toggleFlipHorizontal}
            onExitCleanCanvas={ctrl.exitCleanCanvas}
          />

          {ctrl.loadError ? (
            <div
              className="lyrefly-studio-loading-overlay lyrefly-studio-loading-overlay--error"
              role="alert"
              data-testid="lyrefly-canvas-load-error"
            >
              <span>{ctrl.loadError}</span>
              <button type="button" className="lyrefly-studio-chip" onClick={ctrl.retryLoad}>
                Retry
              </button>
            </div>
          ) : isCanvasLoading ? (
            <div className="lyrefly-studio-loading-overlay" role="status" aria-live="polite" data-testid="lyrefly-canvas-loading">
              <CircularProgress size={20} />
              <span>Loading page…</span>
            </div>
          ) : null}

          <main
            id="main"
            ref={hostRef}
            className={`lyrefly-studio-canvas-host ${isCanvasLoading ? 'lyrefly-studio-canvas-host--loading' : ''}`}
            aria-label="Comic drawing canvas"
            data-testid="lyrefly-studio-canvas-host"
          />
        </div>

        <StudioSideDrawers
          openDrawer={openDrawer}
          onClose={() => setOpenDrawer(null)}
          project={project}
          scriptDoc={script}
          onScriptSaved={() => undefined}
          visualAssets={visualAssets}
          droppedScriptBlockIds={new Set((lettersLayer?.bubbles ?? []).map((b) => b.scriptBlockId).filter((id): id is string => Boolean(id)))}
          onDropScriptBubble={(input) => {
            ctrl.addBubble(input);
            if (isNarrowPhone) setOpenDrawer(null);
          }}
          onSampleReferenceColor={(hex) => ctrl.setColor(hex)}
          onExtractReferencePalette={handleExtractReferencePalette}
        />
      </div>

      {isPocket ? (
        <div
          className="lyrefly-pocket-bar"
          role="toolbar"
          aria-label="Pocket sketchpad tools"
          data-testid="lyrefly-pocket-bar"
        >
          <button
            type="button"
            aria-pressed={ctrl.activeBrush.id === pencilBrush.id}
            className={`lyrefly-pocket-btn ${ctrl.activeBrush.id === pencilBrush.id ? 'lyrefly-pocket-btn--active' : ''}`}
            onClick={() => ctrl.selectBrush(pencilBrush)}
          >
            Pencil
          </button>
          <button
            type="button"
            aria-pressed={ctrl.activeBrush.id === pentelBrush.id}
            className={`lyrefly-pocket-btn ${ctrl.activeBrush.id === pentelBrush.id ? 'lyrefly-pocket-btn--active' : ''}`}
            onClick={() => ctrl.selectBrush(pentelBrush)}
          >
            Pentel Ink
          </button>
          <button
            type="button"
            aria-pressed={ctrl.activeTool === 'eraser'}
            className={`lyrefly-pocket-btn ${ctrl.activeTool === 'eraser' ? 'lyrefly-pocket-btn--active' : ''}`}
            onClick={() => ctrl.setTool('eraser')}
          >
            Eraser
          </button>
          <button
            type="button"
            className="lyrefly-pocket-btn"
            disabled={!ctrl.snapshot.canUndo}
            onClick={ctrl.undo}
          >
            Undo
          </button>
          <button
            type="button"
            aria-pressed={hasPanels}
            className={`lyrefly-pocket-btn ${hasPanels ? 'lyrefly-pocket-btn--active' : ''}`}
            onClick={() => (hasPanels ? ctrl.clearPanels() : ctrl.applyPanelPreset([2, 2]))}
          >
            4-Panel
          </button>
        </div>
      ) : null}

      {mode === 'comic' && project ? (
        <PageFilmstripBar
          open={filmstripOpen}
          onClose={() => setFilmstripOpen(false)}
          pages={orderedPages}
          activePageId={activePage?.id ?? null}
          onSelectPage={(id) =>
            void ctrl.flushSave().then(() => navigateLyreflyHash(lyreflyDrawHref(project.id, id)))
          }
          onAddPage={(isSpread) => {
            void createPageNode(project, undefined, { isSpread }).then((created) => {
              navigateLyreflyHash(lyreflyDrawHref(project.id, created.id));
            });
          }}
          onToggleSpread={(node) => void togglePageSpread(node)}
          onReorder={(ids) => void reorderComicPages(project, ids)}
          onDeletePage={(node) => {
            void deletePageNode(project, node).then((updated) => {
              const nextId = updated.layoutOrder[0];
              if (nextId) navigateLyreflyHash(lyreflyDrawHref(project.id, nextId));
            });
          }}
          onOpenBookPreview={() => void ctrl.flushSave().then(() => setBookPreviewOpen(true))}
        />
      ) : null}

      <BrushFeelPopover
        anchorEl={openPopover === 'brush' ? popoverAnchor : null}
        onClose={closePopover}
        brushes={ctrl.brushes}
        activeBrush={ctrl.activeBrush}
        onSelectBrush={ctrl.selectBrush}
        onTuneParams={ctrl.tuneBrushParams}
        onRetuneLayerInk={() => void ctrl.retuneCurrentLayerInk()}
        canRetuneLayerInk={ctrl.hasLayerStrokeLog}
        onImportBrushFile={ctrl.importBrushFile}
        onDeleteBrush={(id) => void ctrl.deleteCustomBrush(id)}
        brushQa={ctrl.brushQa}
        quickShapeSettings={ctrl.quickShape.settings}
        onChangeQuickShapeSettings={ctrl.quickShape.updateSettings}
      />

      <FlattingPopover
        anchorEl={openPopover === 'flat' ? popoverAnchor : null}
        onClose={closePopover}
        activeTool={ctrl.activeTool}
        onSelectTool={ctrl.setTool}
        flattingOptions={ctrl.flattingOptions}
        onChangeFlattingOptions={ctrl.updateFlattingOptions}
        gradientColorEnd={ctrl.gradientColorEnd}
        onChangeGradientColorEnd={ctrl.setGradientColorEnd}
        onAddLiveGradientLayer={ctrl.addLiveGradientLayer}
        onHuntMissedPockets={ctrl.flatting.huntMissedPockets}
        missedPocketCount={ctrl.snapshot.missedPocketCount}
      />

      <TexturesPopover
        anchorEl={openPopover === 'texture' ? popoverAnchor : null}
        onClose={closePopover}
        config={ctrl.textureConfig}
        onChangeConfig={ctrl.setTextureConfig}
        onApplyClippedTextureLayer={ctrl.applyClippedTextureLayer}
        customTextures={ctrl.customTextures}
        onUploadTextureFile={ctrl.uploadCustomTexture}
        onDeleteTexture={(id) => void ctrl.deleteCustomTexture(id)}
      />

      <ComicLettersPanelsPopover
        anchorEl={openPopover === 'panels' ? popoverAnchor : null}
        onClose={closePopover} activeTool={ctrl.activeTool} onSelectTool={ctrl.setTool}
        hasPanels={hasPanels} panelCount={panelCount} activePresetId={ctrl.activePanelPresetId}
        panelGutterPx={ctrl.panelGutterPx} panelBorderPx={ctrl.panelBorderPx}
        onChangePanelStyle={ctrl.updatePanelStyle}
        clipToPanels={ctrl.clipToPanels} onToggleClipToPanels={ctrl.toggleClipToPanels}
        onApplyPanelPreset={ctrl.applyPanelPreset} onClearPanels={ctrl.clearPanels}
        onAddBubble={(kind) => ctrl.addBubble({ kind })}
      />

      <LayersPopover
        anchorEl={openPopover === 'layers' ? popoverAnchor : null}
        onClose={closePopover}
        layers={ctrl.doc?.layers ?? []}
        activeLayerId={ctrl.snapshot.activeLayerId}
        layerThumbnails={ctrl.layerThumbnails}
        onRefreshThumbnails={ctrl.refreshLayerThumbnails}
        onSelectLayer={ctrl.setActiveLayer}
        onUpdateLayer={ctrl.updateLayer}
        onAddRasterLayer={ctrl.addRasterLayer}
        onAddGroupLayer={ctrl.addGroupLayer}
        onMoveLayer={ctrl.moveLayer}
        onReorderLayer={ctrl.reorderLayer}
        onDuplicateLayer={ctrl.duplicateLayer}
        onMergeLayerDown={ctrl.mergeLayerDown}
        onFlattenVisible={ctrl.flattenVisibleLayers}
        onSoloLayer={ctrl.soloLayer}
        onClearLayer={ctrl.clearLayer}
        onDeleteLayer={ctrl.deleteLayer}
      />

      <ScopedPalettePopover
        anchorEl={openPopover === 'palette' ? popoverAnchor : null}
        onClose={closePopover}
        mode={mode}
        activeColor={ctrl.activeColor}
        previousColor={ctrl.previousColor}
        recentColors={ctrl.recentColors}
        onPickColor={ctrl.setColor}
        onSwapColors={ctrl.swapColors}
        onActivateEyedropper={() => ctrl.setTool('eyedropper')}
        comicPalette={effectiveComicPalette}
        comicTitle={project?.title || activeSeed?.title}
        onAddComicSwatch={handleAddComicSwatch}
        onSaveComicSwatches={handleSaveComicSwatches}
        characterPalettes={project?.characterPalettes ?? []}
        onSaveCharacterPalettes={(next) => {
          if (project) void saveLyreflyProject({ ...project, characterPalettes: next });
        }}
        brandKit={activeSeries?.brandKit}
        brandTitle={activeSeries?.title}
      />

      <BookAndExportSheet
        open={bookSheetOpen}
        onClose={() => setBookSheetOpen(false)}
        mode={mode}
        project={project}
        allProjects={allProjects}
        pageNodes={orderedPages}
        revisions={revisions}
        archive={archive}
        onProjectChange={() => undefined}
        onArchiveChange={() => undefined}
        showBleedGuides={ctrl.showBleedGuides}
        onToggleBleedGuides={ctrl.setShowBleedGuides}
        onOpenBookPreview={() => void ctrl.flushSave().then(() => setBookPreviewOpen(true))}
        onExportPng={ctrl.exportCurrentPagePng}
        onExportPsd={ctrl.exportCurrentPagePsd}
        onImportCanvasFile={ctrl.importCanvasFile}
        isLoadingDocument={isCanvasLoading}
        onSendSketchToComic={mode === 'sketch' && sketchSeedId ? async (targetProject: ComicProject, kind) => {
          await ctrl.flushSave();
          const res = await sendSketchToComic(sketchSeedId, targetProject, kind);
          if (res.pageNode) { setBookSheetOpen(false); navigateLyreflyHash(lyreflyDrawHref(targetProject.id, res.pageNode.id)); }
        } : undefined}
        onDeleteComic={mode === 'comic' && project ? async () => {
          await deleteLyreflyProject(project);
          navigateLyreflyHash(lyreflyGalleryHref());
        } : undefined}
      />

      {mode === 'comic' && project ? (
        <LyreflyComicBookPreviewDialog open={bookPreviewOpen} onClose={() => setBookPreviewOpen(false)} project={project} pageNodes={orderedPages} revisions={revisions} />
      ) : null}
    </div>
  );
}
