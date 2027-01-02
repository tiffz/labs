/**
 * Procreate interoperability via layered `.psd` export & import (lazy-loaded `ag-psd`).
 *
 * Accepts and produces IPC-safe PNG `Uint8Array` bytes so callers never leak
 * `HTMLCanvasElement` across `CanvasEnginePort`. Downloads `ag-psd` lazily only
 * when exporting or importing `.psd`.
 */
import type { BlendMode as AgPsdBlendMode, Layer as AgPsdLayer } from 'ag-psd';

import type { SerializedImageBytes } from './canvasEnginePort';
import { bytesToImage, canvasToPngBytes, releaseCanvas } from './webCanvasCompositor';
import type { BlendModeId, CanvasLayerSpec, LyreflyCanvasDoc } from '../types';

const TO_PSD_BLEND: Record<BlendModeId, AgPsdBlendMode> = {
  normal: 'normal',
  multiply: 'multiply',
  screen: 'screen',
  add: 'linear dodge',
  overlay: 'overlay',
  darken: 'darken',
  lighten: 'lighten',
  'color-burn': 'color burn',
  'color-dodge': 'color dodge',
  'hard-light': 'hard light',
  'soft-light': 'soft light',
  difference: 'difference',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
};

const FROM_PSD_BLEND: Record<string, BlendModeId> = {
  normal: 'normal',
  multiply: 'multiply',
  screen: 'screen',
  'linear dodge': 'add',
  overlay: 'overlay',
  darken: 'darken',
  lighten: 'lighten',
  'color burn': 'color-burn',
  'color dodge': 'color-dodge',
  'hard light': 'hard-light',
  'soft light': 'soft-light',
  difference: 'difference',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
};

function toPsdBlendMode(mode: BlendModeId): AgPsdBlendMode {
  return TO_PSD_BLEND[mode] ?? 'normal';
}

function fromPsdBlendMode(mode?: string): BlendModeId {
  return (mode && FROM_PSD_BLEND[mode]) || 'normal';
}

export interface PsdExportLayerInput {
  spec: CanvasLayerSpec;
  png: SerializedImageBytes;
}

async function bytesToCanvas(png: SerializedImageBytes, width: number, height: number): Promise<HTMLCanvasElement> {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const img = await bytesToImage(png);
  if (img) c.getContext('2d')?.drawImage(img, 0, 0, width, height);
  return c;
}

/** Builds a Procreate-compatible layered `.psd` Blob from IPC-safe PNG layer bytes (including groups). */
export async function exportCanvasDocToPsd(
  doc: LyreflyCanvasDoc,
  layers: PsdExportLayerInput[],
  compositePng: SerializedImageBytes,
): Promise<Blob> {
  const { writePsd } = await import('ag-psd');
  const canvasesToRelease: HTMLCanvasElement[] = [];
  try {
    const compositeCanvas = await bytesToCanvas(compositePng, doc.width, doc.height);
    canvasesToRelease.push(compositeCanvas);

    const paperCanvas = document.createElement('canvas');
    paperCanvas.width = doc.width;
    paperCanvas.height = doc.height;
    const pctx = paperCanvas.getContext('2d');
    if (pctx) {
      pctx.fillStyle = doc.paperColor || '#ffffff';
      pctx.fillRect(0, 0, doc.width, doc.height);
    }
    canvasesToRelease.push(paperCanvas);

    const children: AgPsdLayer[] = [
      {
        name: 'Paper',
        hidden: false,
        opacity: 1,
        blendMode: 'normal',
        clipping: false,
        canvas: paperCanvas,
      },
    ];
    const groupNodes = new Map<string, AgPsdLayer>();
    for (const spec of doc.layers) {
      if (!spec.deletedAt && spec.kind === 'group') {
        const folder: AgPsdLayer = {
          name: spec.name,
          hidden: !spec.visible,
          opacity: spec.opacity,
          blendMode: 'pass through',
          opened: !spec.collapsed,
          children: [],
        };
        groupNodes.set(spec.id, folder);
      }
    }
    const attachedGroups = new Set<string>();
    for (const { spec, png } of layers) {
      if (spec.kind === 'group') continue;
      const c = await bytesToCanvas(png, doc.width, doc.height);
      canvasesToRelease.push(c);
      const node: AgPsdLayer = {
        name: spec.name,
        hidden: !spec.visible,
        opacity: spec.opacity,
        blendMode: toPsdBlendMode(spec.blendMode),
        clipping: spec.clippedToBelow,
        canvas: c,
      };
      const parentGroup = spec.groupId ? groupNodes.get(spec.groupId) : undefined;
      if (parentGroup?.children) {
        parentGroup.children.push(node);
        if (!attachedGroups.has(spec.groupId!)) {
          attachedGroups.add(spec.groupId!);
          children.push(parentGroup);
        }
      } else {
        children.push(node);
      }
    }

    const dpi = Math.max(72, Math.round(doc.dpi || 300));
    const buffer = writePsd({
      width: doc.width,
      height: doc.height,
      imageResources: {
        resolutionInfo: {
          horizontalResolution: dpi,
          horizontalResolutionUnit: 'PPI',
          widthUnit: 'Inches',
          verticalResolution: dpi,
          verticalResolutionUnit: 'PPI',
          heightUnit: 'Inches',
        },
      },
      canvas: compositeCanvas,
      children,
    });
    return new Blob([buffer], { type: 'image/vnd.adobe.photoshop' });
  } finally {
    for (const c of canvasesToRelease) releaseCanvas(c);
  }
}

