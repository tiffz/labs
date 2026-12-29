import { describe, expect, it } from 'vitest';
import {
  summarizeCiRuns,
  // @ts-expect-error -- plain .mjs script module, no types
} from '../../scripts/ci-health-report.mjs';

const makeRun = (
  id: number,
  event: 'push' | 'pull_request' | 'workflow_dispatch',
  headBranch: string,
  conclusion: 'success' | 'failure' | 'cancelled',
  minutes = 8,
) => ({
  databaseId: id,
  event,
  headBranch,
  status: 'completed',
  conclusion,
  createdAt: '2026-12-28T00:00:00Z',
  updatedAt: new Date(Date.parse('2026-12-28T00:00:00Z') + minutes * 60_000).toISOString(),
});

describe('summarizeCiRuns', () => {
  it('separates main branch stability from PR iterations and excludes cancelled runs', () => {
    const runs = [
      makeRun(1, 'push', 'main', 'success', 10),
      makeRun(2, 'push', 'main', 'success', 8),
      makeRun(3, 'workflow_dispatch', 'main', 'success', 6),
      makeRun(4, 'push', 'main', 'cancelled', 2),
      makeRun(5, 'pull_request', 'feat/ui', 'failure', 9),
      makeRun(6, 'pull_request', 'feat/ui', 'success', 9),
    ];

    const summary = summarizeCiRuns(runs);
    expect(summary.cancelled).toHaveLength(1);
    expect(summary.actionable).toHaveLength(5);
    expect(summary.main).toMatchObject({ total: 3, success: 3, failure: 0, label: '100.0%' });
    expect(summary.pullRequests).toMatchObject({ total: 2, success: 1, failure: 1, label: '50.0%' });
    expect(summary.overall).toMatchObject({ total: 5, success: 4, failure: 1, label: '80.0%' });
  });
});
