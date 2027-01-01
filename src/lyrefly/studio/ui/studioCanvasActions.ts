/**
 * Stateless action helpers for DrawingStudio (layer insertions, comic panels/bubbles,
 * and lazy `.psd`/image import & export over `CanvasEnginePort`).
 */
import { downloadBlob } from '../../../shared/zine';
import type { ComicProject, PageNode } from '../../types';
import type { CanvasEnginePort } from '../engine/canvasEnginePort';
import { exportCanvasDocToPsd, importPsdFile } from '../engine/psdBridge';
import { buildPanelGridFrames } from '../engine/vectorComicLayer';
import type {
  CanvasLayerSpec,
  ComicBubbleKind,
  ComicSpeechBubble,
  LiveTextureConfig,
  LyreflyBrandKit,
} from '../types';

export function insertClippedTextureLayer(
  engine: CanvasEnginePort,
  activeLayerId: string,
  config: LiveTextureConfig,
): string {
  const layerId = `tex-${crypto.randomUUID().slice(0, 8)}`;
  engine.updateDocument((cur) => {
    const idx = cur.layers.findIndex((l) => l.id === activeLayerId);
    const insertAt = idx >= 0 ? idx + 1 : cur.layers.length;
    const newLayer: CanvasLayerSpec = {
      id: layerId,
      name: config.kind === 'image' ? 'Paper Scan' : `Texture (${config.kind})`,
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
    const layers = [...cur.layers];
    layers.splice(insertAt, 0, newLayer);
    return { ...cur, layers, updatedAt: new Date().toISOString() };
  });
  engine.setActiveLayer(layerId);
  return layerId;
}

export function insertLiveGradientLayer(
  engine: CanvasEnginePort,
  activeLayerId: string,
  startHex: string,
  endHex: string,
): string {
  const curDoc = engine.getDocument();
  const layerId = `grad-${crypto.randomUUID().slice(0, 8)}`;
  engine.updateDocument((cur) => {
    const idx = cur.layers.findIndex((l) => l.id === activeLayerId);
    const insertAt = idx >= 0 ? idx + 1 : cur.layers.length;
    const newLayer: CanvasLayerSpec = {
      id: layerId,
      name: 'Gradient',
      kind: 'live-gradient',
      visible: true,
      opacity: 0.75,
      blendMode: 'normal',
      clippedToBelow: true,
      isReference: false,
      alphaLock: false,
      gradientConfig: {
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
): void {
  const curDoc = engine.getDocument();
  const panelsLayer = curDoc.layers.find((l) => l.kind === 'vector-panels' && !l.deletedAt);
  if (!panelsLayer) return;
  const frames = buildPanelGridFrames(curDoc.width, curDoc.height, rows, {
    gutterPx: kit.panelGutterPx,
    borderWidth: kit.panelBorderPx,
  });
  engine.setPanels(panelsLayer.id, frames);
}

export function dropComicSpeechBubble(
  engine: CanvasEnginePort,
  input: { kind: ComicBubbleKind; text?: string; speaker?: string; scriptBlockId?: string },
  kit: LyreflyBrandKit,
): void {
  const curDoc = engine.getDocument();
  const lettersLayer = curDoc.layers.find((l) => l.kind === 'vector-letters' && !l.deletedAt);
  if (!lettersLayer) return;
  const existingCount = lettersLayer.bubbles?.length ?? 0;
  const offset = (existingCount % 5) * 48;
  const bubble: ComicSpeechBubble = {
    id: `bub-${crypto.randomUUID().slice(0, 8)}`,
    kind: input.kind,
    text: input.text || (input.kind === 'sfx' ? 'KRAAK!' : 'New dialogue'),
    speaker: input.speaker,
    scriptBlockId: input.scriptBlockId,
    x: Math.round(curDoc.width * 0.5 + offset - 60),
    y: Math.round(curDoc.height * 0.24 + offset),
    width: input.kind === 'caption' ? 320 : 260,
    height: input.kind === 'sfx' ? 96 : 120,
    tailX:
      input.kind === 'caption' || input.kind === 'sfx'
        ? undefined
        : Math.round(curDoc.width * 0.5 + offset - 110),
    tailY:
      input.kind === 'caption' || input.kind === 'sfx'
        ? undefined
        : Math.round(curDoc.height * 0.24 + offset + 120),
    fontFamily: kit.letteringFont,
    fontSize: kit.letteringFontSize,
    textColor: '#171717',
    fillColor: input.kind === 'caption' ? '#fff7d6' : '#ffffff',
    strokeColor: '#171717',
    strokeWidth: 3.5,
    updatedAt: new Date().toISOString(),
  };
  engine.upsertBubble(lettersLayer.id, bubble);
  engine.selectBubble(bubble.id);
}

export async function exportEnginePageToPsd(
  engine: CanvasEnginePort,
  project: ComicProject | null,
  activePage: PageNode | null,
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
  const baseName = (project?.title || 'sketch').replace(/[^\w\s-]+/g, '').trim() || 'page';
  downloadBlob(blob, `${baseName}-${activePage?.displayName || 'canvas'}.psd`);
}

export async function importFileIntoEngine(engine: CanvasEnginePort, file: File): Promise<void> {
  if (file.name.toLowerCase().endsWith('.psd')) {
    const result = await importPsdFile(await file.arrayBuffer());
    for (const importedLayer of result.layers) {
      const layerId = `psd-${crypto.randomUUID().slice(0, 8)}`;
      engine.updateDocument((cur) => ({
        ...cur,
        layers: [
          ...cur.layers,
          {
            id: layerId,
            name: importedLayer.name,
            kind: 'raster',
            visible: importedLayer.visible,
            opacity: importedLayer.opacity,
            blendMode: importedLayer.blendMode,
            clippedToBelow: importedLayer.clippedToBelow,
            isReference: false,
            alphaLock: false,
            tileRefs: {},
            updatedAt: new Date().toISOString(),
          },
        ],
        updatedAt: new Date().toISOString(),
      }));
      await engine.importImageBytesToLayer(layerId, importedLayer.png);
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
