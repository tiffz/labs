import { mergeLyreflySyncPayload } from '../lyrefly/drive/lyreflyDriveMerge';
import { mergeLyreflyIdentities } from '../lyrefly/drive/lyreflyIdentitiesMerge';
import {
  mergeLyreflyArchive,
  mergeLyreflyPageNode,
  mergeLyreflyPageRevision,
  mergeLyreflyProjectFields,
  mergeLyreflyScriptDocument,
  mergeLyreflyVisualDevAsset,
} from '../lyrefly/drive/lyreflyPackageFieldMerge';
import type {
  ComicArchiveBinder,
  ComicProject,
  ComicProjectSummary,
  LyreflyAccount,
  LyreflyPersona,
  LyreflySeries,
  PageNode,
  PageRevision,
  PublishLogEntry,
  ScriptDocument,
  VisualDevAsset,
} from '../lyrefly/types';
import {
  FIXED,
  type Reasons,
  f,
  req,
  type Table,
  table,
  KEPT,
  UNION,
  thisDevice,
  STUCK,
  STAGE_DONE,
  DRIVE_ID,
  TIE,
  iso,
  stamp,
  T0,
} from './mergeLawKit';

const modules = { milestones: false, visualDev: false, script: false, layout: false, archive: false };
const summary: ComicProjectSummary = { id: 'p', title: 'T', status: 'wip', updatedAt: T0 };
const project: ComicProject = {
  ...summary,
  modules,
  milestones: [],
  layoutOrder: [],
  scriptDocumentId: 'd',
  snapshotIds: [],
  createdAt: T0,
};
const pageNode: PageNode = {
  id: 'n',
  projectId: 'p',
  isSpread: false,
  activeRevisionId: null,
  revisionIds: [],
  createdAt: T0,
  updatedAt: T0,
};
const revision: PageRevision = {
  id: 'r',
  pageNodeId: 'n',
  label: 'L',
  stage: 'inks',
  fileName: 'a.png',
  mimeType: 'image/png',
  width: 1,
  height: 1,
  importedAt: T0,
  createdAt: T0,
};
const asset: VisualDevAsset = { id: 'v', projectId: 'p', kind: 'note', title: 'T', tags: [], createdAt: T0, updatedAt: T0 };
const script: ScriptDocument = { id: 'd', projectId: 'p', markdown: 'x', blocks: [], pacingWarnings: [], updatedAt: T0 };
const binder: ComicArchiveBinder = { id: 'a', projectId: 'p', publishLog: [], pressEntries: [], salesLedger: [] };
const logRow: PublishLogEntry = { id: 'e', platform: 'X', publishedAt: '2026-01-01', updatedAt: T0 };
const milestone = (complete: boolean, label: string) => [{ id: 'brainstorm', complete, label }];
const packageFiles = ['lyrefly/drive/lyreflyPackageFieldMerge.ts'];

const SAME_FILE = 'Page art never changes once saved, so a larger size is a better reading of the same file.';
const UNSET: Reasons = { delete: 'Unset means never chosen. A deliberate "none" is [] or null, and it does win.' };

