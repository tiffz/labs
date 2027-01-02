/**
 * Viewport ergonomics (clean canvas, horizontal flip, rotation reset, fit-scale tracking)
 * and panel grid gutter/border style state for DrawingStudio.
 */
import { useCallback, useState, type RefObject } from 'react';

import type { ComicProject, PageNode } from '../../types';
import type { CanvasEnginePort } from '../engine/canvasEnginePort';
import { adjustPanelGutterInPlace, PANEL_GRID_PRESETS } from '../engine/vectorComicLayer';
import { computeSafeCanvasDimensions } from '../storage/lyreflyCanvasStorage';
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
  const [panelBorderColorOverride, setPanelBorderColorOverride] = useState<string | null>(null);
  const [panelOrganic, setPanelOrganic] = useState(false);

  const panelGutterPx = panelGutterOverride ?? effectiveKit.panelGutterPx;
  const panelBorderPx = panelBorderOverride ?? effectiveKit.panelBorderPx;
  const panelBorderColor = panelBorderColorOverride ?? effectiveKit.defaultInkColor ?? '#171717';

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
      setActivePanelPresetId(presetId ?? null);
      const layout = PANEL_GRID_PRESETS.find((p) => p.id === presetId)?.layout;
      applyComicPanelGrid(engine, rows, effectiveKit, {
        gutterPx: panelGutterPx,
        borderWidth: panelBorderPx,
        borderColor: panelBorderColor,
        organic: panelOrganic,
        layout,
      });
      scheduleSave();
    },
    [effectiveKit, engineRef, panelBorderColor, panelBorderPx, panelGutterPx, panelOrganic, scheduleSave],
  );

  const updatePanelStyle = useCallback(
    (patch: { gutterPx?: number; borderWidth?: number; borderColor?: string; organic?: boolean }) => {
      const nextGutter = patch.gutterPx ?? panelGutterPx;
      const nextBorder = patch.borderWidth ?? panelBorderPx;
      const nextColor = patch.borderColor ?? panelBorderColor;
      const nextOrganic = patch.organic ?? panelOrganic;
      if (patch.gutterPx !== undefined) setPanelGutterOverride(patch.gutterPx);
      if (patch.borderWidth !== undefined) setPanelBorderOverride(patch.borderWidth);
      if (patch.borderColor !== undefined) setPanelBorderColorOverride(patch.borderColor);
      if (patch.organic !== undefined) setPanelOrganic(patch.organic);
      const engine = engineRef.current;
      if (!engine) return;
      const curDoc = engine.getDocument();
      const panelsLayer = curDoc.layers.find((l) => l.kind === 'vector-panels' && !l.deletedAt);
      if (!panelsLayer?.panels || panelsLayer.panels.length === 0) return;
      const base =
        patch.gutterPx !== undefined
          ? adjustPanelGutterInPlace(panelsLayer.panels, nextGutter, nextBorder)
          : panelsLayer.panels;
      engine.setPanels(
        panelsLayer.id,
        base.map((p) => ({
          ...p,
          borderWidth: nextBorder,
          borderColor: nextColor,
          organic: nextOrganic || undefined,
        })),
      );
      scheduleSave();
    },
    [engineRef, panelBorderColor, panelBorderPx, panelGutterPx, panelOrganic, scheduleSave],
  );

  const clearPanels = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setActivePanelPresetId(null);
    const panelsLayer = engine.getDocument().layers.find((l) => l.kind === 'vector-panels' && !l.deletedAt);
    if (panelsLayer) engine.setPanels(panelsLayer.id, []);
  }, [engineRef]);

  const syncPrintSpecDimensions = useCallback(
    (updatedProject: ComicProject, activePage: PageNode | null) => {
      const engine = engineRef.current;
      if (!engine) return;
      const dims = computeSafeCanvasDimensions(updatedProject, Boolean(activePage?.isSpread));
      const cur = engine.getDocument();
      if (cur.width === dims.width && cur.height === dims.height && cur.dpi === dims.dpi) return;
      engine.resizeCanvas(dims.width, dims.height, dims.dpi);
      syncFitScale();
      showNotice(`Resized canvas to ${dims.width} × ${dims.height} px`);
      scheduleSave();
    },
    [engineRef, scheduleSave, showNotice, syncFitScale],
  );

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
    panelBorderColor,
    panelOrganic,
    applyPanelPreset,
    updatePanelStyle,
    clearPanels,
    syncPrintSpecDimensions,
  };
}
