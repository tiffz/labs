import Dexie, { type EntityTable } from 'dexie';

import type {
  ComicArchiveBinder,
  ComicArtVersion,
  ComicCharacter,
  ComicMacroSnapshot,
  ComicProject,
  LyreflyAccount,
  LyreflyCollection,
  LyreflyCollectionMember,
  LyreflyCollectionPiece,
  LyreflyDirtySyncRow,
  LyreflyPersona,
  LyreflySeries,
  PageMockup,
  PageNode,
  PageReference,
  PageRevision,
  ScriptDocument,
  SketchbookSeed,
  VisualDevAsset,
} from '../types';
import type {
  BrushPreset,
  LyreflyCanvasDoc,
  RawInkStroke,
  StudioTextureAsset,
} from '../studio/types';
import { lyreflyDirtySyncRowKey } from '../types';

export type LyreflyRevisionBlob = {
  revisionId: string;
  blob: Blob;
};

export type LyreflyVisualDevBlob = {
  assetId: string;
  blob: Blob;
};

export type LyreflySketchbookBlob = {
  seedId: string;
  blob: Blob;
};

/** 512x512 PNG tile stored as ArrayBuffer (avoids WebKit IndexedDB Blob FD crashes). */
export type LyreflyCanvasTileBlob = {
  /** `${pageNodeId}:${layerId}:${tileKey}` */
  id: string;
  pageNodeId: string;
  layerId: string;
  tileKey: string;
  projectId?: string;
  version: number;
  contentHash: string;
  bytes: ArrayBuffer;
  mimeType: string;
  dirty: 0 | 1;
  lastAccessedAt: string;
};

/** Flattened page composite stored separately from immutable legacy PageRevision blobs. */
export type LyreflyCanvasCompositeBlob = {
  pageNodeId: string;
  projectId?: string;
  contentHash: string;
  bytes: ArrayBuffer;
  mimeType: string;
  driveFileId?: string;
  updatedAt: string;
};

export type LyreflyCanvasStrokeLog = {
  /** `${pageNodeId}:${layerId}` */
  id: string;
  pageNodeId: string;
  layerId: string;
  projectId?: string;
  strokes: RawInkStroke[];
  updatedAt: string;
};

export type LyreflyStudioBinaryAsset = {
  id: string;
  bytes: ArrayBuffer;
  mimeType: string;
  updatedAt: string;
};

export class LyreflyDb extends Dexie {
  projects!: EntityTable<ComicProject, 'id'>;
  pageNodes!: EntityTable<PageNode, 'id'>;
  pageRevisions!: EntityTable<PageRevision, 'id'>;
  revisionBlobs!: EntityTable<LyreflyRevisionBlob, 'revisionId'>;
  visualDevAssets!: EntityTable<VisualDevAsset, 'id'>;
  visualDevBlobs!: EntityTable<LyreflyVisualDevBlob, 'assetId'>;
  scriptDocuments!: EntityTable<ScriptDocument, 'id'>;
  snapshots!: EntityTable<ComicMacroSnapshot, 'id'>;
  artVersions!: EntityTable<ComicArtVersion, 'id'>;
  archives!: EntityTable<ComicArchiveBinder, 'id'>;
  dirtySync!: EntityTable<LyreflyDirtySyncRow, 'id'>;
  sketchbookSeeds!: EntityTable<SketchbookSeed, 'id'>;
  comicCharacters!: EntityTable<ComicCharacter, 'id'>;
  pageReferences!: EntityTable<PageReference, 'id'>;
  pageMockups!: EntityTable<PageMockup, 'id'>;
  sketchbookBlobs!: EntityTable<LyreflySketchbookBlob, 'seedId'>;
  personas!: EntityTable<LyreflyPersona, 'id'>;
  series!: EntityTable<LyreflySeries, 'id'>;
  accounts!: EntityTable<LyreflyAccount, 'id'>;
  collections!: EntityTable<LyreflyCollection, 'id'>;
  collectionPieces!: EntityTable<LyreflyCollectionPiece, 'id'>;
  collectionMembers!: EntityTable<LyreflyCollectionMember, 'id'>;
  pieceThumbs!: EntityTable<{ driveFileId: string; blob: Blob }, 'driveFileId'>;
  pageCanvasDocs!: EntityTable<LyreflyCanvasDoc, 'pageNodeId'>;
  canvasTileBlobs!: EntityTable<LyreflyCanvasTileBlob, 'id'>;
  canvasCompositeBlobs!: EntityTable<LyreflyCanvasCompositeBlob, 'pageNodeId'>;
  canvasStrokeLogs!: EntityTable<LyreflyCanvasStrokeLog, 'id'>;
  studioTextures!: EntityTable<StudioTextureAsset, 'id'>;
  studioTextureBlobs!: EntityTable<LyreflyStudioBinaryAsset, 'id'>;
  studioBrushes!: EntityTable<BrushPreset, 'id'>;
  studioBrushBlobs!: EntityTable<LyreflyStudioBinaryAsset, 'id'>;

