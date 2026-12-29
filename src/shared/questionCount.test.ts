import { describe, expect, it } from 'vitest';
import {
  closingQuestion,
  formatReport,
  isFromTiff,
  kindOf,
  questionsIn,
  // @ts-expect-error -- plain .mjs script module, no types
} from '../../scripts/questionCount.mjs';

const claude = (text: string, at = '2026-12-28T10:00:00Z') => ({
  type: 'assistant',
  timestamp: at,
  message: { content: [{ type: 'text', text }] },
});
const user = (content: unknown, extra = {}) => ({
  type: 'user',
  message: { content },
  ...extra,
});

describe('questionCount', () => {
  it('finds a question only on the last line', () => {
    expect(closingQuestion('Done.\n\n**Want me to merge it?**')).toBe(
      '**Want me to merge it?'
    );
    expect(
      closingQuestion('Why did it fail?\nThe font was missing.')
    ).toBeNull();
  });

  it.each([
    ['Want me to merge PR 374 once its checks are green?', 'merge'],
    ['Want me to turn on Auto-fix for tiffz/labs#366?', 'merge'],
    ['Want me to start that trial now, including merging to `main`?', 'merge'],
    ['Want me to add the credits page and ship it?', 'merge'],
    ['Can I replace the two comparison screenshots and merge?', 'screenshot'],
    ['Should I fix the disappearing notes next?', 'fix'],
    ['Which bed feels cozy to you: A, B or neither?', 'other'],
  ])('sorts %s', (question, kind) => {
    expect(kindOf(question)).toBe(kind);
  });

  it('knows Tiff from everything else that arrives as a user message', () => {
    expect(isFromTiff(user('Merge it'))).toBe(true);
    expect(isFromTiff(user([{ type: 'text', text: 'Merge it' }]))).toBe(true);
    expect(
      isFromTiff(user('<command-message>closeout</command-message>'))
    ).toBe(true);
    expect(
      isFromTiff(user('<system-reminder>x</system-reminder>\nMerge it'))
    ).toBe(true);
    expect(isFromTiff(user([{ type: 'tool_result', content: 'ok' }]))).toBe(
      false
    );
    expect(
      isFromTiff(user('<task-notification>done</task-notification>'))
    ).toBe(false);
    expect(isFromTiff(user('[SYSTEM NOTIFICATION - NOT USER INPUT]'))).toBe(
      false
    );
    expect(
      isFromTiff(
        user('This session is being continued from a previous conversation')
      )
    ).toBe(false);
    expect(isFromTiff(user('Merge it', { isSidechain: true }))).toBe(false);
  });

  it('counts a repeated question once, and one nobody answered', () => {
    const found = questionsIn([
      claude('Want me to merge it?'),
      user('<task-notification>CI passed</task-notification>'),
      claude('CI passed. Want me to merge it?'),
      user('Yes'),
      claude('Merged. Should I fix the other bug?'),
    ]);
    expect(found.map((q: { kind: string }) => q.kind)).toEqual([
      'merge',
      'fix',
    ]);
  });

  it('does not count a question the same turn went on to settle', () => {
    expect(
      questionsIn([claude('Why is it slow?'), claude('Fixed.'), user('Thanks')])
    ).toEqual([]);
  });

  it('prints the questions only when asked', () => {
    const questions = questionsIn([
      claude('Want me to merge the secret plan?'),
    ]);
    const report = { questions, chats: 1, days: 7 };
    expect(formatReport({ ...report, list: false })).toMatch(
      /^Agents asked Tiff 1 .*1 about merging/
    );
    expect(formatReport({ ...report, list: false })).not.toContain(
      'secret plan'
    );
    expect(formatReport({ ...report, list: true })).toContain('secret plan');
  });
});
