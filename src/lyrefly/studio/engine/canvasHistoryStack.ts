/**
 * Unified Copy-on-Write command history stack for Lyrefly Studio (Phase 4).
 *
 * Replaces raster-only undo with ONE coherent stack covering:
 *  - Raster tile deltas (strokes, flatting, clear, image import, QuickShape)
 *  - Document structure mutations (layer add/delete/reorder/props/groups, panels, bubbles, textures, gradients)
 *  - Composite atomic actions (Duplicate Layer, Merge Down, Flatten)
 *
 * Memory efficiency:
 *  - Each raster delta stores ONLY ONE `ImageData | null` side (`snapshot`). On undo/redo,
 *    the tile store swaps live pixels with `snapshot` in place — cutting undo RAM in half!
 *  - Tracks exact RAM bytes and evicts oldest steps once `totalBytes > maxBytes`
 *    (120 MB on touch/iPad, 300 MB on desktop) or `entries > maxEntries`.
 *  - Coalesces continuous gesture edits (`coalesceKey`, 400 ms window) into one undo step.
 */
import type { LyreflyCanvasDoc } from '../types';

export interface RasterTileSwapDelta {
  layerId: string;
  tileKey: string;
  /** Live pixels from the opposite side of the transition; swapped in place on undo/redo. */
  snapshot: ImageData | null;
}

export interface RasterHistoryCommand {
  kind: 'raster';
  label: string;
  deltas: RasterTileSwapDelta[];
  timestamp: number;
  byteSize: number;
}

export interface DocHistoryCommand {
  kind: 'doc';
  label: string;
  /** Document snapshot from the opposite side of the transition; swapped in place on undo/redo. */
  snapshot: LyreflyCanvasDoc;
  activeLayerId: string;
  coalesceKey?: string;
  timestamp: number;
  byteSize: number;
}

export interface CompositeHistoryCommand {
  kind: 'composite';
  label: string;
  deltas: RasterTileSwapDelta[];
  snapshot: LyreflyCanvasDoc;
  activeLayerId: string;
  timestamp: number;
  byteSize: number;
}

export type CanvasHistoryCommand =
  | RasterHistoryCommand
  | DocHistoryCommand
  | CompositeHistoryCommand;

export interface HistorySwapAdapter {
  swapRasterDeltas: (deltas: RasterTileSwapDelta[]) => void;
  swapDocumentState: (
    nextDoc: LyreflyCanvasDoc,
    nextActiveLayerId: string,
  ) => { doc: LyreflyCanvasDoc; activeLayerId: string };
}

export interface CanvasHistoryOptions {
  /** Max total RAM across undo + redo stacks (bytes). Defaults to 120 MB touch / 300 MB desktop. */
  maxBytes?: number;
  /** Hard safety ceiling on undo steps regardless of byte size (default 100). */
  maxEntries?: number;
  /** Gesture coalescing window in ms for matching `coalesceKey` doc edits (default 400 ms). */
  coalesceWindowMs?: number;
}

const TOUCH_BUDGET_BYTES = 120 * 1024 * 1024;
const DESKTOP_BUDGET_BYTES = 300 * 1024 * 1024;
const DEFAULT_MAX_ENTRIES = 100;
const DEFAULT_COALESCE_MS = 400;

export function detectDefaultHistoryByteBudget(): number {
  if (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) {
    return TOUCH_BUDGET_BYTES;
  }
  return DESKTOP_BUDGET_BYTES;
}

function estimateRasterBytes(deltas: readonly RasterTileSwapDelta[]): number {
  let bytes = 64;
  for (const d of deltas) {
    bytes += d.snapshot ? d.snapshot.data.byteLength : 64;
  }
  return bytes;
}

function estimateDocBytes(doc: LyreflyCanvasDoc): number {
  // Compact upper bound (~4 KB base + ~1.5 KB per layer) without paying JSON.stringify cost every move.
  return 4096 + doc.layers.length * 1536;
}

export class CanvasHistoryStack {
  private undoStack: CanvasHistoryCommand[] = [];
  private redoStack: CanvasHistoryCommand[] = [];
  private readonly maxBytes: number;
  private readonly maxEntries: number;
  private readonly coalesceWindowMs: number;

