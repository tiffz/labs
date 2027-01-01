import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';

import { createPaletteFromHexes } from '../../../shared/palette';
import { LyreflyComicBookPreviewDialog } from '../../components/LyreflyComicBookPreviewDialog';
import {
  createPageNode,
  deleteLyreflyProject,
  deletePageNode,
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
import { TexturesPopover } from './TexturesPopover';
import { useDrawingStudioController } from './useDrawingStudioController';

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
  const isPocket = pocketMode || (mode === 'sketch' && isNarrowPhone);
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
    hostRef,
    mode,
    project,
    activePage,
    sketchSeedId: sketchSeedId ?? null,
    brandKit: activeSeries?.brandKit ?? null,
  });

  useEffect(() => {
    if (mode === 'comic' && project && activePage) {
      saveLastStudioSession({
        kind: 'comic',
        projectId: project.id,
        pageNodeId: activePage.id,
        title: project.title,
        pageLabel: activePage.displayName || 'Page 1',
        updatedAt: new Date().toISOString(),
      });
    } else if (mode === 'sketch' && sketchSeedId) {
      saveLastStudioSession({
        kind: 'sketch',
        seedId: sketchSeedId,
        title: activeSeed?.title || 'Quick sketch',
        updatedAt: new Date().toISOString(),
      });
    }
  }, [activePage, activeSeed?.title, mode, project, sketchSeedId]);

  if (mode === 'comic' && projectHydrated && !project) {
    return (
      <main id="main" className="lyrefly-studio-missing" data-testid="lyrefly-comic-not-found">
        <Typography variant="h6" component="h1">
          Comic not found
        </Typography>
        <Typography variant="body2" color="text.secondary">
          This comic may have been deleted or lives on another device before sync.
        </Typography>
        <Button variant="contained" onClick={() => navigateLyreflyHash(lyreflyGalleryHref())}>
          Back to Shelf
        </Button>
      </main>
    );
  }

  const togglePopover = (kind: StudioPopoverKind, anchor: HTMLElement): void => {
    if (openPopover === kind) {
      setOpenPopover(null);
      setPopoverAnchor(null);
    } else {
      setOpenPopover(kind);
      setPopoverAnchor(anchor);
    }
  };
  const closePopover = (): void => {
    setOpenPopover(null);
    setPopoverAnchor(null);
  };

  const lettersLayer = ctrl.doc?.layers.find((l) => l.kind === 'vector-letters' && !l.deletedAt) ?? null;
  const selectedBubble: ComicSpeechBubble | null =
    lettersLayer && ctrl.snapshot.selectedBubbleId
      ? lettersLayer.bubbles?.find((b) => b.id === ctrl.snapshot.selectedBubbleId) ?? null
      : null;

  const handleAddComicSwatch = (hex: string): void => {
    if (!project) return;
    const existingHexes = (project.colorPalette?.swatches ?? []).map((s) => s.hex);
    if (existingHexes.some((h) => h.toLowerCase() === hex.toLowerCase())) return;
    const nextPalette = createPaletteFromHexes(
      [...existingHexes, hex],
      project.colorPalette?.name || `${project.title} palette`,
    );
    void saveLyreflyProject({ ...project, colorPalette: nextPalette });
  };

  const handleTitleBlur = (nextTitle: string): void => {
    const trimmed = nextTitle.trim();
    if (mode === 'comic' && project && trimmed && trimmed !== project.title) {
      void saveLyreflyProject({ ...project, title: trimmed });
    } else if (mode === 'sketch' && activeSeed && trimmed !== (activeSeed.title ?? '')) {
      void updateSketchbookSeed({ ...activeSeed, title: trimmed });
    }
  };

  const activePageIndex = activePage
    ? Math.max(0, orderedPages.findIndex((p) => p.id === activePage.id))
    : 0;
  const pagePillLabel =
    mode === 'comic' && activePage
      ? `${activePage.displayName || `Page ${activePageIndex + 1}`} (${activePageIndex + 1}/${Math.max(1, orderedPages.length)})`
      : 'Loose Sketch';

  const pencilBrush = BUILT_IN_BRUSHES.find((b) => b.id === 'non-photo-pencil') ?? BUILT_IN_BRUSHES[0]!;
  const pentelBrush = BUILT_IN_BRUSHES[0]!;
  const eraserBrush = BUILT_IN_BRUSHES.find((b) => b.kind === 'eraser') ?? BUILT_IN_BRUSHES[BUILT_IN_BRUSHES.length - 1]!;
  const headingText =
    mode === 'comic' ? (project?.title || 'Comic drawing studio') : (activeSeed?.title || 'Quick sketch');

  return (
    <div
      className={`lyrefly-drawing-studio ${ctrl.snapshot.isDrawing ? 'lyrefly-drawing-studio--drawing' : ''} ${isPocket ? 'lyrefly-drawing-studio--pocket' : ''}`}
      data-testid="lyrefly-drawing-studio"
    >
      <h1 className="lyrefly-sr-only">{headingText}</h1>
      <StudioTopBar
        mode={mode}
        isPocket={isPocket}
        titleKey={mode === 'comic' ? (project?.id ?? 'comic') : (activeSeed?.id ?? 'sketch')}
        titleDefaultValue={mode === 'comic' ? (project?.title ?? 'Untitled comic') : (activeSeed?.title ?? '')}
        pagePillLabel={pagePillLabel}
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
          ctrl.setTool('pen');
          togglePopover('brush', anchor);
        }}
        onSelectEraser={() => {
          ctrl.selectBrush(eraserBrush);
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

        <FlattingOverlayHud
          activeTool={ctrl.activeTool}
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

        <main
          id="main"
          ref={hostRef}
          className="lyrefly-studio-canvas-host"
          aria-label="Comic drawing canvas"
          data-testid="lyrefly-studio-canvas-host"
        />

        <StudioSideDrawers
          openDrawer={openDrawer}
          onClose={() => setOpenDrawer(null)}
          project={project}
          scriptDoc={script}
          onScriptSaved={() => undefined}
          visualAssets={visualAssets}
          onDropScriptBubble={(input) => ctrl.addBubble(input)}
          onSampleReferenceColor={(hex) => ctrl.setColor(hex)}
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
            onClick={() => ctrl.selectBrush(eraserBrush)}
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
            className="lyrefly-pocket-btn"
            onClick={() => ctrl.applyPanelPreset([2, 2])}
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
        onClose={closePopover}
        activeTool={ctrl.activeTool}
        onSelectTool={ctrl.setTool}
        clipToPanels={ctrl.clipToPanels}
        onToggleClipToPanels={ctrl.toggleClipToPanels}
        onApplyPanelPreset={ctrl.applyPanelPreset}
        onClearPanels={ctrl.clearPanels}
        onAddBubble={(kind) => ctrl.addBubble({ kind })}
        selectedBubble={selectedBubble}
        onUpdateSelectedBubble={(patch) => {
          if (lettersLayer && selectedBubble) {
            ctrl.upsertBubble(lettersLayer.id, { ...selectedBubble, ...patch });
          }
        }}
        onDeleteSelectedBubble={() => {
          if (lettersLayer && selectedBubble) {
            ctrl.deleteBubble(lettersLayer.id, selectedBubble.id);
          }
        }}
      />

      <LayersPopover
        anchorEl={openPopover === 'layers' ? popoverAnchor : null}
        onClose={closePopover}
        layers={ctrl.doc?.layers ?? []}
        activeLayerId={ctrl.snapshot.activeLayerId}
        onSelectLayer={ctrl.setActiveLayer}
        onUpdateLayer={ctrl.updateLayer}
        onAddRasterLayer={ctrl.addRasterLayer}
        onMoveLayer={ctrl.moveLayer}
        onClearLayer={ctrl.clearLayer}
        onDeleteLayer={ctrl.deleteLayer}
      />

      <ScopedPalettePopover
        anchorEl={openPopover === 'palette' ? popoverAnchor : null}
        onClose={closePopover}
        activeColor={ctrl.activeColor}
        onPickColor={ctrl.setColor}
        onActivateEyedropper={() => ctrl.setTool('eyedropper')}
        comicPalette={project?.colorPalette}
        onAddComicSwatch={handleAddComicSwatch}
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
        onExportPsd={ctrl.exportCurrentPagePsd}
        onImportCanvasFile={ctrl.importCanvasFile}
        onSendSketchToComic={
          mode === 'sketch' && sketchSeedId
            ? async (targetProject: ComicProject, kind) => {
                await ctrl.flushSave();
                const res = await sendSketchToComic(sketchSeedId, targetProject, kind);
                if (res.pageNode) {
                  setBookSheetOpen(false);
                  navigateLyreflyHash(lyreflyDrawHref(targetProject.id, res.pageNode.id));
                }
              }
            : undefined
        }
        onDeleteComic={
          mode === 'comic' && project
            ? async () => {
                await deleteLyreflyProject(project);
                navigateLyreflyHash(lyreflyGalleryHref());
              }
            : undefined
        }
      />

      {mode === 'comic' && project ? (
        <LyreflyComicBookPreviewDialog
          open={bookPreviewOpen}
          onClose={() => setBookPreviewOpen(false)}
          project={project}
          pageNodes={orderedPages}
          revisions={revisions}
        />
      ) : null}
    </div>
  );
}
