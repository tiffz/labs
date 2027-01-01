/**
 * Tiered ?debug Brush QA & Apple Pencil trace recorder hook (ADR 0026 + ADR 0033).
 *
 * - `diagnostics` tier (`isLabsDebugVisible()`): read-only frame-time / tile count summary.
 * - `full` tier (`isLabsDebugFull()`): attaches `window.__LYREFLY_DEBUG_BRUSH_QA__`,
 *   records real Apple Pencil `RawInkStroke[]` JSON traces, and runs the 8-stroke QA sheet.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

import { isLabsDebugFull, isLabsDebugVisible } from '../../../shared/debug/labsDebugAccess';
import {
  createBrushQaDebugApi,
  downloadCapturedPencilTrace,
} from '../engine/brushQaBridge';
import type { CanvasEnginePort, CanvasPerformanceMetrics } from '../engine/canvasEnginePort';
import type { BrushPreset, RawInkStroke } from '../types';

export interface BrushQaDebugState {
  debugVisible: boolean;
  debugFull: boolean;
  recording: boolean;
  recordedCount: number;
  perf: CanvasPerformanceMetrics | null;
  toggleRecording: () => void;
  exportRecordedTrace: () => void;
  runQaSheet: () => Promise<void>;
  refreshPerf: () => void;
  recordStrokeIfActive: (stroke: RawInkStroke) => void;
}

export function useBrushQaDebug(
  engineRef: RefObject<CanvasEnginePort | null>,
  engineMounted: boolean,
  activeBrush: BrushPreset,
): BrushQaDebugState {
  const debugVisible = isLabsDebugVisible();
  const debugFull = isLabsDebugFull();
  const [recording, setRecording] = useState(false);
  const [recordedCount, setRecordedCount] = useState(0);
  const [perf, setPerf] = useState<CanvasPerformanceMetrics | null>(null);
  const recordingRef = useRef(false);
  const capturedRef = useRef<RawInkStroke[]>([]);

  useEffect(() => {
    if (!debugFull || !engineMounted) return undefined;
    const engine = engineRef.current;
    if (!engine) return undefined;
    const api = createBrushQaDebugApi(engine);
    window.__LYREFLY_DEBUG_BRUSH_QA__ = api;
    return () => {
      if (window.__LYREFLY_DEBUG_BRUSH_QA__ === api) {
        delete window.__LYREFLY_DEBUG_BRUSH_QA__;
      }
    };
  }, [debugFull, engineMounted, engineRef]);

  const refreshPerf = useCallback(() => {
    if (!debugVisible) return;
    const engine = engineRef.current;
    if (engine) setPerf(engine.getPerformanceMetrics());
  }, [debugVisible, engineRef]);

  const recordStrokeIfActive = useCallback((stroke: RawInkStroke) => {
    if (!recordingRef.current) return;
    capturedRef.current.push(stroke);
    setRecordedCount(capturedRef.current.length);
  }, []);

  const toggleRecording = useCallback(() => {
    if (!debugFull) return;
    if (recordingRef.current) {
      recordingRef.current = false;
      setRecording(false);
      return;
    }
    capturedRef.current = [];
    setRecordedCount(0);
    recordingRef.current = true;
    setRecording(true);
  }, [debugFull]);

  const exportRecordedTrace = useCallback(() => {
    if (!debugFull || capturedRef.current.length === 0) return;
    downloadCapturedPencilTrace(capturedRef.current, `${activeBrush.name} hardware trace`);
  }, [activeBrush.name, debugFull]);

  const runQaSheet = useCallback(async () => {
    if (!debugFull) return;
    const engine = engineRef.current;
    if (!engine) return;
    const api = window.__LYREFLY_DEBUG_BRUSH_QA__ ?? createBrushQaDebugApi(engine);
    const res = await api.runSheet({ presetId: activeBrush.id, sampleRateHz: 120 });
    setPerf(res.perf);
  }, [activeBrush.id, debugFull, engineRef]);

  return {
    debugVisible,
    debugFull,
    recording,
    recordedCount,
    perf,
    toggleRecording,
    exportRecordedTrace,
    runQaSheet,
    refreshPerf,
    recordStrokeIfActive,
  };
}