  constructor(opts: CanvasHistoryOptions = {}) {
    this.maxBytes = Math.max(256 * 1024, opts.maxBytes ?? detectDefaultHistoryByteBudget());
    this.maxEntries = Math.max(2, opts.maxEntries ?? DEFAULT_MAX_ENTRIES);
    this.coalesceWindowMs = Math.max(0, opts.coalesceWindowMs ?? DEFAULT_COALESCE_MS);
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoCount(): number {
    return this.undoStack.length;
  }

  get redoCount(): number {
    return this.redoStack.length;
  }

  get totalBytes(): number {
    let sum = 0;
    for (const c of this.undoStack) sum += c.byteSize;
    for (const c of this.redoStack) sum += c.byteSize;
    return sum;
  }

  peekUndoLabel(): string | null {
    return this.undoStack[this.undoStack.length - 1]?.label ?? null;
  }

  peekRedoLabel(): string | null {
    return this.redoStack[this.redoStack.length - 1]?.label ?? null;
  }

  pushRaster(label: string, deltas: RasterTileSwapDelta[], now = Date.now()): void {
    if (deltas.length === 0) return;
    this.redoStack = [];
    this.undoStack.push({
      kind: 'raster',
      label,
      deltas,
      timestamp: now,
      byteSize: estimateRasterBytes(deltas),
    });
    this.enforceBudget();
  }

  pushDoc(
    label: string,
    previousDoc: LyreflyCanvasDoc,
    previousActiveLayerId: string,
    coalesceKey?: string,
    now = Date.now(),
  ): void {
    this.redoStack = [];
    const top = this.undoStack[this.undoStack.length - 1];
    if (
      coalesceKey &&
      top?.kind === 'doc' &&
      top.coalesceKey === coalesceKey &&
      now - top.timestamp <= this.coalesceWindowMs
    ) {
      // Keep the original pre-gesture snapshot and refresh timestamp/label!
      top.timestamp = now;
      top.label = label;
      return;
    }
    const snapshot = structuredClone(previousDoc);
    this.undoStack.push({
      kind: 'doc',
      label,
      snapshot,
      activeLayerId: previousActiveLayerId,
      coalesceKey,
      timestamp: now,
      byteSize: estimateDocBytes(snapshot),
    });
    this.enforceBudget();
  }

  pushComposite(
    label: string,
    previousDoc: LyreflyCanvasDoc,
    previousActiveLayerId: string,
    deltas: RasterTileSwapDelta[],
    now = Date.now(),
  ): void {
    this.redoStack = [];
    const snapshot = structuredClone(previousDoc);
    this.undoStack.push({
      kind: 'composite',
      label,
      deltas,
      snapshot,
      activeLayerId: previousActiveLayerId,
      timestamp: now,
      byteSize: estimateDocBytes(snapshot) + estimateRasterBytes(deltas),
    });
    this.enforceBudget();
  }

  /**
   * Reverts and removes the top raster command without placing it on the redo stack.
   * Used by QuickShape post-lift variant/handle edits to replace the current shape as 1 atomic step.
   */
  revertAndDropTopRaster(adapter: HistorySwapAdapter): boolean {
    const top = this.undoStack[this.undoStack.length - 1];
    if (!top || top.kind !== 'raster') return false;
    this.undoStack.pop();
    adapter.swapRasterDeltas(top.deltas);
    this.redoStack = [];
    return true;
  }

  undo(adapter: HistorySwapAdapter): CanvasHistoryCommand | null {
    const cmd = this.undoStack.pop();
    if (!cmd) return null;
    this.applySwap(cmd, adapter);
    this.redoStack.push(cmd);
    this.enforceBudget();
    return cmd;
  }

  redo(adapter: HistorySwapAdapter): CanvasHistoryCommand | null {
    const cmd = this.redoStack.pop();
    if (!cmd) return null;
    this.applySwap(cmd, adapter);
    this.undoStack.push(cmd);
    this.enforceBudget();
    return cmd;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  private applySwap(cmd: CanvasHistoryCommand, adapter: HistorySwapAdapter): void {
    if (cmd.kind === 'raster') {
      adapter.swapRasterDeltas(cmd.deltas);
      cmd.byteSize = estimateRasterBytes(cmd.deltas);
      return;
    }
    if (cmd.kind === 'doc') {
      const prev = adapter.swapDocumentState(structuredClone(cmd.snapshot), cmd.activeLayerId);
      cmd.snapshot = structuredClone(prev.doc);
      cmd.activeLayerId = prev.activeLayerId;
      cmd.byteSize = estimateDocBytes(cmd.snapshot);
      return;
    }
    adapter.swapRasterDeltas(cmd.deltas);
    const prev = adapter.swapDocumentState(structuredClone(cmd.snapshot), cmd.activeLayerId);
    cmd.snapshot = structuredClone(prev.doc);
    cmd.activeLayerId = prev.activeLayerId;
    cmd.byteSize = estimateDocBytes(cmd.snapshot) + estimateRasterBytes(cmd.deltas);
  }

  private enforceBudget(): void {
    while (this.undoStack.length > this.maxEntries) {
      this.undoStack.shift();
    }
    while (this.totalBytes > this.maxBytes && this.undoStack.length > 1) {
      this.undoStack.shift();
    }
    while (this.totalBytes > this.maxBytes && this.redoStack.length > 0) {
      this.redoStack.shift();
    }
  }
}
