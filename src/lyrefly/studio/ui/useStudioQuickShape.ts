/**
 * Focused React hook managing Procreate-style QuickShape settings and post-lift
 * Edit Shape actions strictly over `CanvasEnginePort`.
 */
import { useCallback, useState, type RefObject } from 'react';

import type {
  CanvasEnginePort,
  QuickShapeSettings,
  QuickShapeVariantId,
} from '../engine/canvasEnginePort';

const DEFAULT_QUICKSHAPE: QuickShapeSettings = {
  enabled: true,
  holdDelayMs: 420,
};

export function useStudioQuickShape(engineRef: RefObject<CanvasEnginePort | null>) {
  const [settings, setSettings] = useState<QuickShapeSettings>(DEFAULT_QUICKSHAPE);

  const updateSettings = useCallback(
    (patch: Partial<QuickShapeSettings>) => {
      setSettings((prev) => {
        const next = {
          enabled: patch.enabled ?? prev.enabled,
          holdDelayMs:
            patch.holdDelayMs !== undefined
              ? Math.max(180, Math.min(800, Math.round(patch.holdDelayMs)))
              : prev.holdDelayMs,
        };
        engineRef.current?.setQuickShapeSettings(next);
        return next;
      });
    },
    [engineRef],
  );

  const enterEdit = useCallback(() => {
    engineRef.current?.setQuickShapeEditing(true);
  }, [engineRef]);

  const selectVariant = useCallback(
    (variant: QuickShapeVariantId) => {
      engineRef.current?.selectQuickShapeVariant(variant);
    },
    [engineRef],
  );

  const revertFreehand = useCallback(() => {
    engineRef.current?.revertQuickShapeToFreehand();
  }, [engineRef]);

  const done = useCallback(() => {
    engineRef.current?.dismissQuickShape();
  }, [engineRef]);

  return {
    settings,
    updateSettings,
    enterEdit,
    selectVariant,
    revertFreehand,
    done,
  };
}
