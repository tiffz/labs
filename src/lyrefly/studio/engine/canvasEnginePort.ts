/**
 * Narrow, IPC-safe progressive-enhancement seam between React UI and the drawing engine.
 *
 * Per ADR 0033 (B7): NO DOM/pixel objects (`HTMLCanvasElement`, `ImageBitmap`, `Blob`)
 * cross this interface. Every image/tile payload crosses as `{ bytes: Uint8Array, mimeType }`
 * and every command is JSON-serializable, so a future iPadOS `WKWebView` <-> Swift/Metal
 * bridge can implement `CanvasEnginePort` directly over `messageHandlers`.
 */
import type { QuickShapeVariantId } from './quickShapeGeometry';
import type { LayerThumbnailItem } from './webCanvasLayerOps';
import type { QuickShapeSettings, QuickShapeUiSnapshot } from './webCanvasQuickShape';
import type {
  BrushPreset,
  ComicPanelFrame,
  ComicSpeechBubble,
  FlattingOptions,
  InputSample,
  LiveGradientConfig,
  LiveTextureConfig,
  LyreflyCanvasDoc,
  RawInkStroke,
  ToolId,
  ViewportTransform,
} from '../types';

export type { LayerThumbnailItem, QuickShapeSettings, QuickShapeUiSnapshot, QuickShapeVariantId };

export interface SerializedImageBytes {
  bytes: Uint8Array;
  mimeType: string;
}

export interface CanvasEngineStateSnapshot {
  canUndo: boolean;
  canRedo: boolean;
  dirty: boolean;
  transform: ViewportTransform;
  activeLayerId: string;
  selectedBubbleId: string | null;
  selectedPanelId: string | null;
  isDrawing: boolean;
  lastPointerType: 'pen' | 'mouse' | 'touch' | null;
  scribbleCount: number;
  missedPocketCount: number;
  quickShape: QuickShapeUiSnapshot | null;
}

export interface CanvasEngineCallbacks {
  onStateChange?: (snapshot: CanvasEngineStateSnapshot) => void;
  onDocChange?: (doc: LyreflyCanvasDoc) => void;
  onColorPicked?: (hex: string) => void;
  onStrokeComplete?: (layerId: string, stroke: RawInkStroke) => void;
  onBubbleSelected?: (bubbleId: string | null) => void;
  onNotice?: (message: string) => void;
  onToggleCleanCanvas?: () => void;
}

export interface DocumentUpdateOptions {
  label?: string;
  coalesceKey?: string;
}

export interface CanvasTileLoader {
  loadTile(
    pageNodeId: string,
    layerId: string,
    tileKey: string,
    expectedContentHash?: string,
  ): Promise<SerializedImageBytes | null>;
  loadLinkedRevision?(revisionId: string): Promise<SerializedImageBytes | null>;
  loadTextureBytes?(textureAssetId: string): Promise<SerializedImageBytes | null>;
  loadBrushBytes?(blobId: string): Promise<SerializedImageBytes | null>;
}

export interface DirtyTileExport {
  layerId: string;
  tileKey: string;
  version: number;
  contentHash: string;
  empty: boolean;
  bytes: Uint8Array;
  mimeType: 'image/png';
}

export interface LayerPngExport {
  layerId: string;
  bytes: Uint8Array;
  mimeType: 'image/png';
}

export interface BleedGuideGeometry {
  show: boolean;
  /** Fraction [0..0.25] from each edge. */
  bleedX: number;
  bleedY: number;
  safeX: number;
  safeY: number;
  isSpread: boolean;
}

export interface CanvasEnginePort {
  readonly backendKind: 'web' | 'native-metal' | 'native-android';
  mount(hostEl: HTMLElement, callbacks?: CanvasEngineCallbacks): void;
  unmount(): void;
  resize(): void;

  loadDocument(
    doc: LyreflyCanvasDoc,
    loader: CanvasTileLoader,
    linkedLegacyRevisionId?: string | null,
  ): Promise<void>;
  getDocument(): LyreflyCanvasDoc;
  getState(): CanvasEngineStateSnapshot;
  updateDocument(
    updater: (doc: LyreflyCanvasDoc) => LyreflyCanvasDoc,
    options?: DocumentUpdateOptions,
  ): void;

  setTool(tool: ToolId): void;
  setBrush(preset: BrushPreset): void;
  setColor(hex: string): void;
  setActiveLayer(layerId: string): void;
  setFlattingOptions(options: Partial<FlattingOptions>): void;
  setPenOnlyMode(enabled: boolean): void;
  setBleedGuides(guides: BleedGuideGeometry): void;
  setClipToPanels(enabled: boolean): void;