  constructor() {
    super('lyrefly');
    this.version(1).stores({
      projects: 'id, status, updatedAt',
      pageNodes: 'id, projectId',
      pageRevisions: 'id, pageNodeId',
      revisionBlobs: 'revisionId',
      visualDevAssets: 'id, projectId',
      visualDevBlobs: 'assetId',
      scriptDocuments: 'id, projectId',
      snapshots: 'id, projectId',
      archives: 'id, projectId',
      dirtySync: 'id, kind, projectId, updatedAt',
    });
    this.version(2).stores({
      projects: 'id, status, updatedAt',
      pageNodes: 'id, projectId',
      pageRevisions: 'id, pageNodeId',
      revisionBlobs: 'revisionId',
      visualDevAssets: 'id, projectId',
      visualDevBlobs: 'assetId',
      scriptDocuments: 'id, projectId',
      snapshots: 'id, projectId',
      artVersions: 'id, projectId',
      archives: 'id, projectId',
      dirtySync: 'id, kind, projectId, updatedAt',
    });
    this.version(3).stores({
      projects: 'id, status, updatedAt, pipelineStatus, priorityRank',
      pageNodes: 'id, projectId',
      pageRevisions: 'id, pageNodeId',
      revisionBlobs: 'revisionId',
      visualDevAssets: 'id, projectId',
      visualDevBlobs: 'assetId',
      scriptDocuments: 'id, projectId',
      snapshots: 'id, projectId',
      artVersions: 'id, projectId',
      archives: 'id, projectId',
      dirtySync: 'id, kind, projectId, updatedAt',
      sketchbookSeeds: 'id, status, sortOrder, updatedAt',
      comicCharacters: 'id, projectId, name',
      pageReferences: 'id, projectId, scriptPageKey',
      pageMockups: 'id, projectId, scriptPageKey',
    });
    this.version(4).stores({
      projects: 'id, status, updatedAt, pipelineStatus, priorityRank',
      pageNodes: 'id, projectId',
      pageRevisions: 'id, pageNodeId',
      revisionBlobs: 'revisionId',
      visualDevAssets: 'id, projectId',
      visualDevBlobs: 'assetId',
      scriptDocuments: 'id, projectId',
      snapshots: 'id, projectId',
      artVersions: 'id, projectId',
      archives: 'id, projectId',
      dirtySync: 'id, kind, projectId, updatedAt',
      sketchbookSeeds: 'id, status, sortOrder, updatedAt',
      sketchbookBlobs: 'seedId',
      comicCharacters: 'id, projectId, name',
      pageReferences: 'id, projectId, scriptPageKey',
      pageMockups: 'id, projectId, scriptPageKey',
    });
    this.version(5).stores({
      personas: 'id',
      series: 'id',
      accounts: 'id',
    });
    this.version(6).stores({
      collections: 'id',
      collectionPieces: 'id, collectionId',
      /** Thumbnail cache, keyed by Drive file id. Never synced: any device can refetch it. */
      pieceThumbs: 'driveFileId',
    });
    this.version(7).stores({
      collectionMembers: 'id, collectionId, refId',
    });
    this.version(8).stores({
      pageCanvasDocs: 'pageNodeId, projectId, updatedAt',
      canvasTileBlobs: 'id, pageNodeId, [pageNodeId+layerId], projectId, dirty, lastAccessedAt',
      canvasCompositeBlobs: 'pageNodeId, projectId',
      canvasStrokeLogs: 'id, pageNodeId, projectId',
      studioTextures: 'id, updatedAt',
      studioTextureBlobs: 'id',
      studioBrushes: 'id, updatedAt',
      studioBrushBlobs: 'id',
    });
  }
}

export const lyreflyDb = new LyreflyDb();

export async function markLyreflyDirtyRow(
  kind: LyreflyDirtySyncRow['kind'],
  rowId: string,
  action: LyreflyDirtySyncRow['action'],
  projectId?: string,
): Promise<void> {
  await lyreflyDb.dirtySync.put({
    id: lyreflyDirtySyncRowKey(kind, rowId),
    kind,
    rowId,
    action,
    projectId,
    updatedAt: new Date().toISOString(),
  });
}

export async function clearLyreflyDirtyRow(
  kind: LyreflyDirtySyncRow['kind'],
  rowId: string,
): Promise<void> {
  await lyreflyDb.dirtySync.delete(lyreflyDirtySyncRowKey(kind, rowId));
}

export async function listLyreflyDirtyRows(): Promise<LyreflyDirtySyncRow[]> {
  return lyreflyDb.dirtySync.toArray();
}
