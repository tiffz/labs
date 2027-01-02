/**
 * Pure immutable document operations for LyreflyCanvasDoc (bubbles, panels, textures, gradients).
 * Keeps WebCanvasEngine thin and lets vector/layer mutations be unit-tested without a DOM.
 */
import { slicePanelsWithLine } from './vectorComicLayer';
import type {
  CanvasLayerSpec,
  ComicPanelFrame,
  ComicSpeechBubble,
  LiveGradientConfig,
  LiveTextureConfig,
  LyreflyCanvasDoc,
} from '../types';

export function upsertBubbleInDoc(
  doc: LyreflyCanvasDoc,
  layerId: string,
  bubble: ComicSpeechBubble,
  now = new Date().toISOString(),
): LyreflyCanvasDoc {
  const stamped = { ...bubble, updatedAt: now };
  return {
    ...doc,
    updatedAt: now,
    layers: doc.layers.map((l) => {
      if (l.id !== layerId) return l;
      const list = l.bubbles ?? [];
      const exists = list.some((item) => item.id === stamped.id);
      return {
        ...l,
        updatedAt: now,
        bubbles: exists ? list.map((item) => (item.id === stamped.id ? stamped : item)) : [...list, stamped],
      };
    }),
  };
}

export function deleteBubbleInDoc(
  doc: LyreflyCanvasDoc,
  layerId: string,
  bubbleId: string,
  now = new Date().toISOString(),
): LyreflyCanvasDoc {
  return {
    ...doc,
    updatedAt: now,
    layers: doc.layers.map((l) =>
      l.id === layerId
        ? {
            ...l,
            updatedAt: now,
            bubbles: (l.bubbles ?? []).filter((b) => b.id !== bubbleId),
            deletedVectorIds: { ...(l.deletedVectorIds ?? {}), [bubbleId]: now },
          }
        : l,
    ),
  };
}

export function moveBubbleInDoc(
  doc: LyreflyCanvasDoc,
  layerId: string,
  bubbleId: string,
  part: 'body' | 'tail',
  x: number,
  y: number,
  now = new Date().toISOString(),
): LyreflyCanvasDoc {
  return {
    ...doc,
    updatedAt: now,
    layers: doc.layers.map((layer) => {
      if (layer.id !== layerId || !layer.bubbles) return layer;
      return {
        ...layer,
        updatedAt: now,
        bubbles: layer.bubbles.map((b) => {
          if (b.id !== bubbleId) return b;
          if (part === 'tail') {
            return { ...b, tailX: Math.round(x), tailY: Math.round(y), updatedAt: now };
          }
          const nextX = Math.round(x);
          const nextY = Math.round(y);
          const dx = nextX - b.x;
          const dy = nextY - b.y;
          return {
            ...b,
            x: nextX,
            y: nextY,
            tailX: b.tailX != null ? b.tailX + dx : undefined,
            tailY: b.tailY != null ? b.tailY + dy : undefined,
            updatedAt: now,
          };
        }),
      };
    }),
  };
}

export function setPanelsInDoc(
  doc: LyreflyCanvasDoc,
  layerId: string,
  panels: ComicPanelFrame[],
  now = new Date().toISOString(),
): LyreflyCanvasDoc {
  return {
    ...doc,
    updatedAt: now,
    layers: doc.layers.map((l) => {
      if (l.id !== layerId) return l;
      const nextIds = new Set(panels.map((p) => p.id));
      const deleted = { ...(l.deletedVectorIds ?? {}) };
      for (const old of l.panels ?? []) {
        if (!nextIds.has(old.id)) deleted[old.id] = now;
      }
      return {
        ...l,
        updatedAt: now,
        panels: panels.map((p) => ({ ...p, updatedAt: p.updatedAt ?? now })),
        deletedVectorIds: deleted,
      };
    }),
  };
}

export function slicePanelsInDoc(
  doc: LyreflyCanvasDoc,
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  gutterPx = 28,
): LyreflyCanvasDoc {
  const panelLayer = doc.layers.find((l) => l.kind === 'vector-panels' && !l.deletedAt);
  if (!panelLayer?.panels?.length) return doc;
  return setPanelsInDoc(doc, panelLayer.id, slicePanelsWithLine(panelLayer.panels, p0, p1, gutterPx));
}

export function setLayerTextureInDoc(
  doc: LyreflyCanvasDoc,
  layerId: string,
  config: LiveTextureConfig,
  now = new Date().toISOString(),
): LyreflyCanvasDoc {
  return {
    ...doc,
    updatedAt: now,
    layers: doc.layers.map((l) => (l.id === layerId ? { ...l, textureConfig: { ...config }, updatedAt: now } : l)),
  };
}

export function setLayerGradientInDoc(
  doc: LyreflyCanvasDoc,
  layerId: string,
  config: LiveGradientConfig,
  now = new Date().toISOString(),
): LyreflyCanvasDoc {
  return {
    ...doc,
    updatedAt: now,
    layers: doc.layers.map((l) =>
      l.id === layerId ? { ...l, gradientConfig: structuredClone(config), updatedAt: now } : l,
    ),
  };
}

export function upsertGradientDragInDoc(
  doc: LyreflyCanvasDoc,
  activeLayerId: string,
  color: string,
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  opts: { kind?: 'linear' | 'radial'; clipped?: boolean; now?: string } = {},
): { doc: LyreflyCanvasDoc; gradientLayerId: string } {
  const now = opts.now ?? new Date().toISOString();
  const kind = opts.kind ?? 'linear';
  const config: LiveGradientConfig = {
    kind,
    x0: p0.x,
    y0: p0.y,
    x1: p1.x,
    y1: p1.y,
    stops: [
      { offset: 0, color, opacity: 1 },
      { offset: 1, color, opacity: 0 },
    ],
  };
  const existing = doc.layers.find((l) => l.id === activeLayerId && l.kind === 'live-gradient' && !l.deletedAt);
  if (existing) {
    return { doc: setLayerGradientInDoc(doc, existing.id, config, now), gradientLayerId: existing.id };
  }
  const newId = `layer-grad-${crypto.randomUUID().slice(0, 6)}`;
  const idx = Math.max(0, doc.layers.findIndex((l) => l.id === activeLayerId));
  const layers = [...doc.layers];
  const nextLayer: CanvasLayerSpec = {
    id: newId,
    name: kind === 'radial' ? 'Radial glow' : 'Gradient',
    kind: 'live-gradient',
    visible: true,
    opacity: 0.9,
    blendMode: 'normal',
    clippedToBelow: opts.clipped ?? false,
    isReference: false,
    alphaLock: false,
    gradientConfig: config,
    updatedAt: now,
  };
  layers.splice(idx + 1, 0, nextLayer);
  return { doc: { ...doc, layers, updatedAt: now }, gradientLayerId: newId };
}

export function ensureLinkedRevisionLayer(
  doc: LyreflyCanvasDoc,
  linkedLegacyRevisionId: string | null | undefined,
): LyreflyCanvasDoc {
  if (!linkedLegacyRevisionId || doc.layers.some((l) => l.linkedRevisionId === linkedLegacyRevisionId)) {
    return doc;
  }
  return {
    ...doc,
    layers: [
      {
        id: `layer-rev-${linkedLegacyRevisionId.slice(0, 8)}`,
        name: 'Imported Art',
        kind: 'linked-revision',
        visible: true,
        opacity: 1,
        blendMode: 'normal',
        clippedToBelow: false,
        isReference: true,
        alphaLock: false,
        linkedRevisionId: linkedLegacyRevisionId,
      },
      ...doc.layers,
    ],
  };
}
