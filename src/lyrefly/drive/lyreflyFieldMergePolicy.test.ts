import { describe, expect, it } from 'vitest';
import {
  filledText,
  localThenRemote,
  lww,
  mergeLyreflyRowByPolicy,
  preferredThenOther,
  preferredUnlessUnset,
  type LyreflyFieldMergePolicy,
} from './lyreflyFieldMergePolicy';

type Row = { id: string; note?: string; seriesId?: string | null };

describe('LyreflyFieldMergePolicy', () => {
  it('does not compile without a resolver for every key, optional keys included', () => {
    // @ts-expect-error — `note` and `seriesId` are optional on Row but still need a resolver.
    const missingOptional: LyreflyFieldMergePolicy<Row> = { id: lww };
    expect(missingOptional).toBeDefined();
  });

  it('runs every resolver and omits keys that resolve to undefined', () => {
    const policy = {
      id: lww,
      note: filledText,
      seriesId: preferredUnlessUnset,
    } satisfies LyreflyFieldMergePolicy<Row>;
    const blankNote: Row = { id: 'r', note: '<p></p>' };
    const filled: Row = { id: 'r', note: 'kept', seriesId: 's1' };
    const bare: Row = { id: 'r' };
    expect(mergeLyreflyRowByPolicy(policy, blankNote, filled, { preferLocal: true })).toStrictEqual({
      id: 'r',
      note: 'kept',
      seriesId: 's1',
    });
    expect(mergeLyreflyRowByPolicy(policy, bare, bare, { preferLocal: true })).toStrictEqual({ id: 'r' });
  });

  it("keeps a field this build does not know from the preferred side (a newer build's field survives an older tab)", () => {
    const policy = { id: lww, note: filledText, seriesId: lww } satisfies LyreflyFieldMergePolicy<Row>;
    const fromNewerBuild = { id: 'r', note: 'n', futureField: 'kept' } as Row;
    const older: Row = { id: 'r', note: 'n' };
    const merged = mergeLyreflyRowByPolicy(policy, older, fromNewerBuild, { preferLocal: false });
    expect(merged).toStrictEqual({ id: 'r', note: 'n', futureField: 'kept' });
  });

  it('lets a deliberate null or [] on the preferred side win only under preferredUnlessUnset', () => {
    const ctx = { preferLocal: true };
    expect(preferredUnlessUnset<string | null | undefined>(null, 's1', ctx)).toBeNull();
    expect(preferredUnlessUnset<string[] | undefined>([], ['p'], ctx)).toEqual([]);
    expect(preferredUnlessUnset<string | undefined>(undefined, 's1', ctx)).toBe('s1');
    expect(preferredThenOther<string | null>(null, 's1', ctx)).toBe('s1');
    expect(localThenRemote<string | undefined>(undefined, 'remote')).toBe('remote');
  });
});
