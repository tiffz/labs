// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { DEFAULT_SCRIPT_HTML, parseScriptHtml } from './scriptHtmlParser';

describe('parseScriptHtml', () => {
  it('parses nested bullet pages, panels, and narration', () => {
    const blocks = parseScriptHtml(DEFAULT_SCRIPT_HTML);
    expect(blocks.filter((b) => b.type === 'page_section')).toHaveLength(2);
    expect(blocks.filter((b) => b.type === 'panel')).toHaveLength(2);
    expect(blocks.find((b) => b.type === 'narration')).toMatchObject({
      text: "Wide shot. Rain beads on the courier's coat.",
    });
    expect(blocks.find((b) => b.type === 'dialogue')).toMatchObject({
      character: 'COURIER',
      lines: ["This wasn't on the manifest."],
    });
    expect(blocks.find((b) => b.type === 'sfx')).toMatchObject({ text: 'KNOCK KNOCK' });
  });

  it('parses CHARACTER: dialogue at panel depth', () => {
    const html = `<ul><li>Page 1<ul><li>Beat<ul><li>HERO: Hello there.</li><li>Rooftop wide shot.</li></ul></li></ul></li></ul>`;
    const blocks = parseScriptHtml(html);
    expect(blocks.find((b) => b.type === 'dialogue')).toMatchObject({
      character: 'HERO',
      lines: ['Hello there.'],
    });
    expect(blocks.find((b) => b.type === 'narration')).toMatchObject({
      text: 'Rooftop wide shot.',
    });
  });

  it('keeps panel description when nested dialogue follows', () => {
    const html = `<ul><li>The meeting<ul><li>The girl is looking at the sky<ul><li>Eliza: Hello</li><li>Fish: Hi</li></ul></li><li>Test</li></ul></li></ul>`;
    const blocks = parseScriptHtml(html);
    expect(blocks.find((b) => b.type === 'panel' && b.panelNumber === 1)).toMatchObject({
      caption: 'The girl is looking at the sky',
    });
    expect(blocks.filter((b) => b.type === 'dialogue')).toHaveLength(2);
    expect(blocks.find((b) => b.type === 'narration' && b.text === 'Test')).toBeTruthy();
  });

  it('parses sfx markers', () => {
    const html = `<ul><li>Page 1<ul><li>Panel<ul><li>*CRASH*</li></ul></li></ul></li></ul>`;
    const blocks = parseScriptHtml(html);
    expect(blocks.find((b) => b.type === 'sfx')).toMatchObject({ text: 'CRASH' });
  });

  it('parses plain paragraphs line-by-line into pages, panels, and multiple dialogue blocks', () => {
    const html = `<p>Page 1</p><p>Panel 1</p><p>HERO: What a bright morning!</p><p>SIDEKICK: Indeed, let us go!</p>`;
    const blocks = parseScriptHtml(html);
    expect(blocks.filter((b) => b.type === 'page_section')).toHaveLength(1);
    expect(blocks.filter((b) => b.type === 'panel')).toHaveLength(1);
    const dialogues = blocks.filter((b) => b.type === 'dialogue');
    expect(dialogues).toHaveLength(2);
    expect(dialogues[0]).toMatchObject({ character: 'HERO', lines: ['What a bright morning!'] });
    expect(dialogues[1]).toMatchObject({ character: 'SIDEKICK', lines: ['Indeed, let us go!'] });
  });

  it('does not concatenate multi-paragraph list items into a single label', () => {
    const html = `<ul><li><p>Page 1</p><p>HERO: Hello!</p><p>SIDEKICK: Ready!</p></li></ul>`;
    const blocks = parseScriptHtml(html);
    const dialogues = blocks.filter((b) => b.type === 'dialogue');
    expect(dialogues).toHaveLength(2);
    expect(dialogues[0]).toMatchObject({ character: 'HERO', lines: ['Hello!'] });
    expect(dialogues[1]).toMatchObject({ character: 'SIDEKICK', lines: ['Ready!'] });
  });

  it('ignores blank bullet items created by Enter so page and panel numbers never inflate', () => {
    const html = `<ul>
      <li><p>Page 1</p><ul><li><p>Panel 1</p><ul><li><p>HERO: First line.</p></li></ul></li><li><p></p></li><li><p>Panel 2</p><ul><li><p>HERO: Second line.</p></li></ul></li></ul></li>
      <li><p></p></li>
      <li><p></p></li>
      <li><p>Page 2</p><ul><li><p>Panel 1</p><ul><li><p>SIDEKICK: Next page.</p></li></ul></li></ul></li>
    </ul>`;
    const blocks = parseScriptHtml(html);
    const pages = blocks.filter((b) => b.type === 'page_section');
    expect(pages.map((p) => p.pageNumber)).toEqual([1, 2]);
    const dialogues = blocks.filter((b) => b.type === 'dialogue');
    expect(dialogues.map((d) => ({ p: d.pageNumber, pn: d.panelNumber, c: d.character }))).toEqual([
      { p: 1, pn: 1, c: 'HERO' },
      { p: 1, pn: 2, c: 'HERO' },
      { p: 2, pn: 1, c: 'SIDEKICK' },
    ]);
  });

  it('preserves direct text before nested <p> and does not duplicate nested <div><p>', () => {
    const html = `<ul><li>Page 1<ul><li>Panel 1<ul><li>HERO: First line<p>SIDEKICK: Second line</p></li><li><div><p>HERO: Wrapped once</p></div></li></ul></li></ul></li></ul>`;
    const blocks = parseScriptHtml(html);
    const dialogues = blocks.filter((b) => b.type === 'dialogue');
    expect(dialogues.map((d) => `${d.character}: ${d.lines.join(' ')}`)).toEqual([
      'HERO: First line',
      'SIDEKICK: Second line',
      'HERO: Wrapped once',
    ]);
  });

  it('classifies line 1 of an unlabeled multiline panel or page item when it is dialogue', () => {
    const html = `<ul><li><p>HERO: Opening line</p><p>SIDEKICK: Follow-up</p></li></ul>`;
    const blocks = parseScriptHtml(html);
    const dialogues = blocks.filter((b) => b.type === 'dialogue');
    expect(dialogues).toHaveLength(2);
    expect(dialogues[0]).toMatchObject({ character: 'HERO', lines: ['Opening line'] });
    expect(dialogues[1]).toMatchObject({ character: 'SIDEKICK', lines: ['Follow-up'] });
    expect(blocks.find((b) => b.type === 'page_section')?.pinnedBeatText).toBeUndefined();
  });

  it('parses CAPTION:, NARRATION:, and CAP: prefixes as narration rather than character dialogue', () => {
    const html = `<ul><li>Page 1<ul><li>Panel 1<ul><li>CAPTION: On the walk home, the rain softened.</li><li>NARRATION: Streetlights flickered on.</li><li>CAP: Ten minutes later.</li></ul></li></ul></li></ul>`;
    const blocks = parseScriptHtml(html);
    expect(blocks.filter((b) => b.type === 'dialogue')).toHaveLength(0);
    const narrations = blocks.filter((b) => b.type === 'narration');
    expect(narrations.map((n) => n.text)).toEqual([
      'On the walk home, the rain softened.',
      'Streetlights flickered on.',
      'Ten minutes later.',
    ]);
  });
});
