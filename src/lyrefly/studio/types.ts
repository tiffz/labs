/**
 * Core types for Lyrefly 2.0 comic drawing studio.
 *
 * Kept decoupled from DOM/WebGL internals so both the Web canvas engine and any
 * future native Metal/Android progressive-enhancement shell share one schema.
 */

export type BlendModeId =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'add'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-burn'
  | 'color-dodge'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

export type BrushKind =
  | 'pentel-brush'
  | 'g-pen'
  | 'tooth-ink'
  | 'blue-pencil'
  | 'airbrush'
  | 'eraser'
  | 'imported-stamp';

export type ToolId =
  | 'pen'
  | 'eraser'
  | 'lasso-fill'
  | 'bucket'
  | 'close-fill'
  | 'scribble-flat'
  | 'unfill-sweep'
  | 'gradient'
  | 'panel-cut'
  | 'letter'
  | 'eyedropper'
  | 'hand';

export interface InputSample {
  /** Canvas pixel coordinates. */
  x: number;
  y: number;
  /** Normalized stylus pressure [0..1]. Mouse defaults to 0.55. */
  pressure: number;
  /** Stylus tilt X in degrees [-90..90]. */
  tiltX: number;
  /** Stylus tilt Y in degrees [-90..90]. */
  tiltY: number;
  /** Stylus altitude angle in radians [0..PI/2] (PI/2 = vertical). */
  altitude: number;
  /** Stylus azimuth angle in radians [0..2*PI]. */
  azimuth: number;
  /** Barrel roll in degrees [0..359] (Apple Pencil Pro when available). */
  twist: number;
  /** High-resolution timestamp in ms. */
  timestamp: number;
  pointerType: 'pen' | 'mouse' | 'touch';
}

export interface BrushPhysicsParams {
  /** Max stroke width in canvas pixels at full pressure. */
  size: number;
  /** Ratio of minimum tip width to size (Pentel hairline ~0.04). */
  minSizeRatio: number;
  /** Opacity [0..1]. */
  opacity: number;
  /** Pressure curve exponent (>1 = finer light-touch control, <1 = bolder). */
  pressureCurve: number;
  /** Spring stiffness for bristle lag [0.15..1]. Lower = silkier Pentel bend. */
  bristleSpring: number;
  /** Velocity-to-taper sensitivity [0..1]. Fast flicks snap to razor taper. */
  taperSnap: number;
  /** Dry-brush bristle split intensity [0..1] on fast/tilted strokes. */
  dryBrush: number;
  /** Number of nylon sub-filaments when dry-brushing [3..11]. */
  bristleCount: number;
  /** Paper-tooth edge micro-roughness [0..1]. */
  paperTooth: number;
  /** Ink pooling swell at slow turns and stroke stops [0..0.5]. */
  inkPool: number;
  /** Stamp spacing ratio for imported brushes [0.05..1]. */
  spacing: number;
  /** Stamp scatter ratio [0..1]. */
  scatter: number;
  /** Tilt-to-width expansion [0..1] (pencil shading & angled brush). */
  tiltExpand: number;
}

export interface BrushPreset {
  id: string;
  name: string;
  kind: BrushKind;
  subtitle: string;
  params: BrushPhysicsParams;
  /** Optional imported Procreate/Photoshop tip & grain blob ids in Dexie. */
  tipBlobId?: string;
  grainBlobId?: string;
  /** Non-removable built-in preset vs user/imported preset. */
  builtIn?: boolean;
  updatedAt?: string;
}

export type ProceduralTextureKind =
  | 'halftone-dots'
  | 'line-screen'
  | 'crosshatch'
  | 'riso-grain'
  | 'bristol-paper'
  | 'linen-weave'
  | 'image';

export interface LiveTextureConfig {
  kind: ProceduralTextureKind;
  /** Cell size / spacing in canvas pixels. */
  scale: number;
  /** Rotation angle in degrees. */
  angle: number;
  /** Fill density / dot size [0.05..0.95]. */
  density: number;
  /** Ink tint for procedural patterns. */
  color: string;
  /** Custom image texture id from `studioTextures` when kind === 'image'. */
  textureAssetId?: string;
}

export interface LiveGradientConfig {
  kind: 'linear' | 'radial';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  stops: Array<{ offset: number; color: string; opacity?: number }>;
}

export interface ComicPanelFrame {
  id: string;
  /** Normalized or canvas px rect relative to page box. */
  x: number;
  y: number;
  width: number;
  height: number;
  borderWidth: number;
  borderColor: string;
  /** Subtle hand-drawn organic ink wobble on panel borders. */
  organic?: boolean;
  /** Optional custom polygon vertices (canvas px) for diagonal panel cuts. */
  polygon?: Array<{ x: number; y: number }>;
  updatedAt?: string;
}

export type ComicBubbleKind = 'speech' | 'rect-speech' | 'thought' | 'whisper' | 'caption' | 'floating' | 'sfx';

