/**
 * Stateless action helpers for DrawingStudio (layer insertions, comic panels/bubbles,
 * and lazy `.psd`/image import & export over `CanvasEnginePort`).
 */
import { downloadBlob } from '../../../shared/zine';
import type { ComicProject, PageNode } from '../../types';
import type { CanvasEnginePort } from '../engine/canvasEnginePort';
import { exportCanvasDocToPsd, importPsdFile } from '../engine/psdBridge';
import { buildPanelGridFrames, type PanelPresetLayout } from '../engine/vectorComicLayer';
import type {
  CanvasLayerSpec,
  ComicBubbleKind,
  ComicSpeechBubble,
  LiveTextureConfig,
  LyreflyBrandKit,
} from '../types';

const TEXTURE_LAYER_NAMES: Record<LiveTextureConfig['kind'], string> = {
  'halftone-dots': 'Halftone dots',
  'line-screen': 'Line screen',
  crosshatch: 'Crosshatch',
  'riso-grain': 'Riso grain',
  'bristol-paper': 'Bristol paper',
  'linen-weave': 'Linen weave',
  image: 'Paper scan',
};

export function isDarkHexColor(hex: string | undefined): boolean {
  if (!hex) return false;
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean.slice(0, 6);
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return false;
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.45;
}

export function insertClippedTextureLayer(
  engine: CanvasEnginePort,
  activeLayerId: string,
  config: LiveTextureConfig,
  mode: 'clipped' | 'page' = 'clipped',
): { layerId: string; targetLayerName: string | null } {
  const layerId = `tex-${crypto.randomUUID().slice(0, 8)}`;
  let targetLayerName: string | null = null;
  engine.updateDocument((cur) => {
    const darkPaper = isDarkHexColor(cur.paperColor);
    const layers = [...cur.layers];
    if (mode === 'page') {
      const lettersIdx = layers.findIndex((l) => !l.deletedAt && l.kind === 'vector-letters');
      const insertAt = lettersIdx >= 0 ? lettersIdx : layers.length;
      const newLayer: CanvasLayerSpec = {
        id: layerId,
        name: `${TEXTURE_LAYER_NAMES[config.kind] ?? 'Texture'} (page)`,
        kind: 'live-texture',
        visible: true,
        opacity: darkPaper ? 0.24 : 0.22,
        blendMode: darkPaper ? 'soft-light' : 'multiply',
        clippedToBelow: false,
        isReference: false,
        alphaLock: false,
        textureConfig: { ...config },
        updatedAt: new Date().toISOString(),
      };
      layers.splice(insertAt, 0, newLayer);
      return { ...cur, layers, updatedAt: new Date().toISOString() };
    }
    const active = cur.layers.find((l) => l.id === activeLayerId && !l.deletedAt);
    const flats = cur.layers.find((l) => l.id === 'layer-flats' && !l.deletedAt && l.kind === 'raster' && l.visible);
    const target = active?.isReference && flats ? flats : active;
    targetLayerName = target?.name ?? null;
    const idx = target ? cur.layers.findIndex((l) => l.id === target.id) : -1;
    const insertAt = idx >= 0 ? idx + 1 : cur.layers.length;
    const newLayer: CanvasLayerSpec = {
      id: layerId,
      name: TEXTURE_LAYER_NAMES[config.kind] ?? 'Texture',
      kind: 'live-texture',
      visible: true,
      opacity: 0.45,
      blendMode: 'multiply',
      clippedToBelow: true,
      isReference: false,
      alphaLock: false,
      textureConfig: { ...config },
      updatedAt: new Date().toISOString(),
    };
    layers.splice(insertAt, 0, newLayer);
    return { ...cur, layers, updatedAt: new Date().toISOString() };
  });
  return { layerId, targetLayerName };
}

