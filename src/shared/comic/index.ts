export type {
  PanelLayoutPresetId,
  PanelRect,
  PanelLayoutSpec,
  PanelFillKind,
  PanelFillSpec,
  PanelCompositionId,
  PanelTextKind,
  PanelTextOverlay,
  PanelCharacterId,
  ComicCastMember,
  CharacterArrangementId,
  PanelDialogueBlock,
  PanelCaptionBlock,
  PanelSfxBlock,
  PanelTextBlock,
  SfxLoudness,
  PanelShapeId,
  PanelBleedMode,
  PanelClipPoint,
  PanelBackgroundImage,
  PageMockupSpec,
  ComicBoardDocument,
} from './types';
export {
  SFX_LOUDNESS_LEVELS,
} from './types';
export {
  arrangementsForSpeakerCount,
  defaultArrangementForCount,
  markerPlacementFromArrangement,
  type ArrangementDef,
  type ArrangementSlot,
  type MarkerPlacement,
} from './characterArrangements';
export {
  createDefaultCast,
  defaultFillForPanel,
  resolvePanelSpeakerIds,
  resolvePanelArrangement,
  normalizeDialogueBlocks,
  slotForSpeakerIndex,
} from './comicCast';
export {
  adaptBlocksToPanelBudget,
  maxDialogueBlocksForPanel,
} from './speechBubbleSlotLayout';
export {
  generateLayoutsForPanelCount,
  defaultGeneratedLayout,
  type GeneratedPanelLayout,
  type LayoutHeuristicId,
  type LayoutGenerateOptions,
} from './layoutGenerate';
export {
  panelPixelBounds,
} from './panelClipPath';
export { layoutPanelTextBlocks } from './speechBubbleLayout';
export type { LayoutViolation, LayoutViolationCode } from './panelTextLayoutInvariants';
export { type StickPoseId } from './stickFigures';
export { PanelMockupSvg } from './PanelMockupSvg';
export { MockupFitCanvas, type MockupFitCanvasProps } from './MockupFitCanvas';