export interface ComicSpeechBubble {
  id: string;
  kind: ComicBubbleKind;
  text: string;
  /** Optional speaker name from script. */
  speaker?: string;
  /** Optional link back to a ScriptDialogueBlock id. */
  scriptBlockId?: string;
  /** Bubble center in canvas pixels. */
  x: number;
  y: number;
  /** Bubble box size in canvas pixels. */
  width: number;
  height: number;
  /** Tail tip target in canvas pixels (absent for caption / SFX). */
  tailX?: number;
  tailY?: number;
  fontFamily: string;
  fontSize: number;
  textColor: string;
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
  updatedAt?: string;
}

export interface RawInkStroke {
  id: string;
  brushId: string;
  brushKind: BrushKind;
  color: string;
  params: BrushPhysicsParams;
  samples: InputSample[];
  clipRect?: { x: number; y: number; width: number; height: number };
  createdAt: string;
}

export type CanvasLayerKind =
  | 'raster'
  | 'group'
  | 'linked-revision'
  | 'live-texture'
  | 'live-gradient'
  | 'vector-panels'
  | 'vector-letters';

export interface TileDriveRef {
  /** Monotonic local tile revision; bumped on every edit. */
  version: number;
  /** Short content hash of tile PNG bytes so two devices detect identical vs conflicting edits. */
  contentHash: string;
  /** Hash this device edited from (enables 3-way disjoint vs same-tile conflict detection). */
  baseContentHash?: string;
  /** Immutable Drive file id (`{layerId}__{tx}_{ty}__{hash8}.png`); undefined until uploaded. */
  driveFileId?: string;
  /** Explicit empty marker so erased tiles do not resurrect on merge. */
  empty?: boolean;
  updatedAt: string;
}

export interface CanvasLayerSpec {
  id: string;
  name: string;
  kind: CanvasLayerKind;
  visible: boolean;
  opacity: number;
  blendMode: BlendModeId;
  /** Clip this layer to the alpha of the raster layer directly below it. */
  clippedToBelow: boolean;
  /** Reference layer for Smart Bucket / Close-and-Fill flatting. */
  isReference: boolean;
  /** Preserve existing alpha when painting on this layer. */
  alphaLock: boolean;
  /** Prevents accidental strokes, fills, and clears on finalized inks/flats. */
  locked?: boolean;
  /** Optional parent group layer id (`kind === 'group'`). */
  groupId?: string;
  /** For `kind === 'group'`: collapses child layers in the Layers popover. */
  collapsed?: boolean;
  /** Tints rough sketches non-photo blue on screen. */
  nonPhotoBlue?: boolean;
  /** Exclude from flattened Book Preview / Print / Web exports (e.g. Roughs). */
  skipExport?: boolean;
  /** For `linked-revision`: points to an immutable legacy PageRevision without duplicating bytes. */
  linkedRevisionId?: string;
  /** Map of `${tx}_${ty}` tile keys to immutable sync refs. */
  tileRefs?: Record<string, TileDriveRef>;
  textureConfig?: LiveTextureConfig;
  gradientConfig?: LiveGradientConfig;
  panels?: ComicPanelFrame[];
  bubbles?: ComicSpeechBubble[];
  /** Tombstones for deleted panels/bubbles on this layer (prevents resurrection on merge). */
  deletedVectorIds?: Record<string, string>;
  /** Tombstone when this layer is deleted (prevents resurrection on merge). */
  deletedAt?: string;
  updatedAt?: string;
}

export interface LyreflyCanvasDoc {
  schemaVersion: 1;
  /** Matches `PageNode.id` for comic pages, or `sketch:${seedId}` for loose sketches. */
  pageNodeId: string;
  /** Optional parent project id (absent for standalone sketches). */
  projectId?: string;
  width: number;
  height: number;
  dpi: number;
  tileSize: number;
  isSpread: boolean;
  paperColor: string;
  /** Clip new strokes inside vector panel borders at paint time. */
  clipToPanels?: boolean;
  /** Ordered bottom-to-top (index 0 is bottommost). */
  layers: CanvasLayerSpec[];
  /** Immutable composite preview metadata (separate from legacy PageRevision). */
  compositeHash?: string;
  compositeDriveFileId?: string;
  compositeUpdatedAt?: string;
  updatedAt: string;
}

export interface ViewportTransform {
  /** Pan offset in CSS pixels relative to viewport center. */
  x: number;
  y: number;
  /** Zoom scale (1 = 1 canvas px per CSS px). */
  scale: number;
  /** Canvas rotation in radians. */
  rotation: number;
  /** Non-destructive horizontal view mirror (Procreate-style symmetry check). */
  flipX?: boolean;
}

