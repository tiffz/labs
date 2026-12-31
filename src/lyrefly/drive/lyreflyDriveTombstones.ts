import { createLabsTombstoneStore } from '../../shared/drive/labsPortfolioDriveTombstones';

/** Comics deleted on any device. */
export const removedLyreflyProjects = createLabsTombstoneStore({
  storageKey: 'lyrefly_drive_project_tombstones_v1',
  driveList: 'deletedProjectIds',
  idKey: 'id',
  max: 500,
});
