import type { ScriptBlock } from '../types';
import { CAPTION_PREFIX_RE, DIALOGUE_AT_RE, SFX_PREFIX_RE, SFX_STAR_RE } from './scriptLineParser';

function newBlockId(): string {
  return crypto.randomUUID();
}

const BLOCK_TAGS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE']);

function extractBlockLines(root: Element): string[] {
  const out: string[] = [];
  let buf = '';

  const flush = (): void => {
    for (const part of buf.split(/\r?\n/)) {
      const trimmed = part.trim();
      if (trimmed) out.push(trimmed);
    }
    buf = '';
  };

  const walk = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      buf += node.textContent ?? '';
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName;
    if (tag === 'UL' || tag === 'OL') return;
    if (tag === 'BR') {
      buf += '\n';
      return;
    }
    const isBlock = BLOCK_TAGS.has(tag);
    if (isBlock) flush();
    for (const child of el.childNodes) {
      walk(child);
    }
    if (isBlock) flush();
  };

  for (const child of root.childNodes) {
    walk(child);
  }
  flush();
  return out;
}

const PAGE_LABEL_RE = /^page\s+(\d+)\s*(?:[:\u2014-]\s*(.+))?$/i;
const PANEL_LABEL_RE = /^panel\s+(\d+)\s*(?:[:\u2014-]\s*(.+))?$/i;
const DIALOGUE_COLON_RE = /^([^:]{1,40}):\s*(.+)$/s;

function isDialogueOrSfxLine(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (CAPTION_PREFIX_RE.test(trimmed)) return false;
  if (DIALOGUE_AT_RE.test(trimmed)) return true;
  const colonMatch = trimmed.match(DIALOGUE_COLON_RE);
  if (colonMatch && !colonMatch[1]!.includes('http') && !PAGE_LABEL_RE.test(trimmed) && !PANEL_LABEL_RE.test(trimmed)) {
    return colonMatch[1]!.trim().length > 0 && colonMatch[2]!.trim().length > 0;
  }
  return SFX_STAR_RE.test(trimmed) || SFX_PREFIX_RE.test(trimmed);
}

function parsePageBeat(text: string): string | undefined {
  const match = text.match(PAGE_LABEL_RE);
  if (match) return match[2]?.trim() || undefined;
  return text.trim() || undefined;
}

function classifyPanelLine(
  text: string,
  pageNumber: number,
  panelNumber: number,
  lineNumber: number,
): ScriptBlock | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const captionMatch = trimmed.match(CAPTION_PREFIX_RE);
  if (captionMatch) {
    return {
      type: 'narration',
      id: newBlockId(),
      pageNumber,
      panelNumber,
      text: captionMatch[1]!.trim(),
      sourceLineStart: lineNumber,
      sourceLineEnd: lineNumber,
    };
  }

  const atDialogue = trimmed.match(DIALOGUE_AT_RE);
  if (atDialogue) {
    return {
      type: 'dialogue',
      id: newBlockId(),
      pageNumber,
      panelNumber,
      character: atDialogue[1]!.trim(),
      lines: [atDialogue[2]!.trim()],
      sourceLineStart: lineNumber,
      sourceLineEnd: lineNumber,
    };
  }

  const colonDialogue = trimmed.match(DIALOGUE_COLON_RE);
  if (colonDialogue && !colonDialogue[1]!.includes('http')) {
    const character = colonDialogue[1]!.trim();
    const line = colonDialogue[2]!.trim();
    if (character.length > 0 && line.length > 0) {
      return {
        type: 'dialogue',
        id: newBlockId(),
        pageNumber,
        panelNumber,
        character,
        lines: [line],
        sourceLineStart: lineNumber,
        sourceLineEnd: lineNumber,
      };
    }
  }

  const sfxStar = trimmed.match(SFX_STAR_RE);
  if (sfxStar) {
    return {
      type: 'sfx',
      id: newBlockId(),
      pageNumber,
      panelNumber,
      text: sfxStar[1]!.trim(),
      sourceLineStart: lineNumber,
      sourceLineEnd: lineNumber,
    };
  }

  const sfxPrefix = trimmed.match(SFX_PREFIX_RE);
  if (sfxPrefix) {
    return {
      type: 'sfx',
      id: newBlockId(),
      pageNumber,
      panelNumber,
      text: sfxPrefix[1]!.trim(),
      sourceLineStart: lineNumber,
      sourceLineEnd: lineNumber,
    };
  }

  return {
    type: 'narration',
    id: newBlockId(),
    pageNumber,
    panelNumber,
    text: trimmed,
    sourceLineStart: lineNumber,
    sourceLineEnd: lineNumber,
  };
}