export interface FlattingOptions {
  /** Target color hex. */
  color: string;
  /** Expand fill under anti-aliased inks via centerline ascent (pixels, default 2). */
  expandPx: number;
  /** Close ink gaps up to this many pixels via trapped-ball + skeleton rays (0..28, default 4). */
  gapClosePx: number;
  /** Alpha tolerance for line-art barrier [1..255]. */
  tolerance: number;
  /** Use layers marked `isReference` as fill barriers (default true). */
  useReferenceLayers: boolean;
  /** Erase instead of fill (for Lasso Fill shadow carving). */
  eraseMode?: boolean;
  /** Drag Smart Bucket continuously across adjacent regions in one undo step. */
  continuousDragFill?: boolean;
  /** Active drag gradient shape ('linear' | 'radial', default 'linear'). */
  gradientKind?: 'linear' | 'radial';
  /** Clip newly created drag/added gradient layers to the layer below. */
  gradientClipped?: boolean;
}

export interface StudioTextureAsset {
  id: string;
  name: string;
  mimeType: string;
  width: number;
  height: number;
  driveFileId?: string;
  deletedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CharacterSwatch {
  id: string;
  label: string;
  hex: string;
}

export interface ComicCharacterPalette {
  id: string;
  name: string;
  swatches: CharacterSwatch[];
  deletedAt?: string;
  updatedAt: string;
}

export interface LyreflyBrandKit {
  /** Default lettering font family for bubbles and captions. */
  letteringFont: string;
  /** Default lettering font size in canvas px (at 300 DPI). */
  letteringFontSize: number;
  /** Default panel gutter width in canvas px. */
  panelGutterPx: number;
  /** Default panel border stroke in canvas px. */
  panelBorderPx: number;
  /** Signature series color swatches. */
  paletteColors: string[];
  /** Optional signature ink color for line art, panel borders, and lettering. */
  defaultInkColor?: string;
  /** Optional default page paper background hex (e.g. '#faf5ec' cream or '#131d22' night). */
  defaultPaperColor?: string;
  /** Optional default print preset id (e.g. 'mixam-standard-comic'). */
  defaultPrintPresetId?: string;
  /** Optional default pen name id. */
  defaultPersonaId?: string;
}

export const DEFAULT_BRAND_KIT: LyreflyBrandKit = {
  letteringFont: "'Caveat', 'Comic Neue', 'Segoe Print', sans-serif",
  letteringFontSize: 44,
  panelGutterPx: 28,
  panelBorderPx: 5,
  paletteColors: ['#171717', '#f7f6f3', '#e40071', '#00d4aa', '#ffd400', '#3b82f6'],
};

export const TILE_SIZE = 512;

export function makeTileKey(tx: number, ty: number): string {
  return `${tx}_${ty}`;
}

export function parseTileKey(key: string): { tx: number; ty: number } {
  const [a, b] = key.split('_');
  return { tx: Number(a) || 0, ty: Number(b) || 0 };
}

export function createDefaultComicLayers(): CanvasLayerSpec[] {
  return [
    {
      id: 'layer-roughs',
      name: 'Roughs',
      kind: 'raster',
      visible: true,
      opacity: 0.45,
      blendMode: 'normal',
      clippedToBelow: false,
      isReference: false,
      alphaLock: false,
      nonPhotoBlue: true,
      skipExport: true,
      tileRefs: {},
    },
    {
      id: 'layer-flats',
      name: 'Flats',
      kind: 'raster',
      visible: true,
      opacity: 1,
      blendMode: 'normal',
      clippedToBelow: false,
      isReference: false,
      alphaLock: false,
      tileRefs: {},
    },
    {
      id: 'layer-inks',
      name: 'Inks',
      kind: 'raster',
      visible: true,
      opacity: 1,
      blendMode: 'normal',
      clippedToBelow: false,
      isReference: true,
      alphaLock: false,
      tileRefs: {},
    },
    {
      id: 'layer-panels',
      name: 'Panels',
      kind: 'vector-panels',
      visible: true,
      opacity: 1,
      blendMode: 'normal',
      clippedToBelow: false,
      isReference: false,
      alphaLock: false,
      panels: [],
    },
    {
      id: 'layer-letters',
      name: 'Letters',
      kind: 'vector-letters',
      visible: true,
      opacity: 1,
      blendMode: 'normal',
      clippedToBelow: false,
      isReference: false,
      alphaLock: false,
      bubbles: [],
    },
  ];
}

export function createBlankCanvasDoc(opts: {
  pageNodeId: string;
  projectId?: string;
  width: number;
  height: number;
  dpi?: number;
  isSpread?: boolean;
  paperColor?: string;
}): LyreflyCanvasDoc {
  return {
    schemaVersion: 1,
    pageNodeId: opts.pageNodeId,
    projectId: opts.projectId,
    width: opts.width,
    height: opts.height,
    dpi: opts.dpi ?? 300,
    tileSize: TILE_SIZE,
    isSpread: Boolean(opts.isSpread),
    paperColor: opts.paperColor ?? '#ffffff',
    layers: createDefaultComicLayers(),
    updatedAt: new Date().toISOString(),
  };
}
