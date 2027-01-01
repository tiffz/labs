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
  clearCanvasStrokeLog,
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
  type CanvasLayerSpec,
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
  addRasterLayerInEngine,
  applyComicPanelGrid,
  deleteLayerInEngine,
  dropComicSpeechBubble,
  exportEnginePageToPsd,
  importFileIntoEngine,
  insertClippedTextureLayer,
  insertLiveGradientLayer,
  moveLayerInEngine,
  updateLayerInEngine,
} from './studioCanvasActions';
import { useBrushQaDebug } from './useBrushQaDebug';

const DEFAULT_FLATTING: FlattingOptions = {
  color: '#3b82f6',
  expandPx: 2,
  gapClosePx: 2,
  tolerance: 24,
  useReferenceLayers: true,
  eraseMode: false,
};

const DEFAULT_TEXTURE: LiveTextureConfig = {
  kind: 'halftone-dots',
  scale: 14,
  angle: 45,
  density: 0.42,
  color: '#171717',
};

export type UseDrawingStudioOptions = {
  hostRef: RefObject<HTMLDivElement | null>;
  mode: 'comic' | 'sketch';
  project: ComicProject | null;
  activePage: PageNode | null;
  sketchSeedId: string | null;
  brandKit: LyreflyBrandKit | null;
};

