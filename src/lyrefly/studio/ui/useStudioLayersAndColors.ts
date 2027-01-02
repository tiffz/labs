/**
 * Focused hook for Lyrefly Studio layer stack actions (including 40x40 thumbnails,
 * solo visibility toggle, groups, duplicate, merge down, flatten) and color history
 * (previous/current swap + persisted Recent-10 strip).
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

import { clearCanvasStrokeLog } from '../storage/lyreflyCanvasStorage';
import type { CanvasEnginePort, LayerThumbnailItem } from '../engine/canvasEnginePort';
import type { CanvasLayerSpec } from '../types';
import {
  addGroupLayerInEngine,
  addRasterLayerInEngine,
  deleteLayerInEngine,
  moveLayerInEngine,
  updateLayerInEngine,
} from './studioCanvasActions';

const RECENT_COLORS_KEY = 'lyrefly_recent_colors_v1';
const MAX_RECENT_COLORS = 10;

function readRecentColors(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_COLORS_KEY);
    if (!raw) return ['#171717', '#e40071', '#00d4aa', '#3b82f6'];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return ['#171717'];
    return parsed.filter((x): x is string => typeof x === 'string' && /^#[0-9a-fA-F]{6}$/.test(x)).slice(0, MAX_RECENT_COLORS);
  } catch {
    return ['#171717'];
  }
}

function writeRecentColors(list: string[]): void {
  try {
    localStorage.setItem(RECENT_COLORS_KEY, JSON.stringify(list.slice(0, MAX_RECENT_COLORS)));
  } catch {
    // Ignore private-mode storage quotas.
  }
}

export function useStudioLayersAndColors(opts: {
  engineRef: RefObject<CanvasEnginePort | null>;
  activeLayerId: string;
  activePageIdRef: RefObject<string | null>;
  setHasLayerStrokeLog: (has: boolean) => void;
}) {
  const { engineRef, activeLayerId, activePageIdRef, setHasLayerStrokeLog } = opts;

  const [activeColor, setActiveColorState] = useState('#171717');
  const [previousColor, setPreviousColor] = useState('#e40071');
  const [recentColors, setRecentColors] = useState<string[]>(() => readRecentColors());
  const [layerThumbnails, setLayerThumbnails] = useState<Record<string, string>>({});
  const [engineNotice, setEngineNotice] = useState<string | null>(null);
  const soloSavedRef = useRef<{ layerId: string; visibility: Record<string, boolean> } | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    },
    [],
  );

  const showEngineNotice = useCallback((message: string) => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    if (!message) {
      noticeTimerRef.current = null;
      setEngineNotice(null);
      return;
    }
    setEngineNotice(message);
    noticeTimerRef.current = setTimeout(() => {
      noticeTimerRef.current = null;
      setEngineNotice(null);
    }, 3500);
  }, []);

  const setColor = useCallback((hex: string) => {
    const clean = hex.toLowerCase();
    setActiveColorState((prev) => {
      if (prev.toLowerCase() !== clean) {
        setPreviousColor(prev);
      }
      return clean;
    });
    setRecentColors((prev) => {
      if (prev.some((c) => c.toLowerCase() === clean)) return prev;
      const next = [clean, ...prev].slice(0, MAX_RECENT_COLORS);
      writeRecentColors(next);
      return next;
    });
    engineRef.current?.setColor(clean);
  }, [engineRef]);

  const swapColors = useCallback(() => {
    setActiveColorState((cur) => {
      const next = previousColor;
      setPreviousColor(cur);
      engineRef.current?.setColor(next);
      return next;
    });
  }, [engineRef, previousColor]);

  const refreshLayerThumbnails = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const items: LayerThumbnailItem[] = engine.exportLayerThumbnails();
    const map: Record<string, string> = {};
    for (const item of items) map[item.layerId] = item.dataUrl;
    setLayerThumbnails(map);
  }, [engineRef]);

  const updateLayer = useCallback(
    (layerId: string, patch: Partial<CanvasLayerSpec>) => {
      if (engineRef.current) updateLayerInEngine(engineRef.current, layerId, patch);
    },
    [engineRef],
  );

  const addRasterLayer = useCallback(() => {
    if (!engineRef.current) return;
    addRasterLayerInEngine(engineRef.current, activeLayerId);
    setHasLayerStrokeLog(false);
    refreshLayerThumbnails();
  }, [activeLayerId, engineRef, refreshLayerThumbnails, setHasLayerStrokeLog]);

  const addGroupLayer = useCallback(() => {
    if (!engineRef.current) return;
    addGroupLayerInEngine(engineRef.current, activeLayerId);
  }, [activeLayerId, engineRef]);

  const moveLayer = useCallback(
    (layerId: string, direction: 'up' | 'down') => {
      if (engineRef.current) moveLayerInEngine(engineRef.current, layerId, direction);
    },
    [engineRef],
  );

  const reorderLayer = useCallback(
    (sourceLayerId: string, targetLayerId: string) => {
      engineRef.current?.reorderLayer(sourceLayerId, targetLayerId);
    },
    [engineRef],
  );

  const duplicateLayer = useCallback(
    (layerId: string) => {
      engineRef.current?.duplicateLayer(layerId);
      refreshLayerThumbnails();
    },
    [engineRef, refreshLayerThumbnails],
  );

  const mergeLayerDown = useCallback(
    (layerId: string) => {
      engineRef.current?.mergeLayerDown(layerId);
      refreshLayerThumbnails();
    },
    [engineRef, refreshLayerThumbnails],
  );

  const flattenVisibleLayers = useCallback(() => {
    engineRef.current?.flattenVisibleLayers();
    refreshLayerThumbnails();
  }, [engineRef, refreshLayerThumbnails]);

  const clearLayer = useCallback(
    (layerId: string) => {
      engineRef.current?.clearLayer(layerId);
      if (activePageIdRef.current) {
        void clearCanvasStrokeLog(activePageIdRef.current, layerId);
        setHasLayerStrokeLog(false);
      }
      refreshLayerThumbnails();
    },
    [activePageIdRef, engineRef, refreshLayerThumbnails, setHasLayerStrokeLog],
  );

  const deleteLayer = useCallback(
    (layerId: string) => {
      if (engineRef.current) deleteLayerInEngine(engineRef.current, layerId);
    },
    [engineRef],
  );

  const soloLayer = useCallback(
    (layerId: string) => {
      const engine = engineRef.current;
      if (!engine) return;
      const curDoc = engine.getDocument();
      const saved = soloSavedRef.current;
      if (saved && saved.layerId === layerId) {
        soloSavedRef.current = null;
        engine.updateDocument(
          (d) => ({
            ...d,
            layers: d.layers.map((l) =>
              l.id in saved.visibility ? { ...l, visible: saved.visibility[l.id]!, updatedAt: new Date().toISOString() } : l,
            ),
          }),
          { label: 'Restore layer visibility' },
        );
        return;
      }
      const visibility: Record<string, boolean> = {};
      for (const l of curDoc.layers) {
        if (!l.deletedAt) visibility[l.id] = l.visible;
      }
      soloSavedRef.current = { layerId, visibility };
      const target = curDoc.layers.find((l) => l.id === layerId);
      engine.updateDocument(
        (d) => ({
          ...d,
          layers: d.layers.map((l) => {
            if (l.deletedAt) return l;
            const keepVisible = l.id === layerId || (target?.groupId && l.id === target.groupId);
            return { ...l, visible: Boolean(keepVisible), updatedAt: new Date().toISOString() };
          }),
        }),
        { label: `Solo ${target?.name ?? 'layer'}` },
      );
    },
    [engineRef],
  );

  const setPaperColor = useCallback(
    (hex: string) => {
      const engine = engineRef.current;
      if (!engine) return;
      const clean = hex.trim().toLowerCase();
      if (!/^#[0-9a-f]{6}$/.test(clean)) return;
      engine.updateDocument((d) => ({ ...d, paperColor: clean }), {
        label: 'Paper color',
        coalesceKey: 'paper-color',
      });
    },
    [engineRef],
  );

  return {
    activeColor,
    previousColor,
    recentColors,
    setColor,
    swapColors,
    layerThumbnails,
    refreshLayerThumbnails,
    engineNotice,
    showEngineNotice,
    updateLayer,
    addRasterLayer,
    addGroupLayer,
    moveLayer,
    reorderLayer,
    duplicateLayer,
    mergeLayerDown,
    flattenVisibleLayers,
    clearLayer,
    deleteLayer,
    soloLayer,
    setPaperColor,
  };
}

export function useStudioComicPalette(
  project: { id: string; title: string; colorPalette?: import('../../../shared/palette').ComicPalette } | null,
  saveProjectPalette: (next: import('../../../shared/palette').ComicPalette) => void,
) {
  type ComicPalette = import('../../../shared/palette').ComicPalette;
  type PaletteSwatch = import('../../../shared/palette').PaletteSwatch;
  const [sketchPalette, setSketchPalette] = useState<ComicPalette | null>(null);
  const effectiveComicPalette = project ? project.colorPalette : sketchPalette ?? undefined;

  const saveSwatches = useCallback(
    (nextSwatches: PaletteSwatch[]) => {
      if (!project) {
        setSketchPalette((prev) => ({
          id: prev?.id ?? 'sketch-palette',
          name: prev?.name ?? 'Sketch palette',
          swatches: nextSwatches,
          createdAt: prev?.createdAt ?? new Date().toISOString(),
        }));
        return;
      }
      saveProjectPalette({
        id: project.colorPalette?.id ?? crypto.randomUUID(),
        name: project.colorPalette?.name || `${project.title} palette`,
        swatches: nextSwatches,
        source: project.colorPalette?.source ?? 'manual',
        createdAt: project.colorPalette?.createdAt ?? new Date().toISOString(),
      });
    },
    [project, saveProjectPalette],
  );

  const addSwatch = useCallback(
    (hex: string) => {
      const existing = effectiveComicPalette?.swatches ?? [];
      if (existing.some((s) => s.hex.toLowerCase() === hex.toLowerCase())) return;
      saveSwatches([...existing, { id: crypto.randomUUID(), hex, label: hex.toUpperCase() }]);
    },
    [effectiveComicPalette?.swatches, saveSwatches],
  );

  const extractSwatches = useCallback(
    (hexes: string[]) => {
      const existing = effectiveComicPalette?.swatches ?? [];
      const seen = new Set(existing.map((s) => s.hex.toLowerCase()));
      const added: PaletteSwatch[] = hexes
        .filter((h) => !seen.has(h.toLowerCase()))
        .map((hex) => ({ id: crypto.randomUUID(), hex, label: hex.toUpperCase() }));
      if (added.length > 0) saveSwatches([...existing, ...added]);
    },
    [effectiveComicPalette?.swatches, saveSwatches],
  );

  return { effectiveComicPalette, saveSwatches, addSwatch, extractSwatches };
}
