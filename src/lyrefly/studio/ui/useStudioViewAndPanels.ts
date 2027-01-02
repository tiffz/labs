/**
 * Viewport ergonomics (clean canvas, horizontal flip, rotation reset, fit-scale tracking)
 * and panel grid gutter/border style state for DrawingStudio.
 */
import { useCallback, useRef, useState, type RefObject } from 'react';

import type { CanvasEnginePort } from '../engine/canvasEnginePort';
import type { LyreflyBrandKit } from '../types';
import { applyComicPanelGrid } from './studioCanvasActions';

export function useStudioViewAndPanels(opts: {
  engineRef: RefObject<CanvasEnginePort | null>;
  effectiveKit: LyreflyBrandKit;
  showNotice: (msg: string) => void;
  scheduleSave: () => void;
}) {
  const { engineRef, effectiveKit, showNotice, scheduleSave } = opts;
  const [cleanCanvas, setCleanCanvas] = useState(false);
  const [fitScale, setFitScale] = useState(0);
  const [activePanelPresetId, setActivePanelPresetId] = useState<string | null>(null);
  const [panelGutterOverride, setPanelGutterOverride] = useState<number | null>(null);
  const [panelBorderOverride, setPanelBorderOverride] = useState<number | null>(null);
  const activePanelRowsRef = useRef<readonly number[] | null>(null);

  const panelGutterPx = panelGutterOverride ?? effectiveKit.panelGutterPx;
  const panelBorderPx = panelBorderOverride ?? effectiveKit.panelBorderPx;

  const syncFitScale = useCallback(() => {
    const scale = engineRef.current?.getTransform().scale ?? 0;
    if (scale > 0) setFitScale(scale);
  }, [engineRef]);

  const toggleCleanCanvas = useCallback(() => {
    setCleanCanvas((prev) => !prev);
  }, []);

  const exitCleanCanvas = useCallback(() => {
    setCleanCanvas(false);
  }, []);

  const fitToView = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.fitToView();
    const scale = engine.getTransform().scale;
    if (scale > 0) setFitScale(scale);
    showNotice('Fit page to screen');
  }, [engineRef, showNotice]);

  const toggleFlipHorizontal = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const t = engine.getTransform();
    const nextFlip = !t.flipX;
    engine.setTransform({ ...t, flipX: nextFlip });
    showNotice(nextFlip ? 'Canvas flipped horizontally (view only)' : 'Canvas unflipped');
  }, [engineRef, showNotice]);

  const resetRotation = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const t = engine.getTransform();
    engine.setTransform({ ...t, rotation: 0 });
  }, [engineRef]);

  const applyPanelPreset = useCallback(
    (rows: readonly number[], presetId?: string) => {
      const engine = engineRef.current;
      if (!engine) return;
      activePanelRowsRef.current = rows;
      setActivePanelPresetId(presetId ?? null);
      applyComicPanelGrid(engine, rows, effectiveKit, {
        gutterPx: panelGutterPx,
        borderWidth: panelBorderPx,
      });
      scheduleSave();
    },
    [effectiveKit, engineRef, panelBorderPx, panelGutterPx, scheduleSave],
  );

  const updatePanelStyle = useCallback(
    (patch: { gutterPx?: number; borderWidth?: number }) => {
      const nextGutter = patch.gutterPx ?? panelGutterPx;
      const nextBorder = patch.borderWidth ?? panelBorderPx;
      if (patch.gutterPx !== undefined) setPanelGutterOverride(patch.gutterPx);
      if (patch.borderWidth !== undefined) setPanelBorderOverride(patch.borderWidth);
      const engine = engineRef.current;
      if (!engine) return;
      const curDoc = engine.getDocument();
      const panelsLayer = curDoc.layers.find((l) => l.kind === 'vector-panels' && !l.deletedAt);
      if (!panelsLayer?.panels || panelsLayer.panels.length === 0) return;
      if (activePanelRowsRef.current && patch.gutterPx !== undefined) {
        applyComicPanelGrid(engine, activePanelRowsRef.current, effectiveKit, {
          gutterPx: nextGutter,
          borderWidth: nextBorder,
        });
      } else if (patch.borderWidth !== undefined) {
        engine.setPanels(
          panelsLayer.id,
          panelsLayer.panels.map((p) => ({ ...p, borderWidth: nextBorder })),
        );
      }
      scheduleSave();
    },
    [effectiveKit, engineRef, panelBorderPx, panelGutterPx, scheduleSave],
  );

  const clearPanels = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    activePanelRowsRef.current = null;
    setActivePanelPresetId(null);
    const panelsLayer = engine.getDocument().layers.find((l) => l.kind === 'vector-panels' && !l.deletedAt);
    if (panelsLayer) engine.setPanels(panelsLayer.id, []);
  }, [engineRef]);

  return {
    cleanCanvas,
    toggleCleanCanvas,
    exitCleanCanvas,
    fitScale,
    syncFitScale,
    fitToView,
    toggleFlipHorizontal,
    resetRotation,
    activePanelPresetId,
    panelGutterPx,
    panelBorderPx,
    applyPanelPreset,
    updatePanelStyle,
    clearPanels,
  };
}