type ParseCtx = {
  pageNumber: number;
  panelNumber: number;
  lineCounter: number;
};

function processContentList(
  list: HTMLUListElement | HTMLOListElement,
  blocks: ScriptBlock[],
  ctx: ParseCtx,
): void {
  for (const child of list.children) {
    if (!(child instanceof HTMLLIElement)) continue;
    for (const line of extractBlockLines(child)) {
      ctx.lineCounter += 1;
      const block = classifyPanelLine(line, ctx.pageNumber, ctx.panelNumber, ctx.lineCounter);
      if (block) blocks.push(block);
    }
    const nested = child.querySelector(':scope > ul, :scope > ol');
    if (nested instanceof HTMLUListElement || nested instanceof HTMLOListElement) {
      processContentList(nested, blocks, ctx);
    }
  }
}

function processPanelList(
  list: HTMLUListElement | HTMLOListElement,
  blocks: ScriptBlock[],
  ctx: ParseCtx,
): void {
  for (const child of list.children) {
    if (!(child instanceof HTMLLIElement)) continue;
    const lines = extractBlockLines(child);
    const contentList = child.querySelector(':scope > ul, :scope > ol');
    if (lines.length === 0 && !contentList) continue;
    ctx.lineCounter += 1;
    ctx.panelNumber += 1;
    const label = lines[0] ?? '';
    const firstIsContent = lines.length > 1 && isDialogueOrSfxLine(label);
    const caption = !firstIsContent && (contentList || lines.length > 1) && label ? label : undefined;
    blocks.push({
      type: 'panel',
      id: newBlockId(),
      pageNumber: ctx.pageNumber,
      panelNumber: ctx.panelNumber,
      caption,
      sourceLineStart: ctx.lineCounter,
      sourceLineEnd: ctx.lineCounter,
    });
    if (lines.length > 1) {
      const contentLines = firstIsContent ? lines : lines.slice(1);
      for (const extra of contentLines) {
        ctx.lineCounter += 1;
        const block = classifyPanelLine(extra, ctx.pageNumber, ctx.panelNumber, ctx.lineCounter);
        if (block) blocks.push(block);
      }
    }
    if (contentList instanceof HTMLUListElement || contentList instanceof HTMLOListElement) {
      processContentList(contentList, blocks, ctx);
    } else if (lines.length === 1 && label) {
      const block = classifyPanelLine(label, ctx.pageNumber, ctx.panelNumber, ctx.lineCounter);
      if (block) blocks.push(block);
    }
  }
}

function processPageList(
  list: HTMLUListElement | HTMLOListElement,
  blocks: ScriptBlock[],
  ctx: ParseCtx,
): void {
  for (const child of list.children) {
    if (!(child instanceof HTMLLIElement)) continue;
    const lines = extractBlockLines(child);
    const panelList = child.querySelector(':scope > ul, :scope > ol');
    if (lines.length === 0 && !panelList) continue;
    ctx.lineCounter += 1;
    ctx.pageNumber += 1;
    ctx.panelNumber = 0;
    const label = lines[0] ?? '';
    const firstIsContent = lines.length > 1 && isDialogueOrSfxLine(label);
    blocks.push({
      type: 'page_section',
      id: newBlockId(),
      pageNumber: ctx.pageNumber,
      pinnedBeatText: firstIsContent ? undefined : parsePageBeat(label),
      sourceLineStart: ctx.lineCounter,
      sourceLineEnd: ctx.lineCounter,
    });
    if (lines.length > 1) {
      ctx.panelNumber = 1;
      blocks.push({
        type: 'panel',
        id: newBlockId(),
        pageNumber: ctx.pageNumber,
        panelNumber: 1,
        sourceLineStart: ctx.lineCounter,
        sourceLineEnd: ctx.lineCounter,
      });
      const contentLines = firstIsContent ? lines : lines.slice(1);
      for (const extra of contentLines) {
        ctx.lineCounter += 1;
        const block = classifyPanelLine(extra, ctx.pageNumber, ctx.panelNumber, ctx.lineCounter);
        if (block) blocks.push(block);
      }
    }
    if (panelList instanceof HTMLUListElement || panelList instanceof HTMLOListElement) {
      processPanelList(panelList, blocks, ctx);
    } else if (lines.length <= 1 && label && !PAGE_LABEL_RE.test(label)) {
      ctx.panelNumber = 1;
      blocks.push({
        type: 'panel',
        id: newBlockId(),
        pageNumber: ctx.pageNumber,
        panelNumber: 1,
        sourceLineStart: ctx.lineCounter,
        sourceLineEnd: ctx.lineCounter,
      });
      const block = classifyPanelLine(label, ctx.pageNumber, 1, ctx.lineCounter);
      if (block) blocks.push(block);
    }
  }
}

