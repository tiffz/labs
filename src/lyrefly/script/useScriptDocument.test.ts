// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { carryForwardScriptBlockIds, parseAndAnalyzeScript } from './useScriptDocument';

describe('carryForwardScriptBlockIds', () => {
  it('preserves block IDs for unchanged dialogue blocks across edits so dropped bubbles stay marked Added', () => {
    const initial = parseAndAnalyzeScript(
      `<ul><li>Page 1<ul><li>Panel 1<ul><li>HERO: Ready to go?</li><li>SIDEKICK: Always.</li></ul></li></ul></li></ul>`,
    ).blocks;
    const edited = parseAndAnalyzeScript(
      `<ul><li>Page 1<ul><li>Panel 1<ul><li>HERO: Ready to go?</li><li>HERO: Wait, grab the umbrella.</li><li>SIDEKICK: Always.</li></ul></li></ul></li></ul>`,
    ).blocks;

    const merged = carryForwardScriptBlockIds(initial, edited);
    const prevHero = initial.find((b) => b.type === 'dialogue' && b.character === 'HERO');
    const prevSidekick = initial.find((b) => b.type === 'dialogue' && b.character === 'SIDEKICK');

    const nextHero1 = merged.find((b) => b.type === 'dialogue' && b.lines[0] === 'Ready to go?');
    const nextHero2 = merged.find((b) => b.type === 'dialogue' && b.lines[0] === 'Wait, grab the umbrella.');
    const nextSidekick = merged.find((b) => b.type === 'dialogue' && b.character === 'SIDEKICK');

    expect(nextHero1?.id).toBe(prevHero?.id);
    expect(nextSidekick?.id).toBe(prevSidekick?.id);
    expect(nextHero2?.id).toBeTruthy();
    expect(nextHero2?.id).not.toBe(prevHero?.id);
  });
});
