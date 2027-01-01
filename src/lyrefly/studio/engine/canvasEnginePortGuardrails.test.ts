/**
 * ADR 0033 (B7) fitness function: React UI components under `src/lyrefly/components/`
 * and `src/lyrefly/studio/ui/` must communicate with the drawing engine ONLY through
 * `CanvasEnginePort` and `createCanvasEngine` — never importing `WebCanvasEngine`,
 * `tileStore`, or `comicFlatting` directly.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const FORBIDDEN_ENGINE_IMPORTS = [
  /from\s+['"][^'"]*WebCanvasEngine['"]/,
  /from\s+['"][^'"]*tileStore['"]/,
  /from\s+['"][^'"]*comicFlatting['"]/,
  /from\s+['"][^'"]*webCanvasCompositor['"]/,
];

function collectTsFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.test.ts') && !entry.name.endsWith('.test.tsx')) {
      results.push(full);
    }
  }
  return results;
}

describe('CanvasEnginePort boundary guardrails (ADR 0033)', () => {
  it('UI layers never import WebCanvasEngine or internal pixel modules directly', () => {
    const root = path.resolve(__dirname, '../..');
    const files = [
      ...collectTsFiles(path.join(root, 'components')),
      ...collectTsFiles(path.join(root, 'studio', 'ui')),
    ];
    const violations: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      for (const pattern of FORBIDDEN_ENGINE_IMPORTS) {
        if (pattern.test(text)) {
          violations.push(`${path.relative(root, file)} matches ${pattern}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