export const LYREFLY: Table[] = [
  table<ComicProject>({
    name: 'Lyrefly comic',
    covers: packageFiles,
    base: project,
    at: stamp,
    merge: mergeLyreflyProjectFields,
    tie: TIE,
    fields: {
      id: 'row key',
      createdAt: FIXED,
      updatedAt: 'the clock',
      pageCount: 'derived from the merged layout',
      layoutOrder: 'merged from layout.json, not here',
      title: req('a', 'b'),
      status: req('wip', 'archived'),
      subtitle: f('a', 'b', KEPT),
      coverRef: f({ kind: 'cover', key: 'a' }, { kind: 'cover', key: 'b' }, STUCK),
      modules: req({ ...modules, script: true }, { ...modules, script: false }, { newer: 'A module turned on anywhere stays on.' }),
      milestones: f(milestone(false, 'a'), milestone(true, 'b'), {
        order: 'No screen edits these, so two devices never hold rival copies.',
        newer: 'No screen edits these, so two devices never hold rival copies.',
        ...KEPT,
      }, { empty: { value: [] } }),
      scriptDocumentId: req('a', 'b'),
      snapshotIds: f(['a'], ['b'], UNION, { empty: { value: [] } }),
      artVersionIds: f(['a'], ['b'], UNION),
      finalArtVersionId: f('a', 'b', STUCK),
      archiveId: f('a', 'b', thisDevice('Each device keeps its own binder id; the rows inside merge.')),
      brainstormHtml: f('a', 'b', KEPT),
      stageCompletion: f({ script: true }, { script: false }, STAGE_DONE),
      publicSnapshotDriveFileId: f('a', 'b', DRIVE_ID),
      distributionPdfDriveFileId: f('a', 'b', DRIVE_ID),
      projectFolderId: f('a', 'b', DRIVE_ID),
      printSpec: f({ dpi: 300 }, { dpi: 600 }, STUCK),
      colorPalette: f({ name: 'a' }, { name: 'b' }, STUCK),
      developingAt: f(iso(1), iso(2)),
      mergedIntoId: f('a', 'b'),
      sources: f([{ songId: 'a' }], [{ songId: 'b' }]),
      pipelineStatus: f('ready_to_draw', 'complete', STUCK),
      priorityRank: f(1, 2, STUCK),
      personaIds: f(['a'], ['b'], UNSET),
      seriesId: f('a', 'b', UNSET),
      importKey: f('a', 'b', thisDevice('Set once, by the import.')),
    },
  }),
  table<ComicProjectSummary>({
    name: 'Lyrefly gallery card',
    covers: ['lyrefly/drive/lyreflyDriveMerge.ts'],
    base: summary,
    at: stamp,
    merge: (a, b) => mergeLyreflySyncPayload({ projects: [a] }, { projects: [b] }).payload.projects[0],
    tie: TIE,
    fields: {
      id: 'row key',
      updatedAt: 'the clock',
      title: req('a', 'b', { order: STUCK.order, newer: STUCK.newer }),
      status: req('wip', 'archived', { newer: 'BUG: the further status wins, so a comic taken out of the archive goes back in.' }),
      subtitle: f('a', 'b', STUCK),
      coverRef: f({ kind: 'cover', key: 'a' }, { kind: 'cover', key: 'b' }, STUCK),
      pageCount: f(1, 2, { newer: 'The larger count wins here; the comic itself sets the real one.', ...KEPT }),
      projectFolderId: f('a', 'b', DRIVE_ID),
    },
    deletes: [
      {
        what: 'a comic',
        comesBack: (deletedOnLocal) => {
          const [local, remote] = deletedOnLocal ? [[], [summary]] : [[summary], []];
          return (
            mergeLyreflySyncPayload({ projects: local }, { projects: remote }, { tombstoneProjectIds: new Set(['p']) }).payload
              .projects.length > 0
          );
        },
      },
    ],
  }),
  table<PageNode>({
    name: 'Lyrefly page',
    covers: packageFiles,
    base: pageNode,
    at: stamp,
    merge: mergeLyreflyPageNode,
    tie: TIE,
    fields: {
      id: 'row key',
      projectId: FIXED,
      createdAt: FIXED,
      updatedAt: 'the clock',
      displayName: f('a', 'b', KEPT),
      scriptPageSectionId: f('a', 'b', STUCK),
      isSpread: req(true, false),
      activeRevisionId: f('a', 'b', KEPT, { empty: { value: null } }),
      revisionIds: f(['a'], ['b'], UNION, { empty: { value: [] } }),
    },
  }),
  table<PageRevision>({
    name: 'Lyrefly page art',
    covers: packageFiles,
    base: revision,
    at: (row, clock) => ({ ...row, createdAt: iso(clock) }),
    merge: mergeLyreflyPageRevision,
    tie: TIE,
    fields: {
      id: 'row key',
      pageNodeId: FIXED,
      createdAt: 'the clock',
      importedAt: FIXED,
      label: req('a', 'b'),
      stage: req('inks', 'final'),
      fileName: req('a', 'b'),
      mimeType: req('a', 'b'),
      width: req(1, 2, { newer: SAME_FILE }),
      height: req(1, 2, { newer: SAME_FILE }),
      byteSize: f(1, 2, { newer: SAME_FILE, ...KEPT }),
      driveFileId: f('a', 'b', DRIVE_ID),
    },
  }),
  table<VisualDevAsset>({
    name: 'Lyrefly visual development',
    covers: packageFiles,
    base: asset,
    at: stamp,
    merge: mergeLyreflyVisualDevAsset,
    tie: TIE,
    fields: {
      id: 'row key',
      projectId: FIXED,
      createdAt: FIXED,
      updatedAt: 'the clock',
      kind: req('note', 'link'),
      title: req('a', 'b'),
      caption: f('a', 'b', KEPT),
      tags: f(['a'], ['b'], UNION, { empty: { value: [] } }),
      fileName: f('a', 'b', DRIVE_ID),
      mimeType: f('a', 'b', DRIVE_ID),
      driveFileId: f('a', 'b', DRIVE_ID),
      url: f('a', 'b', KEPT),
      markdown: f('a', 'b', KEPT),
    },
  }),
  table<ScriptDocument>({
    name: 'Lyrefly script',
    covers: packageFiles,
    base: script,
    at: stamp,
    merge: mergeLyreflyScriptDocument,
    tie: TIE,
    fields: {
      id: 'row key',
      projectId: FIXED,
      updatedAt: 'the clock',
      markdown: f('a', 'b', KEPT, { empty: { value: '' } }),
      blocks: req([{ id: 'a' }], [{ id: 'b' }]),
      pacingWarnings: req(['a'], ['b']),
    },
  }),
  table<PublishLogEntry>({
    name: 'Lyrefly publish log row',
    covers: packageFiles,
    base: logRow,
    at: (row, clock) => ({ ...row, updatedAt: iso(clock) }),
    merge: (a, b) =>
      mergeLyreflyArchive({ ...binder, publishLog: [a] }, { ...binder, publishLog: [b] }).archive.publishLog[0],
    tie: TIE,
    fields: {
      id: 'row key',
      updatedAt: 'the clock',
      platform: req('a', 'b'),
      publishedAt: req('2026-01-01', '2026-01-02'),
      url: f('a', 'b'),
      notes: f('a', 'b'),
    },
    deletes: [
      {
        what: 'a publish log row',
        comesBack: (deletedOnLocal) => {
          const kept = { ...binder, publishLog: [logRow] };
          const gone = { ...binder, deletedRowIds: { e: iso(5) } };
          const merged = deletedOnLocal ? mergeLyreflyArchive(gone, kept) : mergeLyreflyArchive(kept, gone);
          return merged.archive.publishLog.length > 0;
        },
      },
    ],
  }),
  table<LyreflyPersona>({
    name: 'Lyrefly pen name',
    covers: ['lyrefly/drive/lyreflyIdentitiesMerge.ts'],
    base: { id: 'i', name: 'N', updatedAt: T0 },
    at: stamp,
    merge: (a, b) =>
      mergeLyreflyIdentities({ personas: [a], series: [], accounts: [] }, { personas: [b], series: [], accounts: [] })
        .personas[0],
    tie: TIE,
    fields: { id: 'row key', updatedAt: 'the clock', name: req('a', 'b'), retiredAt: f(iso(1), iso(2)) },
  }),
  table<LyreflySeries>({
    name: 'Lyrefly series',
    covers: ['lyrefly/drive/lyreflyIdentitiesMerge.ts'],
    base: { id: 'i', title: 'T', updatedAt: T0 },
    at: stamp,
    merge: (a, b) =>
      mergeLyreflyIdentities({ personas: [], series: [a], accounts: [] }, { personas: [], series: [b], accounts: [] }).series[0],
    tie: TIE,
    fields: { id: 'row key', updatedAt: 'the clock', title: req('a', 'b'), retiredAt: f(iso(1), iso(2)) },
  }),
  table<LyreflyAccount>({
    name: 'Lyrefly account',
    covers: ['lyrefly/drive/lyreflyIdentitiesMerge.ts'],
    base: { id: 'i', platform: 'X', handle: 'h', url: 'u', owner: { kind: 'persona', id: 'o' }, updatedAt: T0 },
    at: stamp,
    merge: (a, b) =>
      mergeLyreflyIdentities({ personas: [], series: [], accounts: [a] }, { personas: [], series: [], accounts: [b] })
        .accounts[0],
    tie: TIE,
    fields: {
      id: 'row key',
      updatedAt: 'the clock',
      platform: req('a', 'b'),
      handle: req('a', 'b'),
      url: req('a', 'b'),
      owner: req({ kind: 'persona', id: 'a' }, { kind: 'series', id: 'b' }),
      retiredAt: f(iso(1), iso(2)),
    },
  }),
];
