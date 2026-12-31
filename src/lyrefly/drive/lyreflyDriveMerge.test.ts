import { describe, expect, it } from 'vitest';

import { applyLyreflyConflictChoices, mergeLyreflySyncPayload } from './lyreflyDriveMerge';

describe('mergeLyreflySyncPayload', () => {
  it('unions local and remote projects', () => {
    const local = {
      projects: [
        { id: 'a', title: 'Local', status: 'draft' as const, updatedAt: '2026-01-01T00:00:00.000Z' },
      ],
    };
    const remote = {
      projects: [
        { id: 'b', title: 'Remote', status: 'wip' as const, updatedAt: '2026-01-02T00:00:00.000Z' },
      ],
    };
    const { payload } = mergeLyreflySyncPayload(local, remote);
    expect(payload.projects.map((p) => p.id).sort()).toEqual(['a', 'b']);
  });

  it('filters tombstoned project ids', () => {
    const local = {
      projects: [
        { id: 'a', title: 'Local', status: 'draft' as const, updatedAt: '2026-01-01T00:00:00.000Z' },
        { id: 'b', title: 'Gone', status: 'draft' as const, updatedAt: '2026-01-01T00:00:00.000Z' },
      ],
    };
    const remote = {
      projects: [
        { id: 'b', title: 'Remote', status: 'wip' as const, updatedAt: '2026-01-02T00:00:00.000Z' },
      ],
    };
    const { payload } = mergeLyreflySyncPayload(local, remote, {
      tombstoneProjectIds: new Set(['b']),
    });
    expect(payload.projects.map((p) => p.id)).toEqual(['a']);
  });

  const early = '2026-01-01T00:00:00.000Z';
  const late = '2026-01-02T00:00:00.000Z';
  const row = (title: string, updatedAt: string, subtitle?: string) => ({
    id: 'a',
    title,
    subtitle,
    status: 'wip' as const,
    updatedAt,
  });

  // Written out from the merge as it stood before picks were honoured. No unsent-edit flag exists:
  // the merge sees only the two rows, so a row with unsent edits is one with a newer clock here.
  it.each([
    ['this device is newer (unsent edit)', row('Here', late), row('Drive', early), 'Here', undefined, late],
    ['Drive is newer (nothing unsent here)', row('Here', early), row('Drive', late), 'Here', undefined, late],
    ['the clocks are equal', row('Here', early), row('Drive', early), 'Here', undefined, early],
    ['both changed title and subtitle, Drive newer', row('Here', early, 'h'), row('Drive', late, 'd'), 'Here', 'h', late],
    ['both changed title and subtitle, here newer', row('Here', late, 'h'), row('Drive', early, 'd'), 'Here', 'h', late],
    ['only Drive has a subtitle', row('Here', late), row('Drive', early, 'd'), 'Here', 'd', late],
    ['the title here is blank', row(' ', late), row('Drive', early), 'Drive', undefined, late],
    ['the title on Drive is blank', row('Here', early), row(' ', late), 'Here', undefined, late],
  ])('with no pick, %s', (_case, local, remote, title, subtitle, updatedAt) => {
    const expected = { title, subtitle, updatedAt };
    const [here, drive] = [{ projects: [local] }, { projects: [remote] }];
    const shown = ({ payload }: ReturnType<typeof mergeLyreflySyncPayload>) => {
      const p = payload.projects[0]!;
      return { title: p.title, subtitle: p.subtitle, updatedAt: p.updatedAt };
    };
    expect(shown(mergeLyreflySyncPayload(here, drive))).toEqual(expected);
    expect(shown(applyLyreflyConflictChoices(here, drive, new Map()))).toEqual(expected);
  });
});