export function insertLiveGradientLayer(
  engine: CanvasEnginePort,
  activeLayerId: string,
  startHex: string,
  endHex: string,
  opts: { kind?: 'linear' | 'radial'; clipped?: boolean } = {},
): string {
  const curDoc = engine.getDocument();
  const kind = opts.kind ?? 'linear';
  const clipped = opts.clipped ?? false;
  const layerId = `grad-${crypto.randomUUID().slice(0, 8)}`;
  engine.updateDocument((cur) => {
    const idx = cur.layers.findIndex((l) => l.id === activeLayerId);
    const insertAt = idx >= 0 ? idx + 1 : cur.layers.length;
    const newLayer: CanvasLayerSpec = {
      id: layerId,
      name: kind === 'radial' ? 'Radial glow' : 'Gradient',
      kind: 'live-gradient',
      visible: true,
      opacity: kind === 'radial' ? 0.8 : 0.75,
      blendMode: kind === 'radial' ? 'screen' : 'normal',
      clippedToBelow: clipped,
      isReference: false,
      alphaLock: false,
      gradientConfig:
        kind === 'radial'
          ? {
              kind: 'radial',
              x0: curDoc.width * 0.5,
              y0: curDoc.height * 0.36,
              x1: curDoc.width * 0.5,
              y1: curDoc.height * 0.72,
              stops: [
                { offset: 0, color: startHex, opacity: 1 },
                { offset: 0.55, color: endHex, opacity: 0.45 },
                { offset: 1, color: endHex, opacity: 0 },
              ],
            }
          : {
              kind: 'linear',
              x0: curDoc.width * 0.5,
              y0: curDoc.height * 0.12,
              x1: curDoc.width * 0.5,
              y1: curDoc.height * 0.88,
              stops: [
                { offset: 0, color: startHex },
                { offset: 1, color: endHex },
              ],
            },
      updatedAt: new Date().toISOString(),
    };
    const layers = [...cur.layers];
    layers.splice(insertAt, 0, newLayer);
    return { ...cur, layers, updatedAt: new Date().toISOString() };
  });
  engine.setActiveLayer(layerId);
  return layerId;
}

export function applyComicPanelGrid(
  engine: CanvasEnginePort,
  rows: readonly number[],
  kit: LyreflyBrandKit,
  overrides?: {
    gutterPx?: number;
    borderWidth?: number;
    borderColor?: string;
    organic?: boolean;
    layout?: PanelPresetLayout;
  },
): void {
  const curDoc = engine.getDocument();
  const panelsLayer = curDoc.layers.find((l) => l.kind === 'vector-panels' && !l.deletedAt);
  if (!panelsLayer) return;
  const frames = buildPanelGridFrames(curDoc.width, curDoc.height, rows, {
    gutterPx: overrides?.gutterPx ?? kit.panelGutterPx,
    borderWidth: overrides?.borderWidth ?? kit.panelBorderPx,
    borderColor: overrides?.borderColor ?? kit.defaultInkColor ?? '#171717',
    organic: overrides?.organic,
    layout: overrides?.layout,
  });
  engine.setPanels(panelsLayer.id, frames);
}

export function dropComicSpeechBubble(
  engine: CanvasEnginePort,
  input: { kind: ComicBubbleKind; text?: string; speaker?: string; scriptBlockId?: string },
  kit: LyreflyBrandKit,
  activeInkColor?: string,
): void {
  const curDoc = engine.getDocument();
  const lettersLayer = curDoc.layers.find((l) => l.kind === 'vector-letters' && !l.deletedAt);
  if (!lettersLayer) return;
  const existingCount = lettersLayer.bubbles?.length ?? 0;
  const col = existingCount % 2;
  const row = Math.floor(existingCount / 2) % 4;
  const bx = Math.round(curDoc.width * (col === 0 ? 0.34 : 0.66));
  const by = Math.round(curDoc.height * (0.34 + row * 0.16));
  const darkPaper = isDarkHexColor(curDoc.paperColor);
  const inkHex = activeInkColor || kit.defaultInkColor || '#171717';
  const fillColor = input.kind === 'floating' ? 'transparent' : input.kind === 'caption' ? '#fff7d6' : '#ffffff';
  const cleanInk = inkHex.replace('#', '');
  const fullInk = cleanInk.length === 3 ? cleanInk.replace(/(.)/g, '$1$1') : cleanInk.slice(0, 6);
  const inkNum = parseInt(fullInk, 16);
  const inkLuma = Number.isFinite(inkNum)
    ? (0.299 * ((inkNum >> 16) & 255) + 0.587 * ((inkNum >> 8) & 255) + 0.114 * (inkNum & 255)) / 255
    : 0;
  const filledInk = fillColor !== 'transparent' && inkLuma > 0.72 ? '#171717' : inkHex;
  const textColor = input.kind === 'floating' && darkPaper && isDarkHexColor(inkHex) ? '#faf5ec' : filledInk;
  const noTail = input.kind === 'caption' || input.kind === 'sfx' || input.kind === 'floating';
  const bubble: ComicSpeechBubble = {
    id: `bub-${crypto.randomUUID().slice(0, 8)}`,
    kind: input.kind,
    text: input.text || (input.kind === 'sfx' ? 'KRAAK!' : input.kind === 'floating' ? 'Quiet thought…' : 'New dialogue'),
    speaker: input.speaker,
    scriptBlockId: input.scriptBlockId,
    x: bx,
    y: by,
    width: input.kind === 'caption' || input.kind === 'floating' ? 420 : 380,
    height: input.kind === 'sfx' || input.kind === 'floating' ? 110 : 156,
    tailX: noTail ? undefined : Math.round(bx - 55),
    tailY: noTail ? undefined : Math.round(by + 132),
    fontFamily: kit.letteringFont,
    fontSize: Math.max(36, kit.letteringFontSize),
    textColor,
    fillColor,
    strokeColor: filledInk,
    strokeWidth: 5,
    updatedAt: new Date().toISOString(),
  };
  engine.upsertBubble(lettersLayer.id, bubble);
  engine.selectBubble(bubble.id);
}