export interface ImportedPsdGroup {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  collapsed: boolean;
}

export interface ImportedPsdLayer {
  name: string;
  visible: boolean;
  opacity: number;
  blendMode: BlendModeId;
  clippedToBelow: boolean;
  groupId?: string;
  png: SerializedImageBytes;
}

export interface ImportedPsdResult {
  width: number;
  height: number;
  dpi: number;
  groups: ImportedPsdGroup[];
  layers: ImportedPsdLayer[];
}

const MAX_IMPORT_PIXELS = 12_000_000;

function applyPsdLayerMask(
  targetCtx: CanvasRenderingContext2D,
  mask: NonNullable<AgPsdLayer['mask']>,
  targetW: number,
  targetH: number,
  scale: number,
): void {
  if (mask.disabled || !mask.canvas) return;
  const maskBuf = document.createElement('canvas');
  maskBuf.width = targetW;
  maskBuf.height = targetH;
  try {
    const mctx = maskBuf.getContext('2d');
    if (!mctx) return;
    const defaultVal = mask.defaultColor === 0 ? 0 : 255;
    mctx.fillStyle = `rgb(${defaultVal},${defaultVal},${defaultVal})`;
    mctx.fillRect(0, 0, targetW, targetH);
    mctx.drawImage(
      mask.canvas,
      (mask.left ?? 0) * scale,
      (mask.top ?? 0) * scale,
      mask.canvas.width * scale,
      mask.canvas.height * scale,
    );
    const imgData = mctx.getImageData(0, 0, targetW, targetH);
    const px = imgData.data;
    // Convert PSD grayscale mask luminance into alpha for destination-in compositing.
    for (let i = 0; i < px.length; i += 4) {
      const lum = px[i] ?? 255;
      px[i + 3] = lum;
    }
    mctx.putImageData(imgData, 0, 0);
    targetCtx.save();
    targetCtx.globalCompositeOperation = 'destination-in';
    targetCtx.drawImage(maskBuf, 0, 0);
    targetCtx.restore();
  } finally {
    releaseCanvas(maskBuf);
  }
}

