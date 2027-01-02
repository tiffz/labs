/**
 * React hook owning the DrawingStudio lifecycle over `CanvasEnginePort`.
 * Exposes action callbacks (never raw refs) so React Compiler rules stay clean.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

import {
  isPersistedSessionStillFresh,
  readPersistedGoogleSession,
} from '../../../shared/google/encoreGoogleTokenStorage';
import { bleedOverlayPercents } from '../../../shared/zine/bleedConfig';
import { hydrateTileFromDriveIfMissing } from '../../drive/lyreflyCanvasDriveSync';
import type { ComicProject, PageNode } from '../../types';
import {
  bleedConfigForPrintSpec,
  resolveLyreflyPrintSpec,
  trimSizeFromPrintSpec,
} from '../../utils/lyreflyPrintSpec';
import { importPhotoshopAbrFile, importProcreateBrushFile } from '../engine/brushImporters';
import type { CanvasEnginePort, CanvasEngineStateSnapshot } from '../engine/canvasEnginePort';
import { createCanvasEngine } from '../engine/createCanvasEngine';
import { BUILT_IN_BRUSHES } from '../engine/pentelBrushPhysics';
import {
  appendCanvasStrokeLog,
  createDexieCanvasTileLoader,
  deleteStudioBrush,
  deleteStudioTexture,
  getOrCreatePageCanvasDoc,
  getOrCreateSketchCanvasDoc,
  listStudioBrushes,
  listStudioTextures,
  loadCanvasStrokeLog,
  saveCustomTextureFile,
  saveImportedBrushes,
  savePageCanvasState,
  saveSketchCanvasState,
  seedIdFromSketchCanvasPageId,
} from '../storage/lyreflyCanvasStorage';
import {
  DEFAULT_BRAND_KIT,
  type BrushPhysicsParams,
  type BrushPreset,
  type ComicBubbleKind,
  type ComicSpeechBubble,
  type FlattingOptions,
  type LiveTextureConfig,
  type LyreflyBrandKit,
  type LyreflyCanvasDoc,
  type StudioTextureAsset,
  type ToolId,
} from '../types';
import {
  dropComicSpeechBubble,
  exportEnginePageToPng,
  exportEnginePageToPsd,
  importFileIntoEngine,
  insertClippedTextureLayer,
  insertLiveGradientLayer,
} from './studioCanvasActions';
import { useBrushQaDebug } from './useBrushQaDebug';
import { useStudioFlatting } from './useStudioFlatting';
import { useStudioLayersAndColors } from './useStudioLayersAndColors';
import { useStudioQuickShape } from './useStudioQuickShape';
import { useStudioShortcuts } from './useStudioShortcuts';
import { useStudioViewAndPanels } from './useStudioViewAndPanels';

const DEFAULT_FLATTING: FlattingOptions = {
  color: '#171717',
  expandPx: 2,
  gapClosePx: 10,
  tolerance: 24,
  useReferenceLayers: true,
  eraseMode: false,
  continuousDragFill: true,
};

const DEFAULT_TEXTURE: LiveTextureConfig = {
  kind: 'halftone-dots',
  scale: 14,
  angle: 45,
  density: 0.42,
  color: '#171717',
};

const DEFAULT_ERASER_BRUSH: BrushPreset =
  BUILT_IN_BRUSHES.find((b) => b.kind === 'eraser') ?? BUILT_IN_BRUSHES[BUILT_IN_BRUSHES.length - 1]!;

const BLEED_GUIDES_STORAGE_KEY = 'lyrefly:showBleedGuides';
function readStoredBleedGuides(): boolean {
  try { return typeof window !== 'undefined' && window.localStorage.getItem(BLEED_GUIDES_STORAGE_KEY) === '1'; }
  catch { return false; }
}

export type UseDrawingStudioOptions = {
  hostRef: RefObject<HTMLDivElement | null>;
  mode: 'comic' | 'sketch';
  project: ComicProject | null;
  activePage: PageNode | null;
  sketchSeedId: string | null;
  sketchTitle?: string;
  brandKit: LyreflyBrandKit | null;
};

export function useDrawingStudioController({
  hostRef,
  mode,
  project,
  activePage,
  sketchSeedId,
  sketchTitle,
  brandKit,
}: UseDrawingStudioOptions) {
  const engineRef = useRef<CanvasEnginePort | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const inFlightSaveRef = useRef<Promise<void> | null>(null);
  const activePageIdRef = useRef<string | null>(null);
  const projectRef = useRef(project);
  const activePageRef = useRef(activePage);
  const loadedTargetKeyRef = useRef<string | null>(null);
  const lastDrawingBrushRef = useRef<BrushPreset>(structuredClone(BUILT_IN_BRUSHES[0]!));
  const lastEraserBrushRef = useRef<BrushPreset>(structuredClone(DEFAULT_ERASER_BRUSH));

  useEffect(() => {
    projectRef.current = project;
    activePageRef.current = activePage;
  }, [activePage, project]);

  const [doc, setDoc] = useState<LyreflyCanvasDoc | null>(null);
  const [snapshot, setSnapshot] = useState<CanvasEngineStateSnapshot>({
    canUndo: false, canRedo: false, dirty: false,
    transform: { x: 0, y: 0, scale: 1, rotation: 0 },
    activeLayerId: 'layer-inks', selectedBubbleId: null, selectedPanelId: null,
    isDrawing: false, lastPointerType: null, scribbleCount: 0, missedPocketCount: 0, quickShape: null,
  });
  const [activeTool, setActiveToolState] = useState<ToolId>('pen');
  const [gradientColorEnd, setGradientColorEnd] = useState('#e40071');
  const [brushes, setBrushes] = useState<BrushPreset[]>(BUILT_IN_BRUSHES);
  const [activeBrush, setActiveBrushState] = useState<BrushPreset>(BUILT_IN_BRUSHES[0]!);
  const [flattingOptions, setFlattingOptionsState] = useState<FlattingOptions>(DEFAULT_FLATTING);
  const [textureConfig, setTextureConfigState] = useState<LiveTextureConfig>(DEFAULT_TEXTURE);
  const [customTextures, setCustomTextures] = useState<StudioTextureAsset[]>([]);
  const [penOnlyMode, setPenOnlyModeState] = useState(false);
  const [showBleedGuides, setShowBleedGuidesState] = useState<boolean>(readStoredBleedGuides);
  const [clipToPanels, setClipToPanelsState] = useState(false);
  const [saving, setSaving] = useState(false);
  const [multiTabNotice, setMultiTabNotice] = useState(false);
  const [hasLayerStrokeLog, setHasLayerStrokeLog] = useState(false);
  const [engineMounted, setEngineMounted] = useState(false);
  const [loadedTargetKey, setLoadedTargetKey] = useState<string | null>(null);
  const [loadErrorState, setLoadErrorState] = useState<{ key: string; message: string } | null>(null);
  const [loadRetryNonce, setLoadRetryNonce] = useState(0);

  const effectiveKit = brandKit ?? DEFAULT_BRAND_KIT;
  const brushQa = useBrushQaDebug(engineRef, engineMounted, activeBrush);
  const layersAndColors = useStudioLayersAndColors({
    engineRef, activeLayerId: snapshot.activeLayerId, activePageIdRef, setHasLayerStrokeLog,
  });
  const recordStrokeRef = useRef(brushQa.recordStrokeIfActive);
  const setColorRef = useRef(layersAndColors.setColor);
  const showNoticeRef = useRef(layersAndColors.showEngineNotice);
  const toggleCleanRef = useRef<() => void>(() => {});
  const syncFitScaleRef = useRef<() => void>(() => {});
  useEffect(() => {
    recordStrokeRef.current = brushQa.recordStrokeIfActive;
    setColorRef.current = layersAndColors.setColor;
    showNoticeRef.current = layersAndColors.showEngineNotice;
  }, [brushQa.recordStrokeIfActive, layersAndColors.setColor, layersAndColors.showEngineNotice]);

  const refreshLibraries = useCallback(async () => {
    const [importedBrushes, textures] = await Promise.all([
      listStudioBrushes(),
      listStudioTextures(),
    ]);
    setBrushes([...BUILT_IN_BRUSHES, ...importedBrushes]);
    setCustomTextures(textures);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([listStudioBrushes(), listStudioTextures()]).then(([importedBrushes, textures]) => {
      if (cancelled) return;
      setBrushes([...BUILT_IN_BRUSHES, ...importedBrushes]);
      setCustomTextures(textures);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const flushSaveForEngine = useCallback(
    async (engine: CanvasEnginePort | null, updateUi: boolean): Promise<void> => {
      if (!engine) return;
      const shouldIndicate = updateUi && engine.getState().dirty;
      if (shouldIndicate) setSaving(true);
      const run = async (): Promise<void> => {
        const currentDoc = engine.getDocument();
        const state = engine.getState();
        // Never persist unedited legacy pages/sketches or the initial 'empty' placeholder doc.
        if (!currentDoc.pageNodeId || currentDoc.pageNodeId === 'empty' || !state.dirty) return;
        if (updateUi) setSaving(true);
        const dirtyTiles = await engine.exportDirtyTiles();
        const composite = await engine.exportCompositePng({
          includeSkipExportLayers: false,
          maxEdge: 1600,
        });
        const updatedDoc = engine.getDocument();
        const sketchSeed = seedIdFromSketchCanvasPageId(updatedDoc.pageNodeId);
        const persisted = sketchSeed
          ? await saveSketchCanvasState(sketchSeed, updatedDoc, dirtyTiles, composite)
          : await savePageCanvasState(updatedDoc, dirtyTiles, composite);
        if (updateUi && activePageIdRef.current === persisted.pageNodeId) {
          setDoc(persisted);
        }
      };
      const prev = inFlightSaveRef.current ?? Promise.resolve();
      const next = prev.catch(() => undefined).then(run);
      inFlightSaveRef.current = next;
      try {
        await next;
      } finally {
        if (inFlightSaveRef.current === next) {
          inFlightSaveRef.current = null;
          setSaving(false);
        }
      }
    },
    [],
  );

  const flushSave = useCallback(async () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    await flushSaveForEngine(engineRef.current, true);
  }, [flushSaveForEngine]);

  const scheduleSave = useCallback(() => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void flushSaveForEngine(engineRef.current, true);
    }, 650);
  }, [flushSaveForEngine]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const engine = createCanvasEngine();
    engineRef.current = engine;
    engine.mount(host, {
      onStateChange: (next) => {
        setSnapshot(next);
        if (next.dirty) scheduleSave();
      },
      onDocChange: (nextDoc) => {
        setDoc(nextDoc);
        setClipToPanelsState(Boolean(nextDoc.clipToPanels));
        scheduleSave();
      },
      onColorPicked: (hex) => {
        setColorRef.current(hex);
        setActiveBrushState((prev) => {
          if (prev.kind !== 'eraser') return prev;
          engine.setBrush(lastDrawingBrushRef.current);
          return lastDrawingBrushRef.current;
        });
        engine.setTool('pen');
        setActiveToolState('pen');
      },
      onNotice: (msg) => showNoticeRef.current(msg),
      onToggleCleanCanvas: () => toggleCleanRef.current(),
      onStrokeComplete: (layerId, stroke) => {
        recordStrokeRef.current(stroke);
        const pageId = activePageIdRef.current;
        if (!pageId) return;
        setHasLayerStrokeLog(true);
        void appendCanvasStrokeLog(pageId, layerId, stroke, projectRef.current?.id);
      },
    });
    engine.setBrush(BUILT_IN_BRUSHES[0]!);
    engine.setColor('#171717');
    engine.setFlattingOptions(DEFAULT_FLATTING);
    setEngineMounted(true);

    const ro = new ResizeObserver(() => engine.resize());
    ro.observe(host);
    const onPageHide = (): void => {
      if (engine.getState().dirty) void flushSaveForEngine(engine, false);
    };
    window.addEventListener('pagehide', onPageHide);

    return () => {
      window.removeEventListener('pagehide', onPageHide);
      ro.disconnect();
      setEngineMounted(false);
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      loadedTargetKeyRef.current = null;
      engineRef.current = null;
      // Flush dirty tiles BEFORE disposing engine canvases so unmount never saves a blank white frame.
      if (engine.getState().dirty) {
        void flushSaveForEngine(engine, false).finally(() => engine.unmount());
      } else {
        engine.unmount();
      }
    };
  }, [flushSaveForEngine, hostRef, scheduleSave]);

  const projectId = project?.id ?? null;
  const activePageId = activePage?.id ?? null;
  const activePageRevisionId = activePage?.activeRevisionId ?? null;
  const activePageIsSpread = Boolean(activePage?.isSpread);

  const expectedTargetKey =
    mode === 'comic'
      ? projectId && activePageId
        ? `comic:${projectId}:${activePageId}:${activePageRevisionId ?? ''}:${activePageIsSpread ? '1' : '0'}`
        : 'comic-pending'
      : sketchSeedId
        ? `sketch:${sketchSeedId}`
        : null;

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return undefined;
    const targetKey = expectedTargetKey && expectedTargetKey !== 'comic-pending' ? expectedTargetKey : null;
    if (!targetKey || loadedTargetKeyRef.current === targetKey) return undefined;

    let cancelled = false;

    const loadTarget = async (): Promise<void> => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      // Wait for any in-flight save AND flush current dirty doc before switching pages.
      if (engine.getState().dirty || inFlightSaveRef.current) {
        await flushSaveForEngine(engine, true);
        if (cancelled) return;
      }

      let targetDoc: LyreflyCanvasDoc | null = null;
      let linkedRevId: string | null = null;
      const currentProject = projectRef.current;
      const currentPage = activePageRef.current;

      if (mode === 'comic' && currentProject && currentPage) {
        targetDoc = await getOrCreatePageCanvasDoc(currentProject, currentPage, brandKit?.defaultPaperColor);
        linkedRevId = currentPage.activeRevisionId;
      } else if (mode === 'sketch' && sketchSeedId) {
        targetDoc = await getOrCreateSketchCanvasDoc(sketchSeedId);
      }

      if (!targetDoc || cancelled) return;
      activePageIdRef.current = targetDoc.pageNodeId;
      setDoc(targetDoc);
      setClipToPanelsState(Boolean(targetDoc.clipToPanels));

      const loader = createDexieCanvasTileLoader({
        onFetchMissingDriveTile: async (_p, _l, _t, driveFileId) => {
          const session = readPersistedGoogleSession();
          if (!session || !isPersistedSessionStillFresh(session)) return null;
          return hydrateTileFromDriveIfMissing(session.accessToken, driveFileId);
        },
      });

      await engine.loadDocument(targetDoc, loader, linkedRevId);
      if (cancelled) return;
      loadedTargetKeyRef.current = targetKey;
      engine.fitToView();
      syncFitScaleRef.current();
      setLoadErrorState(null);
      setLoadedTargetKey(targetKey);
      const inksId =
        targetDoc.layers.find((l) => l.id === 'layer-inks' && !l.deletedAt)?.id ??
        targetDoc.layers.find((l) => l.kind === 'raster' && !l.deletedAt)?.id;
      if (inksId) {
        engine.setActiveLayer(inksId);
        const existingStrokes = await loadCanvasStrokeLog(targetDoc.pageNodeId, inksId);
        if (!cancelled) setHasLayerStrokeLog(existingStrokes.length > 0);
      }
    };

    void loadTarget().catch((err: unknown) => {
      if (cancelled) return;
      setLoadErrorState({
        key: targetKey,
        message: err instanceof Error ? err.message : 'Could not load this page.',
      });
    });
    return () => { cancelled = true; };
  }, [brandKit?.defaultPaperColor, expectedTargetKey, flushSaveForEngine, loadRetryNonce, mode, sketchSeedId]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !project) return;
    const spec = resolveLyreflyPrintSpec(project);
    const percents = bleedOverlayPercents(trimSizeFromPrintSpec(spec), bleedConfigForPrintSpec(spec));
    engine.setBleedGuides({
      show: showBleedGuides,
      bleedX: percents.bleedWidthPercent / 100,
      bleedY: percents.bleedHeightPercent / 100,
      safeX: percents.quietAreaWidthPercent / 100,
      safeY: percents.quietAreaHeightPercent / 100,
      isSpread: Boolean(activePage?.isSpread),
    });
  }, [activePage?.isSpread, project, showBleedGuides]);

  useEffect(() => {
    const pageId = activePage?.id ?? (sketchSeedId ? `sketch:${sketchSeedId}` : null);
    if (!pageId || typeof BroadcastChannel === 'undefined') return undefined;
    const tabId = crypto.randomUUID();
    const channel = new BroadcastChannel(`lyrefly-canvas:${pageId}`);
    channel.postMessage({ type: 'hello', tabId });
    channel.onmessage = (ev) => {
      if (ev.data?.tabId && ev.data.tabId !== tabId) setMultiTabNotice(true);
    };
    return () => { channel.close(); setMultiTabNotice(false); };
  }, [activePage?.id, sketchSeedId]);

  const setTool = useCallback((tool: ToolId) => {
    if (tool === 'pen') {
      setActiveBrushState((prev) => {
        if (prev.kind !== 'eraser') return prev;
        engineRef.current?.setBrush(lastDrawingBrushRef.current);
        return lastDrawingBrushRef.current;
      });
    } else if (tool === 'eraser') {
      setActiveBrushState((prev) => {
        if (prev.kind === 'eraser') return prev;
        engineRef.current?.setBrush(lastEraserBrushRef.current);
        return lastEraserBrushRef.current;
      });
    }
    setActiveToolState(tool);
    engineRef.current?.setTool(tool);
  }, []);

  const setColor = useCallback((hex: string) => {
    layersAndColors.setColor(hex);
    setFlattingOptionsState((prev) => {
      const next = { ...prev, color: hex };
      engineRef.current?.setFlattingOptions(next);
      return next;
    });
  }, [layersAndColors]);

  const selectBrush = useCallback((brush: BrushPreset) => {
    const cloned = structuredClone(brush);
    if (cloned.kind === 'eraser') lastEraserBrushRef.current = cloned;
    else lastDrawingBrushRef.current = cloned;
    setActiveBrushState(cloned);
    engineRef.current?.setBrush(cloned);
    const tool: ToolId = cloned.kind === 'eraser' ? 'eraser' : 'pen';
    setActiveToolState(tool);
    engineRef.current?.setTool(tool);
  }, []);

  const tuneBrushParams = useCallback((patch: Partial<BrushPhysicsParams>) => {
    setActiveBrushState((prev) => {
      const next: BrushPreset = { ...prev, params: { ...prev.params, ...patch } };
      if (next.kind === 'eraser') lastEraserBrushRef.current = next;
      else lastDrawingBrushRef.current = next;
      engineRef.current?.setBrush(next);
      return next;
    });
  }, []);

  const updateFlattingOptions = useCallback((patch: Partial<FlattingOptions>) => {
    setFlattingOptionsState((prev) => {
      const next = { ...prev, ...patch };
      engineRef.current?.setFlattingOptions(next);
      return next;
    });
  }, []);

  const flatting = useStudioFlatting(engineRef, layersAndColors.activeColor, flattingOptions, layersAndColors.showEngineNotice);
  const quickShape = useStudioQuickShape(engineRef);
  const viewPanels = useStudioViewAndPanels({ engineRef, effectiveKit, showNotice: layersAndColors.showEngineNotice, scheduleSave });
  useEffect(() => {
    toggleCleanRef.current = viewPanels.toggleCleanCanvas;
    syncFitScaleRef.current = viewPanels.syncFitScale;
  }, [viewPanels.syncFitScale, viewPanels.toggleCleanCanvas]);

  useStudioShortcuts({
    engineRef, activeTool, brushSize: activeBrush.params.size, setTool, tuneBrushParams,
    onSwapColors: layersAndColors.swapColors, onToggleFlipHorizontal: viewPanels.toggleFlipHorizontal, onToggleCleanCanvas: viewPanels.toggleCleanCanvas,
  });

  return {
    doc, snapshot, activeTool, setTool,
    activeColor: layersAndColors.activeColor, previousColor: layersAndColors.previousColor, recentColors: layersAndColors.recentColors,
    setColor, swapColors: layersAndColors.swapColors, setPaperColor: layersAndColors.setPaperColor,
    gradientColorEnd, setGradientColorEnd, brushes, activeBrush, selectBrush, tuneBrushParams,
    flattingOptions, updateFlattingOptions, flatting, quickShape, textureConfig,
    setTextureConfig: (patch: Partial<LiveTextureConfig>) => setTextureConfigState((prev) => ({ ...prev, ...patch })),
    customTextures,
    uploadCustomTexture: async (file: File) => {
      const saved = await saveCustomTextureFile(file); await refreshLibraries();
      setTextureConfigState((prev) => ({ ...prev, kind: 'image', textureAssetId: saved.id }));
    },
    deleteCustomTexture: async (id: string) => { await deleteStudioTexture(id); await refreshLibraries(); },
    importBrushFile: async (file: File) => {
      const imported = file.name.toLowerCase().endsWith('.abr') ? await importPhotoshopAbrFile(file) : await importProcreateBrushFile(file);
      if (imported.length === 0) throw new Error('No brushes found inside that file.');
      const saved = await saveImportedBrushes(imported); await refreshLibraries();
      if (saved[0]) selectBrush(saved[0]);
    },
    deleteCustomBrush: async (id: string) => {
      await deleteStudioBrush(id); await refreshLibraries();
      if (activeBrush.id === id) selectBrush(BUILT_IN_BRUSHES[0]!);
    },
    penOnlyMode,
    togglePenOnlyMode: () => {
      setPenOnlyModeState((prev) => {
        const next = !prev; engineRef.current?.setPenOnlyMode(next);
        layersAndColors.showEngineNotice(next ? 'Stylus-only lock on (finger touch ignored)' : 'Stylus-only lock off');
        return next;
      });
    },
    showBleedGuides,
    setShowBleedGuides: (next: boolean) => {
      setShowBleedGuidesState(next);
      try { window.localStorage.setItem(BLEED_GUIDES_STORAGE_KEY, next ? '1' : '0'); } catch { /* ignore */ }
    },
    clipToPanels,
    toggleClipToPanels: (enabled: boolean) => { setClipToPanelsState(enabled); engineRef.current?.setClipToPanels(enabled); void flushSave(); },
    saving, multiTabNotice, engineNotice: layersAndColors.engineNotice, hasLayerStrokeLog,
    undo: () => { engineRef.current?.undo(); void flushSave(); },
    redo: () => { engineRef.current?.redo(); void flushSave(); },
    fitToView: viewPanels.fitToView, fitScale: viewPanels.fitScale,
    cleanCanvas: viewPanels.cleanCanvas, exitCleanCanvas: viewPanels.exitCleanCanvas,
    toggleFlipHorizontal: viewPanels.toggleFlipHorizontal, resetRotation: viewPanels.resetRotation,
    activePanelPresetId: viewPanels.activePanelPresetId, panelGutterPx: viewPanels.panelGutterPx,
    panelBorderPx: viewPanels.panelBorderPx, panelBorderColor: viewPanels.panelBorderColor,
    panelOrganic: viewPanels.panelOrganic, updatePanelStyle: viewPanels.updatePanelStyle,
    applyPanelPreset: viewPanels.applyPanelPreset, clearPanels: viewPanels.clearPanels,
    syncPrintSpecDimensions: (updatedProject: ComicProject) => viewPanels.syncPrintSpecDimensions(updatedProject, activePageRef.current),
    setActiveLayer: (id: string) => {
      engineRef.current?.setActiveLayer(id);
      const pageId = activePageIdRef.current;
      if (pageId) {
        void loadCanvasStrokeLog(pageId, id).then((rows) => { if (activePageIdRef.current === pageId) setHasLayerStrokeLog(rows.length > 0); });
      }
    },
    layerThumbnails: layersAndColors.layerThumbnails, refreshLayerThumbnails: layersAndColors.refreshLayerThumbnails,
    updateLayer: layersAndColors.updateLayer, addRasterLayer: layersAndColors.addRasterLayer,
    addGroupLayer: layersAndColors.addGroupLayer, moveLayer: layersAndColors.moveLayer,
    reorderLayer: layersAndColors.reorderLayer, duplicateLayer: layersAndColors.duplicateLayer,
    mergeLayerDown: layersAndColors.mergeLayerDown, flattenVisibleLayers: layersAndColors.flattenVisibleLayers,
    soloLayer: layersAndColors.soloLayer, clearLayer: layersAndColors.clearLayer, deleteLayer: layersAndColors.deleteLayer,
    upsertBubble: (layerId: string, bubble: ComicSpeechBubble) => engineRef.current?.upsertBubble(layerId, bubble),
    deleteBubble: (layerId: string, bubbleId: string) => engineRef.current?.deleteBubble(layerId, bubbleId),
    selectBubble: (bubbleId: string | null) => engineRef.current?.selectBubble(bubbleId),
    retuneCurrentLayerInk: async () => {
      const engine = engineRef.current; const pageId = activePageIdRef.current;
      if (!engine || !pageId) return;
      const strokes = await loadCanvasStrokeLog(pageId, snapshot.activeLayerId);
      if (strokes.length === 0) return;
      engine.rerenderStrokeLog(snapshot.activeLayerId, strokes, activeBrush.params);
      layersAndColors.showEngineNotice('Retuned layer ink'); scheduleSave();
    },
    applyClippedTextureLayer: (config: LiveTextureConfig, mode: 'clipped' | 'page' = 'clipped') => {
      if (!engineRef.current) return;
      const { targetLayerName } = insertClippedTextureLayer(engineRef.current, snapshot.activeLayerId, config, mode);
      layersAndColors.showEngineNotice(mode === 'page' ? 'Added page texture' : targetLayerName ? `Clipped texture on ${targetLayerName}` : 'Added clipped texture'); scheduleSave();
    },
    addLiveGradientLayer: () => {
      if (!engineRef.current) return;
      insertLiveGradientLayer(engineRef.current, snapshot.activeLayerId, layersAndColors.activeColor, gradientColorEnd, {
        kind: flattingOptions.gradientKind ?? 'linear', clipped: Boolean(flattingOptions.gradientClipped),
      });
      setTool('gradient'); scheduleSave();
    },
    addBubble: (input: { kind: ComicBubbleKind; text?: string; speaker?: string; scriptBlockId?: string }) => {
      if (engineRef.current) { dropComicSpeechBubble(engineRef.current, input, effectiveKit, layersAndColors.activeColor); setTool('letter'); scheduleSave(); }
    },
    exportCurrentPagePng: async () => { if (engineRef.current) await exportEnginePageToPng(engineRef.current, project, activePage, sketchTitle); },
    exportCurrentPagePsd: async () => { if (engineRef.current) await exportEnginePageToPsd(engineRef.current, project, activePage, sketchTitle); },
    importCanvasFile: async (file: File) => { if (engineRef.current) { await importFileIntoEngine(engineRef.current, file); await flushSave(); } },
    loadError: loadErrorState?.key === expectedTargetKey ? loadErrorState.message : null,
    retryLoad: () => { loadedTargetKeyRef.current = null; setLoadErrorState(null); setLoadRetryNonce((n) => n + 1); },
    isLoadingDocument: Boolean(expectedTargetKey && loadedTargetKey !== expectedTargetKey && loadErrorState?.key !== expectedTargetKey),
    brushQa, flushSave,
  };
}