function buildExportFileName(
  project: ComicProject | null,
  activePage: PageNode | null,
  sketchTitle: string | undefined,
  ext: 'png' | 'psd',
): string {
  const clean = (raw: string): string => raw.replace(/[^\w\s-]+/g, '').trim();
  if (project) {
    const base = clean(project.title) || 'comic';
    const page = clean(activePage?.displayName || 'page') || 'page';
    return `${base}-${page}.${ext}`;
  }
  const sketchBase = clean(sketchTitle || '') || 'sketch';
  return `${sketchBase}.${ext}`;
}

export async function exportEnginePageToPng(
  engine: CanvasEnginePort,
  project: ComicProject | null,
  activePage: PageNode | null,
  sketchTitle?: string,
): Promise<void> {
  const composite = await engine.exportCompositePng({ includeSkipExportLayers: false });
  const bytes = new Uint8Array(composite.bytes.byteLength);
  bytes.set(composite.bytes);
  const blob = new Blob([bytes.buffer], { type: composite.mimeType || 'image/png' });
  downloadBlob(blob, buildExportFileName(project, activePage, sketchTitle, 'png'));
}

export async function exportEnginePageToPsd(
  engine: CanvasEnginePort,
  project: ComicProject | null,
  activePage: PageNode | null,
  sketchTitle?: string,
): Promise<void> {
  const curDoc = engine.getDocument();
  const [layerPngs, composite] = await Promise.all([
    engine.exportLayerPngs(),
    engine.exportCompositePng({ includeSkipExportLayers: false }),
  ]);
  const specById = new Map(curDoc.layers.map((l) => [l.id, l]));
  const inputs = layerPngs
    .map((item) => {
      const spec = specById.get(item.layerId);
      return spec ? { spec, png: { bytes: item.bytes, mimeType: item.mimeType } } : null;
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));
  const blob = await exportCanvasDocToPsd(curDoc, inputs, composite);
  downloadBlob(blob, buildExportFileName(project, activePage, sketchTitle, 'psd'));
}

