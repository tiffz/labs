import type { ClockedField } from '../../shared/drive/fieldEditClocks';
import type { ComicProject, ComicProjectSummary } from './index';

/** Settings with a clock of their own that the gallery card carries. */
export const LYREFLY_CARD_CLOCKED_FIELDS: readonly ClockedField<ComicProjectSummary>[] = [
  { field: 'title' },
  { field: 'subtitle' },
  { field: 'status' },
  { field: 'coverRef' },
];

/** The ones only the comic's own package carries. */
export const LYREFLY_PACKAGE_CLOCKED_FIELDS: readonly ClockedField<ComicProject>[] = [
  { field: 'finalArtVersionId' },
  { field: 'printSpec' },
  { field: 'colorPalette' },
  { field: 'priorityRank' },
];

export const LYREFLY_CLOCKED_FIELDS: readonly ClockedField<ComicProject>[] = [
  ...LYREFLY_CARD_CLOCKED_FIELDS,
  ...LYREFLY_PACKAGE_CLOCKED_FIELDS,
];
