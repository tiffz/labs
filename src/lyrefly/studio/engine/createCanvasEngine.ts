/**
 * Factory for the active canvas engine backend.
 *
 * UI components import ONLY this factory and `CanvasEnginePort` so a future native
 * iPadOS Swift/Metal or Android shell can inject `window.__LYREFLY_NATIVE_ENGINE__`
 * without touching any React component (ADR 0033 B7).
 */
import { getNativeCanvasEngineFactory, type CanvasEnginePort } from './canvasEnginePort';
import { WebCanvasEngine } from './WebCanvasEngine';

export function createCanvasEngine(): CanvasEnginePort {
  const nativeFactory = getNativeCanvasEngineFactory();
  if (nativeFactory) return nativeFactory();
  return new WebCanvasEngine();
}
