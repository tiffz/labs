import type { ScriptBlock } from '../types';
import { isScriptHtmlContent, parseScriptHtml } from './scriptHtmlParser';
import { parseScriptMarkdown } from './scriptLineParser';
import { analyzeScriptPacing } from './scriptPacingAnalyzer';
import { lyreflyDb, markLyreflyDirtyRow } from '../db/lyreflyDb';
import { notifyLyreflyLocalChange } from '../db/lyreflyChangeBus';
import type { ScriptDocument } from '../types';

export interface ParsedScriptResult {
  blocks: ScriptBlock[];
  pacingWarnings: ReturnType<typeof analyzeScriptPacing>;
}

export function parseAndAnalyzeScript(markdownOrHtml: string): ParsedScriptResult {
  const blocks = isScriptHtmlContent(markdownOrHtml)
    ? parseScriptHtml(markdownOrHtml)
    : parseScriptMarkdown(markdownOrHtml);
  const pacingWarnings = analyzeScriptPacing(blocks);
  return { blocks, pacingWarnings };
}

function scriptBlockSignature(block: ScriptBlock): string {
  switch (block.type) {
    case 'dialogue':
      return `dialogue|${block.pageNumber}|${block.panelNumber}|${block.character.trim().toLowerCase()}|${block.lines.join('\n').trim()}`;
    case 'narration':
    case 'sfx':
      return `${block.type}|${block.pageNumber}|${block.panelNumber}|${block.text.trim()}`;
    case 'beat_sheet_line':
      return `beat_sheet_line|${block.pageHint ?? ''}|${block.text.trim()}`;
    case 'panel':
      return `panel|${block.pageNumber}|${block.panelNumber}|${(block.caption ?? '').trim()}`;
    case 'page_section':
      return `page_section|${block.pageNumber}|${(block.pinnedBeatText ?? '').trim()}`;
  }
}

/** Preserves prior block IDs for unchanged blocks so dropped comic bubbles stay linked after script edits. */
export function carryForwardScriptBlockIds(
  prevBlocks: readonly ScriptBlock[],
  nextBlocks: ScriptBlock[],
): ScriptBlock[] {
  if (prevBlocks.length === 0) return nextBlocks;
  const buckets = new Map<string, string[]>();
  for (const prev of prevBlocks) {
    const key = scriptBlockSignature(prev);
    const list = buckets.get(key) ?? [];
    list.push(prev.id);
    buckets.set(key, list);
  }
  return nextBlocks.map((block) => {
    const key = scriptBlockSignature(block);
    const queue = buckets.get(key);
    const reusedId = queue?.shift();
    return reusedId ? { ...block, id: reusedId } : block;
  });
}

export async function saveScriptDocument(
  doc: ScriptDocument,
  options?: { notifySync?: boolean },
): Promise<ScriptDocument> {
  const { blocks: parsedBlocks, pacingWarnings } = parseAndAnalyzeScript(doc.markdown);
  const blocks = carryForwardScriptBlockIds(doc.blocks ?? [], parsedBlocks);
  const updated: ScriptDocument = {
    ...doc,
    blocks,
    pacingWarnings,
    updatedAt: new Date().toISOString(),
  };
  await lyreflyDb.scriptDocuments.put(updated);
  await markLyreflyDirtyRow('script', updated.id, 'upsert', updated.projectId);
  if (options?.notifySync !== false) {
    notifyLyreflyLocalChange();
  }
  return updated;
}