  setTransform(transform: ViewportTransform): void;
  getTransform(): ViewportTransform;
  fitToView(): void;
  resizeCanvas(width: number, height: number, dpi?: number): void;

  /** Programmatic or native-bridged stroke ingestion (also used by tests). */
  beginStroke(sample: InputSample): void;
  extendStroke(samples: InputSample[], predicted?: InputSample[]): void;
  endStroke(): void;
  cancelActiveStroke(): void;

  /** Re-render a saved raw ink stroke log onto a layer with tuned brush params. */
  rerenderStrokeLog(
    layerId: string,
    strokes: RawInkStroke[],
    overrideParams?: Partial<BrushPreset['params']>,
  ): void;
  /** Replays arbitrary raw strokes onto a layer (used by brush QA sheets and trace playback). */
  replayStrokesToLayer(layerId: string, strokes: RawInkStroke[], clearFirst?: boolean): void;

  /** Comic flatting operations. */
  applyLassoFill(points: Array<{ x: number; y: number }>, opts?: Partial<FlattingOptions>): void;
  applySmartBucket(canvasX: number, canvasY: number, opts?: Partial<FlattingOptions>): void;
  applyCloseAndFill(points: Array<{ x: number; y: number }>, opts?: Partial<FlattingOptions>): void;
  previewColorDropAtClient(clientX: number, clientY: number, color: string, gapClosePx: number): Promise<void>;
  commitColorDrop(): void;
  cancelColorDrop(): void;
  setScribbleClearMode(enabled: boolean): void;
  clearFlattingScribbles(): void;
  solveFlattingScribbles(): Promise<number>;
  huntMissedFlatPockets(): Promise<number>;
  autoFillMissedFlatPockets(): Promise<number>;
  clearMissedFlatPockets(): void;

  /** Procreate-style QuickShape controls (hold-to-snap keeping full brush texture). */
  setQuickShapeSettings(settings: Partial<QuickShapeSettings>): void;
  setQuickShapeEditing(editing: boolean): void;
  selectQuickShapeVariant(variant: QuickShapeVariantId): void;
  revertQuickShapeToFreehand(): void;
  dismissQuickShape(): void;

  /** Live vector / procedural layer helpers. */
  upsertBubble(layerId: string, bubble: ComicSpeechBubble): void;
  deleteBubble(layerId: string, bubbleId: string): void;
  selectBubble(bubbleId: string | null): void;
  setPanels(layerId: string, panels: ComicPanelFrame[]): void;
  setLayerTexture(layerId: string, config: LiveTextureConfig): void;
  setLayerGradient(layerId: string, config: LiveGradientConfig): void;

  /** Atomic layer stack & raster helpers (IPC-safe serialized image bytes). */
  duplicateLayer(layerId: string): void;
  mergeLayerDown(layerId: string): void;
  flattenVisibleLayers(): void;
  reorderLayer(sourceLayerId: string, targetLayerId: string): void;
  exportLayerThumbnails(): LayerThumbnailItem[];
  clearLayer(layerId: string): void;
  importImageBytesToLayer(layerId: string, image: SerializedImageBytes): Promise<void>;
  undo(): void;
  redo(): void;

  /** Read-only frame timing and memory telemetry (safe for diagnostics debug tier). */
  getPerformanceMetrics(): CanvasPerformanceMetrics;

  /** Persistence and export (IPC-safe PNG bytes). */
  exportDirtyTiles(): Promise<DirtyTileExport[]>;
  exportCompositePng(opts?: { includeSkipExportLayers?: boolean; maxEdge?: number }): Promise<SerializedImageBytes>;
  exportLayerPngs(): Promise<LayerPngExport[]>;
}

export interface CanvasPerformanceMetrics {
  lastFrameMs: number;
  avgFrameMs: number;
  framesRendered: number;
  strokesCommitted: number;
  allocatedTiles: number;
}

declare global {
  interface Window {
    __LYREFLY_NATIVE_ENGINE__?: () => CanvasEnginePort;
  }
}

export function getNativeCanvasEngineFactory(): (() => CanvasEnginePort) | null {
  if (typeof window === 'undefined') return null;
  return typeof window.__LYREFLY_NATIVE_ENGINE__ === 'function'
    ? window.__LYREFLY_NATIVE_ENGINE__
    : null;
}
