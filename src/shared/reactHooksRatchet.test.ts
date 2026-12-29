import { describe, expect, it } from 'vitest';
import {
  findReactHooksRegressions,
  summarizeByFile,
  tightenBaseline,
  // @ts-expect-error -- plain .mjs script module, no types
} from '../../scripts/check-react-hooks-ratchet.mjs';

describe('react-hooks per-file × per-rule ratchet', () => {
  const rules = ['react-hooks/refs', 'react-hooks/set-state-in-render'];
  const baseline = summarizeByFile(
    {
      'src/a/Alpha.tsx': { 'react-hooks/refs': 5 },
      'src/b/Beta.tsx': { 'react-hooks/refs': 5 },
    },
    rules,
  );

  it('catches a regression on a 0-count rule even when overall total dropped', () => {
    const current = summarizeByFile(
      {
        'src/a/Alpha.tsx': { 'react-hooks/refs': 3, 'react-hooks/set-state-in-render': 1 },
        'src/b/Beta.tsx': { 'react-hooks/refs': 2 },
      },
      rules,
    );
    expect(findReactHooksRegressions(current, baseline, rules)).toEqual([
      'src/a/Alpha.tsx (react-hooks/set-state-in-render): 1 (was 0)',
    ]);
  });

  it('catches debt migrating into a clean file even when overall rule total dropped', () => {
    const current = summarizeByFile(
      {
        'src/a/Alpha.tsx': { 'react-hooks/refs': 2 },
        'src/b/Beta.tsx': { 'react-hooks/refs': 2 },
        'src/c/Gamma.tsx': { 'react-hooks/refs': 1 },
      },
      rules,
    );
    expect(findReactHooksRegressions(current, baseline, rules)).toEqual([
      'src/c/Gamma.tsx (react-hooks/refs): 1 (was 0)',
    ]);
  });

  it('enforces per-file bounds in --changed mode without requiring full-repo totals', () => {
    const okChanged = summarizeByFile({ 'src/a/Alpha.tsx': { 'react-hooks/refs': 5 } }, rules);
    expect(findReactHooksRegressions(okChanged, baseline, rules, { changedOnly: true })).toEqual([]);

    const badChanged = summarizeByFile({ 'src/c/Gamma.tsx': { 'react-hooks/refs': 1 } }, rules);
    expect(findReactHooksRegressions(badChanged, baseline, rules, { changedOnly: true })).toEqual([
      'src/c/Gamma.tsx (react-hooks/refs): 1 (was 0)',
    ]);
  });

  it('passes when every file and rule stays at or below its baseline', () => {
    const current = summarizeByFile(
      {
        'src/a/Alpha.tsx': { 'react-hooks/refs': 4 },
        'src/b/Beta.tsx': { 'react-hooks/refs': 4 },
      },
      rules,
    );
    expect(findReactHooksRegressions(current, baseline, rules)).toEqual([]);
  });

  it('tightens per file and rule monotonically and drops zeroed files', () => {
    const current = summarizeByFile(
      {
        'src/a/Alpha.tsx': { 'react-hooks/refs': 3, 'react-hooks/set-state-in-render': 1 },
        'src/c/Gamma.tsx': { 'react-hooks/refs': 2 },
      },
      rules,
    );
    expect(tightenBaseline(current, baseline, rules)).toEqual({
      total: 3,
      byRule: {
        'react-hooks/refs': 3,
        'react-hooks/set-state-in-render': 0,
      },
      byFile: {
        'src/a/Alpha.tsx': { 'react-hooks/refs': 3 },
      },
    });
  });
});

