import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';

import effectRules from '../../eslint-rules/effects.mjs';

/** Rule names reported for an effect body with these deps. */
function report(body: string, deps = '[saved]'): string[] {
  const messages = new Linter().verify(`useEffect(() => { ${body} }, ${deps});`, {
    plugins: { 'labs-effects': effectRules },
    rules: { 'labs-effects/guard-async-effect': 'error', 'labs-effects/no-draft-reset-in-effect': 'error' },
  } as Linter.Config);
  return messages.map((m) => m.ruleId ?? `parse error: ${m.message}`);
}

const RACE = 'labs-effects/guard-async-effect';
const RESET = 'labs-effects/no-draft-reset-in-effect';

describe('guard-async-effect', () => {
  it.each([
    ['a promise', 'load(saved).then((x) => setRow(x));'],
    ['an await', 'void (async () => { const x = await load(saved); setRow(x); })();'],
    [
      'a debounce that only clears its timer',
      'const t = setTimeout(async () => { setRow(await load(saved)); }, 200); return () => clearTimeout(t);',
    ],
  ])('flags %s with no guard', (_name, body) => {
    expect(report(body)).toEqual([RACE]);
  });

  it.each([
    ['a cancelled flag', 'let off = false; load(saved).then((x) => { if (!off) setRow(x); }); return () => { off = true; };'],
    ['a named cleanup', 'let off = false; const stop = () => { off = true; }; load(saved).then((x) => { if (!off) setRow(x); }); return stop;'],
    ['an abort', 'const c = new AbortController(); load(saved, c.signal).then((x) => setRow(x)); return () => c.abort();'],
    ['a run counter', 'const id = runRef.current; load(saved).then((x) => { if (runRef.current !== id) return; setRow(x); });'],
    ['a plain timer', 'const t = setInterval(() => setCount((c) => c + 1), 1000); return () => clearInterval(t);'],
  ])('allows %s', (_name, body) => {
    expect(report(body)).toEqual([]);
  });

  it('allows an effect that runs once', () => {
    expect(report('load().then((x) => setRow(x));', '[]')).toEqual([]);
  });
});

describe('no-draft-reset-in-effect', () => {
  it('flags a draft copied from a saved value, even behind an early return', () => {
    expect(report('setNotesDraft(saved.notes);')).toEqual([RESET]);
    expect(report('if (!open) return; setNotesDraft(saved.notes);')).toEqual([RESET]);
  });

  it.each([
    ['clearing it', "setNotesDraft('');"],
    ['a named constant', 'setDraft(EMPTY_DRAFT);'],
    ['a check for editing', 'if (!notesEditing) setNotesDraft(saved.notes);'],
    ['a check against what we published', 'if (saved !== publishedRef.current) setDraft(saved);'],
    ['an updater that compares', 'setDraft((d) => (d.trim() === saved ? d : saved));'],
  ])('allows %s', (_name, body) => {
    expect(report(body)).toEqual([]);
  });
});

describe('no-frame-in-promise', () => {
  const frames = (code: string) =>
    new Linter()
      .verify(code, {
        plugins: { 'labs-effects': effectRules },
        rules: { 'labs-effects/no-frame-in-promise': 'error' },
      } as Linter.Config)
      .map((m) => m.ruleId ?? `parse error: ${m.message}`);

  it.each([
    ['bare', 'new Promise((r) => requestAnimationFrame(r));'],
    ['on window', 'new Promise((r) => window.requestAnimationFrame(() => setTimeout(r, 0)));'],
    ['in a loop inside', 'new Promise((r) => { const wait = () => { if (ok()) r(); else requestAnimationFrame(wait); }; wait(); });'],
  ])('flags a frame a promise waits for: %s', (_name, code) => {
    expect(frames(code)).toEqual(['labs-effects/no-frame-in-promise']);
  });

  it('allows a frame outside a promise, and a promise without a frame', () => {
    expect(frames('requestAnimationFrame(draw); new Promise((r) => setTimeout(r, 0));')).toEqual([]);
  });
});