/**
 * Parses comic script structure from TipTap HTML (nested bullet lists or plain paragraphs).
 *
 * Depth convention (matches common Google Docs / Word comic scripts):
 * - Top-level bullet → page
 * - Nested bullet → panel
 * - Deeper bullets → description, CHARACTER: dialogue, *SFX*, etc.
 */
export function parseScriptHtml(html: string): ScriptBlock[] {
  const trimmed = html.trim();
  if (!trimmed || trimmed === '<p></p>') return [];

  const doc = new DOMParser().parseFromString(trimmed, 'text/html');
  const ctx: ParseCtx = { pageNumber: 0, panelNumber: 0, lineCounter: 0 };
  const blocks: ScriptBlock[] = [];

  const topLists = Array.from(doc.body.children).filter(
    (n): n is HTMLUListElement | HTMLOListElement =>
      n instanceof HTMLUListElement || n instanceof HTMLOListElement,
  );

  if (topLists.length === 0) {
    const lines = extractBlockLines(doc.body);
    if (lines.length === 0) return [];
    for (const line of lines) {
      ctx.lineCounter += 1;
      const pageMatch = line.match(PAGE_LABEL_RE);
      if (pageMatch) {
        ctx.pageNumber += 1;
        ctx.panelNumber = 0;
        blocks.push({
          type: 'page_section',
          id: newBlockId(),
          pageNumber: ctx.pageNumber,
          pinnedBeatText: pageMatch[2]?.trim() || undefined,
          sourceLineStart: ctx.lineCounter,
          sourceLineEnd: ctx.lineCounter,
        });
        continue;
      }
      if (ctx.pageNumber === 0) {
        ctx.pageNumber = 1;
        blocks.push({
          type: 'page_section',
          id: newBlockId(),
          pageNumber: 1,
          sourceLineStart: ctx.lineCounter,
          sourceLineEnd: ctx.lineCounter,
        });
      }
      const panelMatch = line.match(PANEL_LABEL_RE);
      if (panelMatch) {
        ctx.panelNumber += 1;
        blocks.push({
          type: 'panel',
          id: newBlockId(),
          pageNumber: ctx.pageNumber,
          panelNumber: ctx.panelNumber,
          caption: panelMatch[2]?.trim() || undefined,
          sourceLineStart: ctx.lineCounter,
          sourceLineEnd: ctx.lineCounter,
        });
        continue;
      }
      if (ctx.panelNumber === 0) {
        ctx.panelNumber = 1;
        blocks.push({
          type: 'panel',
          id: newBlockId(),
          pageNumber: ctx.pageNumber,
          panelNumber: 1,
          sourceLineStart: ctx.lineCounter,
          sourceLineEnd: ctx.lineCounter,
        });
      }
      const block = classifyPanelLine(line, ctx.pageNumber, ctx.panelNumber, ctx.lineCounter);
      if (block) blocks.push(block);
    }
    return blocks;
  }

  for (const list of topLists) {
    processPageList(list, blocks, ctx);
  }
  return blocks;
}

export function isScriptHtmlContent(value: string): boolean {
  const t = value.trim();
  return t.startsWith('<') && (t.includes('<ul') || t.includes('<ol') || t.includes('<p'));
}

export { DEFAULT_SCRIPT_HTML } from './defaultScriptSample';