export function useDrawingStudioController({
  hostRef,
  mode,
  project,
  activePage,
  sketchSeedId,
  brandKit,
}: UseDrawingStudioOptions) {
  const engineRef = useRef<CanvasEnginePort | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const inFlightSaveRef = useRef<Promise<void> | null>(null);
  const activePageIdRef = useRef<string | null>(null);
  const projectRef = useRef(project);
  const activePageRef = useRef(activePage);
  const loadedTargetKeyRef = useRef<string | null>(null);

  useEffect(() => {
    projectRef.current = project;
    activePageRef.current = activePage;
  }, [activePage, project]);

  const [doc, setDoc] = useState<LyreflyCanvasDoc | null>(null);
  const [snapshot, setSnapshot] = useState<CanvasEngineStateSnapshot>({
    canUndo: false,
    canRedo: false,
    dirty: false,
    transform: { x: 0, y: 0, scale: 1, rotation: 0 },
    activeLayerId: 'layer-inks',
    selectedBubbleId: null,
    selectedPanelId: null,
    isDrawing: false,
    lastPointerType: null,
  });
  const [activeTool, setActiveToolState] = useState<ToolId>('pen');
  const [activeColor, setActiveColorState] = useState('#171717');
  const [gradientColorEnd, setGradientColorEnd] = useState('#e40071');
  const [brushes, setBrushes] = useState<BrushPreset[]>(BUILT_IN_BRUSHES);
  const [activeBrush, setActiveBrushState] = useState<BrushPreset>(BUILT_IN_BRUSHES[0]!);
  const [flattingOptions, setFlattingOptionsState] = useState<FlattingOptions>(DEFAULT_FLATTING);
  const [textureConfig, setTextureConfigState] = useState<LiveTextureConfig>(DEFAULT_TEXTURE);
  const [customTextures, setCustomTextures] = useState<StudioTextureAsset[]>([]);
  const [penOnlyMode, setPenOnlyModeState] = useState(false);
  const [showBleedGuides, setShowBleedGuidesState] = useState(false);
  const [clipToPanels, setClipToPanelsState] = useState(false);
  const [saving, setSaving] = useState(false);
  const [multiTabNotice, setMultiTabNotice] = useState(false);
  const [hasLayerStrokeLog, setHasLayerStrokeLog] = useState(false);
  const [engineMounted, setEngineMounted] = useState(false);

  const effectiveKit = brandKit ?? DEFAULT_BRAND_KIT;
  const brushQa = useBrushQaDebug(engineRef, engineMounted, activeBrush);
  const recordStrokeRef = useRef(brushQa.recordStrokeIfActive);
  useEffect(() => {
    recordStrokeRef.current = brushQa.recordStrokeIfActive;
  }, [brushQa.recordStrokeIfActive]);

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
      const run = async (): Promise<void> => {
        const currentDoc = engine.getDocument();
        const state = engine.getState();
        // Never persist unedited legacy pages/sketches or the initial 'empty' placeholder doc.
        if (!currentDoc.pageNodeId || currentDoc.pageNodeId === 'empty' || !state.dirty) return;
        if (updateUi) setSaving(true);
        try {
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
        } finally {
          if (updateUi) setSaving(false);
        }
      };
      const prev = inFlightSaveRef.current ?? Promise.resolve();
      const next = prev.catch(() => undefined).then(run);
      inFlightSaveRef.current = next;
      try {
        await next;
      } finally {
        if (inFlightSaveRef.current === next) inFlightSaveRef.current = null;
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
        scheduleSave();
      },
      onColorPicked: (hex) => {
        setActiveColorState(hex);
        engine.setColor(hex);
        engine.setTool('pen');
        setActiveToolState('pen');
      },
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

    return () => {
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

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return undefined;
    const targetKey =
      mode === 'comic'
        ? projectId && activePageId
          ? `comic:${projectId}:${activePageId}:${activePageRevisionId ?? ''}:${activePageIsSpread ? '1' : '0'}`
          : null
        : sketchSeedId
          ? `sketch:${sketchSeedId}`
          : null;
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
        targetDoc = await getOrCreatePageCanvasDoc(currentProject, currentPage);
        linkedRevId = currentPage.activeRevisionId;
      } else if (mode === 'sketch' && sketchSeedId) {
        targetDoc = await getOrCreateSketchCanvasDoc(sketchSeedId);
      }

      if (!targetDoc || cancelled) return;
      activePageIdRef.current = targetDoc.pageNodeId;
      setDoc(targetDoc);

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
      const inksId =
        targetDoc.layers.find((l) => l.id === 'layer-inks' && !l.deletedAt)?.id ??
        targetDoc.layers.find((l) => l.kind === 'raster' && !l.deletedAt)?.id;
      if (inksId) {
        engine.setActiveLayer(inksId);
        const existingStrokes = await loadCanvasStrokeLog(targetDoc.pageNodeId, inksId);
        if (!cancelled) setHasLayerStrokeLog(existingStrokes.length > 0);
      }
    };

    void loadTarget();
    return () => {
      cancelled = true;
    };
  }, [activePageId, activePageIsSpread, activePageRevisionId, flushSaveForEngine, mode, projectId, sketchSeedId]);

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
    return () => {
      channel.close();
      setMultiTabNotice(false);
    };
  }, [activePage?.id, sketchSeedId]);

  const setTool = useCallback((tool: ToolId) => {
    setActiveToolState(tool);
    engineRef.current?.setTool(tool);
  }, []);

  const setColor = useCallback((hex: string) => {
    setActiveColorState(hex);
    engineRef.current?.setColor(hex);
    setFlattingOptionsState((prev) => {
      const next = { ...prev, color: hex };
      engineRef.current?.setFlattingOptions(next);
      return next;
    });
  }, []);

  const selectBrush = useCallback((brush: BrushPreset) => {
    setActiveBrushState(brush);
    engineRef.current?.setBrush(brush);
    const tool: ToolId = brush.kind === 'eraser' ? 'eraser' : 'pen';
    setActiveToolState(tool);
    engineRef.current?.setTool(tool);
  }, []);

  const tuneBrushParams = useCallback((patch: Partial<BrushPhysicsParams>) => {
    setActiveBrushState((prev) => {
      const next: BrushPreset = { ...prev, params: { ...prev.params, ...patch } };
      engineRef.current?.setBrush(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || target.closest('input, textarea, select'))) return;
      const meta = event.metaKey || event.ctrlKey;
      if (meta && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) engineRef.current?.redo();
        else engineRef.current?.undo();
        return;
      }
      if (meta) return;
      const k = event.key.toLowerCase();
      if (k === 'b') setTool('pen');
      else if (k === 'e') setTool('eraser');
      else if (k === 'l') setTool('lasso-fill');
      else if (k === 'g') setTool('bucket');
      else if (k === 'i') setTool('eyedropper');
      else if (k === '0') engineRef.current?.fitToView();
      else if (k === '[') tuneBrushParams({ size: Math.max(2, activeBrush.params.size - 3) });
      else if (k === ']') tuneBrushParams({ size: Math.min(80, activeBrush.params.size + 3) });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeBrush.params.size, setTool, tuneBrushParams]);

  return {
    doc,
    snapshot,
    activeTool,
    setTool,
    activeColor,
    setColor,
    gradientColorEnd,
    setGradientColorEnd,
    brushes,
    activeBrush,
    selectBrush,
    tuneBrushParams,
    flattingOptions,
    updateFlattingOptions: (patch: Partial<FlattingOptions>) => {
      setFlattingOptionsState((prev) => {
        const next = { ...prev, ...patch };
        engineRef.current?.setFlattingOptions(next);
        return next;
      });
    },
    textureConfig,
    setTextureConfig: (patch: Partial<LiveTextureConfig>) =>
      setTextureConfigState((prev) => ({ ...prev, ...patch })),
    customTextures,
    uploadCustomTexture: async (file: File) => {
      const saved = await saveCustomTextureFile(file);
      await refreshLibraries();
      setTextureConfigState((prev) => ({ ...prev, kind: 'image', textureAssetId: saved.id }));
    },
    deleteCustomTexture: async (id: string) => {
      await deleteStudioTexture(id);
      await refreshLibraries();
    },
    importBrushFile: async (file: File) => {
      const imported = file.name.toLowerCase().endsWith('.abr')
        ? await importPhotoshopAbrFile(file)
        : await importProcreateBrushFile(file);
      if (imported.length === 0) throw new Error('No brushes found inside that file.');
      const saved = await saveImportedBrushes(imported);
      await refreshLibraries();
      if (saved[0]) selectBrush(saved[0]);
    },
    deleteCustomBrush: async (id: string) => {
      await deleteStudioBrush(id);
      await refreshLibraries();
      if (activeBrush.id === id) selectBrush(BUILT_IN_BRUSHES[0]!);
    },
    penOnlyMode,
    togglePenOnlyMode: () => {
      setPenOnlyModeState((prev) => {
        const next = !prev;
        engineRef.current?.setPenOnlyMode(next);
        return next;
      });
    },
    showBleedGuides,
    setShowBleedGuides: setShowBleedGuidesState,
    clipToPanels,
    toggleClipToPanels: (enabled: boolean) => {
      setClipToPanelsState(enabled);
      engineRef.current?.setClipToPanels(enabled);
    },
    saving,
    multiTabNotice,
    hasLayerStrokeLog,
    undo: () => engineRef.current?.undo(),
    redo: () => engineRef.current?.redo(),
    fitToView: () => engineRef.current?.fitToView(),
    setActiveLayer: (id: string) => {
      engineRef.current?.setActiveLayer(id);
      const pageId = activePageIdRef.current;
      if (pageId) {
        void loadCanvasStrokeLog(pageId, id).then((rows) => {
          if (activePageIdRef.current === pageId) setHasLayerStrokeLog(rows.length > 0);
        });
      }
    },
    updateLayer: (layerId: string, patch: Partial<CanvasLayerSpec>) => {
      if (engineRef.current) updateLayerInEngine(engineRef.current, layerId, patch);
    },
    addRasterLayer: () => {
      if (!engineRef.current) return;
      addRasterLayerInEngine(engineRef.current, snapshot.activeLayerId);
      setHasLayerStrokeLog(false);
    },
    moveLayer: (layerId: string, direction: 'up' | 'down') => {
      if (engineRef.current) moveLayerInEngine(engineRef.current, layerId, direction);
    },
    clearLayer: (layerId: string) => {
      engineRef.current?.clearLayer(layerId);
      if (activePageIdRef.current) {
        void clearCanvasStrokeLog(activePageIdRef.current, layerId);
        setHasLayerStrokeLog(false);
      }
    },
    deleteLayer: (layerId: string) => {
      if (engineRef.current) deleteLayerInEngine(engineRef.current, layerId);
    },
    clearPanels: () => {
      const engine = engineRef.current;
      if (!engine) return;
      const panelsLayer = engine.getDocument().layers.find((l) => l.kind === 'vector-panels' && !l.deletedAt);
      if (panelsLayer) engine.setPanels(panelsLayer.id, []);
    },
    upsertBubble: (layerId: string, bubble: ComicSpeechBubble) => {
      engineRef.current?.upsertBubble(layerId, bubble);
    },
    deleteBubble: (layerId: string, bubbleId: string) => {
      engineRef.current?.deleteBubble(layerId, bubbleId);
    },
    retuneCurrentLayerInk: async () => {
      const engine = engineRef.current;
      const pageId = activePageIdRef.current;
      if (!engine || !pageId) return;
      const strokes = await loadCanvasStrokeLog(pageId, snapshot.activeLayerId);
      if (strokes.length === 0) return;
      engine.rerenderStrokeLog(snapshot.activeLayerId, strokes, activeBrush.params);
      scheduleSave();
    },
    applyClippedTextureLayer: (config: LiveTextureConfig) => {
      if (!engineRef.current) return;
      insertClippedTextureLayer(engineRef.current, snapshot.activeLayerId, config);
      scheduleSave();
    },
    addLiveGradientLayer: () => {
      if (!engineRef.current) return;
      insertLiveGradientLayer(engineRef.current, snapshot.activeLayerId, activeColor, gradientColorEnd);
      setTool('gradient');
      scheduleSave();
    },
    applyPanelPreset: (rows: readonly number[]) => {
      if (!engineRef.current) return;
      applyComicPanelGrid(engineRef.current, rows, effectiveKit);
      scheduleSave();
    },
    addBubble: (input: { kind: ComicBubbleKind; text?: string; speaker?: string; scriptBlockId?: string }) => {
      if (!engineRef.current) return;
      dropComicSpeechBubble(engineRef.current, input, effectiveKit);
      setTool('letter');
      scheduleSave();
    },
    exportCurrentPagePsd: async () => {
      if (engineRef.current) await exportEnginePageToPsd(engineRef.current, project, activePage);
    },
    importCanvasFile: async (file: File) => {
      if (!engineRef.current) return;
      await importFileIntoEngine(engineRef.current, file);
      await flushSave();
    },
    brushQa,
    flushSave,
  };
}