/** Parses a Procreate or Photoshop `.psd` file into individual Lyrefly raster PNG layers (preserving groups & pixel masks). */
export async function importPsdFile(buffer: ArrayBuffer): Promise<ImportedPsdResult> {
  const { readPsd } = await import('ag-psd');
  const psd = readPsd(buffer);
  const out: ImportedPsdLayer[] = [];
  const groups: ImportedPsdGroup[] = [];
  const psdCanvasesToRelease: HTMLCanvasElement[] = [];

  const srcW = Math.max(1, psd.width);
  const srcH = Math.max(1, psd.height);
  const resInfo = psd.imageResources?.resolutionInfo;
  const rawDpi = resInfo?.horizontalResolution;
  const dpi =
    typeof rawDpi === 'number' && Number.isFinite(rawDpi) && rawDpi > 0
      ? Math.round(resInfo?.horizontalResolutionUnit === 'PPCM' ? rawDpi * 2.54 : rawDpi)
      : 300;
  const scale = srcW * srcH > MAX_IMPORT_PIXELS ? Math.sqrt(MAX_IMPORT_PIXELS / (srcW * srcH)) : 1;
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const collect = async (
    children: typeof psd.children,
    parentVisible = true,
    parentOpacity = 1,
    activeGroupId?: string,
  ): Promise<void> => {
    if (!children) return;
    let prevSiblingImported = false;
    for (const child of children) {
      const visible = parentVisible && !child.hidden;
      const childOpacity = typeof child.opacity === 'number' ? child.opacity : 1;
      const effectiveOpacity = Math.max(0, Math.min(1, parentOpacity * childOpacity));
      if (child.canvas) psdCanvasesToRelease.push(child.canvas);
      if (child.mask?.canvas) psdCanvasesToRelease.push(child.mask.canvas);
      if (child.children && child.children.length > 0) {
        const groupId = activeGroupId ?? `psd-grp-${crypto.randomUUID().slice(0, 8)}`;
        if (!activeGroupId) {
          groups.push({
            id: groupId,
            name: child.name?.trim() || `Group ${groups.length + 1}`,
            visible,
            opacity: Math.max(0, Math.min(1, childOpacity)),
            collapsed: child.opened === false,
          });
          // Top-level group owns its own visible/opacity in Lyrefly; children start relative to it.
          await collect(child.children, true, 1, groupId);
        } else {
          // Nested sub-groups flatten into the top-level group, folding their visibility/opacity onto descendants.
          await collect(child.children, visible, effectiveOpacity, groupId);
        }
        prevSiblingImported = false;
        continue;
      }
      if (!child.canvas) {
        prevSiblingImported = false;
        continue;
      }
      const full = document.createElement('canvas');
      full.width = targetW;
      full.height = targetH;
      try {
        const ctx = full.getContext('2d');
        if (ctx) {
          ctx.drawImage(
            child.canvas,
            (child.left ?? 0) * scale,
            (child.top ?? 0) * scale,
            child.canvas.width * scale,
            child.canvas.height * scale,
          );
          if (child.mask) applyPsdLayerMask(ctx, child.mask, targetW, targetH, scale);
        }
        const bytes = await canvasToPngBytes(full);
        out.push({
          name: child.name?.trim() || `Layer ${out.length + 1}`,
          visible,
          opacity: effectiveOpacity,
          blendMode: fromPsdBlendMode(child.blendMode),
          clippedToBelow: Boolean(child.clipping) && prevSiblingImported,
          groupId: activeGroupId,
          png: { bytes, mimeType: 'image/png' },
        });
        prevSiblingImported = true;
      } finally {
        releaseCanvas(full);
      }
    }
  };

  try {
    await collect(psd.children);
    if (out.length === 0 && psd.canvas) {
      psdCanvasesToRelease.push(psd.canvas);
      const full = document.createElement('canvas');
      full.width = targetW;
      full.height = targetH;
      try {
        full.getContext('2d')?.drawImage(psd.canvas, 0, 0, targetW, targetH);
        const bytes = await canvasToPngBytes(full);
        out.push({
          name: 'Imported PSD',
          visible: true,
          opacity: 1,
          blendMode: 'normal',
          clippedToBelow: false,
          png: { bytes, mimeType: 'image/png' },
        });
      } finally {
        releaseCanvas(full);
      }
    }
    return { width: targetW, height: targetH, dpi, groups, layers: out };
  } finally {
    if (psd.canvas) releaseCanvas(psd.canvas);
    for (const c of psdCanvasesToRelease) releaseCanvas(c);
  }
}