export async function importFileIntoEngine(engine: CanvasEnginePort, file: File): Promise<void> {
  if (file.name.toLowerCase().endsWith('.psd')) {
    const result = await importPsdFile(await file.arrayBuffer());
    const now = new Date().toISOString();
    const groupSpecs: CanvasLayerSpec[] = result.groups.map((g) => ({
      id: g.id,
      name: g.name,
      kind: 'group',
      visible: g.visible,
      opacity: g.opacity,
      blendMode: 'normal',
      clippedToBelow: false,
      isReference: false,
      alphaLock: false,
      collapsed: g.collapsed,
      updatedAt: now,
    }));
    const layerEntries = result.layers.map((importedLayer) => ({
      id: `psd-${crypto.randomUUID().slice(0, 8)}`,
      importedLayer,
    }));
    engine.updateDocument(
      (cur) => ({
        ...cur,
        layers: [
          ...cur.layers,
          ...layerEntries.map(({ id, importedLayer }) => ({
            id,
            name: importedLayer.name,
            kind: 'raster' as const,
            visible: importedLayer.visible,
            opacity: importedLayer.opacity,
            blendMode: importedLayer.blendMode,
            clippedToBelow: importedLayer.clippedToBelow,
            groupId: importedLayer.groupId,
            isReference: false,
            alphaLock: false,
            tileRefs: {},
            updatedAt: now,
          })),
          ...groupSpecs,
        ],
        updatedAt: now,
      }),
      { label: 'Import PSD' },
    );
    for (const { id, importedLayer } of layerEntries) {
      await engine.importImageBytesToLayer(id, importedLayer.png);
    }
    return;
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const layerId = `img-${crypto.randomUUID().slice(0, 8)}`;
  engine.updateDocument((cur) => ({
    ...cur,
    layers: [
      ...cur.layers,
      {
        id: layerId,
        name: file.name.replace(/\.[^.]+$/, '') || 'Imported image',
        kind: 'raster',
        visible: true,
        opacity: 1,
        blendMode: 'normal',
        clippedToBelow: false,
        isReference: false,
        alphaLock: false,
        tileRefs: {},
        updatedAt: new Date().toISOString(),
      },
    ],
    updatedAt: new Date().toISOString(),
  }));
  await engine.importImageBytesToLayer(layerId, {
    bytes,
    mimeType: file.type || 'image/png',
  });
}

export function updateLayerInEngine(
  engine: CanvasEnginePort,
  layerId: string,
  patch: Partial<CanvasLayerSpec>,
): void {
  const now = new Date().toISOString();
  const keys = Object.keys(patch);
  const coalesceKey =
    keys.length === 1 && (keys[0] === 'opacity' || keys[0] === 'name')
      ? `layer:${keys[0]}:${layerId}`
      : undefined;
  engine.updateDocument(
    (cur) => ({
      ...cur,
      layers: cur.layers.map((l) => (l.id === layerId ? { ...l, ...patch, updatedAt: now } : l)),
      updatedAt: now,
    }),
    { label: 'Edit layer', coalesceKey },
  );
}

export function addRasterLayerInEngine(engine: CanvasEnginePort, activeLayerId: string): string {
  const id = `layer-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  engine.updateDocument(
    (cur) => {
      const idx = cur.layers.findIndex((l) => l.id === activeLayerId);
      const active = idx >= 0 ? cur.layers[idx] : undefined;
      const insertAt = idx >= 0 ? idx + 1 : cur.layers.length;
      const groupId = active?.kind === 'group' ? active.id : active?.groupId;
      const layers = [...cur.layers];
      layers.splice(insertAt, 0, {
        id,
        name: `Layer ${cur.layers.filter((l) => !l.deletedAt).length + 1}`,
        kind: 'raster',
        visible: true,
        opacity: 1,
        blendMode: 'normal',
        clippedToBelow: false,
        isReference: false,
        alphaLock: false,
        groupId,
        tileRefs: {},
        updatedAt: now,
      });
      return { ...cur, layers, updatedAt: now };
    },
    { label: 'New layer' },
  );
  engine.setActiveLayer(id);
  return id;
}

export function addGroupLayerInEngine(engine: CanvasEnginePort, activeLayerId: string): string {
  const id = `grp-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  engine.updateDocument(
    (cur) => {
      const idx = cur.layers.findIndex((l) => l.id === activeLayerId);
      const insertAt = idx >= 0 ? idx + 1 : cur.layers.length;
      const layers = [...cur.layers];
      const active = idx >= 0 ? cur.layers[idx] : undefined;
      if (active && !active.deletedAt && active.kind !== 'group' && !active.groupId) {
        layers[idx] = { ...active, groupId: id, updatedAt: now };
      }
      layers.splice(insertAt, 0, {
        id,
        name: `Group ${cur.layers.filter((l) => !l.deletedAt && l.kind === 'group').length + 1}`,
        kind: 'group',
        visible: true,
        opacity: 1,
        blendMode: 'normal',
        clippedToBelow: false,
        isReference: false,
        alphaLock: false,
        collapsed: false,
        updatedAt: now,
      });
      return { ...cur, layers, updatedAt: now };
    },
    { label: 'New group' },
  );
  engine.setActiveLayer(id);
  return id;
}

export function moveLayerInEngine(
  engine: CanvasEnginePort,
  layerId: string,
  direction: 'up' | 'down',
): void {
  engine.updateDocument(
    (cur) => {
      const idx = cur.layers.findIndex((l) => l.id === layerId);
      if (idx < 0) return cur;
      const target = direction === 'up' ? idx + 1 : idx - 1;
      if (target < 0 || target >= cur.layers.length) return cur;
      const layers = [...cur.layers];
      const [moved] = layers.splice(idx, 1);
      layers.splice(target, 0, moved!);
      return { ...cur, layers, updatedAt: new Date().toISOString() };
    },
    { label: 'Move layer' },
  );
}

export function deleteLayerInEngine(engine: CanvasEnginePort, layerId: string): void {
  const now = new Date().toISOString();
  engine.updateDocument(
    (cur) => ({
      ...cur,
      layers: cur.layers.map((l) =>
        l.id === layerId
          ? { ...l, deletedAt: now, updatedAt: now }
          : l.groupId === layerId
            ? { ...l, groupId: undefined, updatedAt: now }
            : l,
      ),
      updatedAt: now,
    }),
    { label: 'Delete layer' },
  );
}
