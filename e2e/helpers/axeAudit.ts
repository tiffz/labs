import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';

const require = createRequire(import.meta.url);

/** From this repo, never a CDN: tests may not leave the machine, and a blocked CDN used to count as a pass. */
const AXE_PATH = require.resolve('axe-core/axe.min.js');

export type AxeViolation = {
  rule: string;
  help: string;
  /** How many elements break the rule. */
  count: number;
  /** The first few, as CSS selectors. */
  examples: string[];
};

type AxeAuditOptions = {
  /** Only this part of the page. Default: all of it. */
  rootSelector?: string;
  /** Only these rules. Default: every WCAG 2.2 A and AA rule. */
  rules?: string[];
};

/**
 * Accessibility faults on the page that axe rates serious or critical, against WCAG 2.2 A and AA.
 * Throws when axe cannot run or the root is missing, so an audit that did not happen never passes.
 */
export async function runAxeAudit(
  page: Page,
  { rootSelector, rules }: AxeAuditOptions = {}
): Promise<AxeViolation[]> {
  // axe takes that name on the page. What the page itself calls so must be there again after.
  const own = await page.evaluateHandle('window.axe');
  await page.addScriptTag({ path: AXE_PATH });
  return page.evaluate(async ({ selector, only, own }) => {
    type AxeResults = {
      violations: Array<{
        id: string;
        impact?: string;
        help: string;
        nodes: Array<{ target: unknown[] }>;
      }>;
    };
    const { axe } = window as unknown as {
      axe: { run: (root: Element, options: object) => Promise<AxeResults> };
    };
    const root = selector
      ? document.querySelector(selector)
      : document.documentElement;
    if (!root) throw new Error(`axe: nothing matches ${selector}`);
    Object.assign(window, { axe: own });
    const { violations } = await axe.run(root, {
      resultTypes: ['violations'],
      runOnly: only ?? {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
      },
    });
    return violations
      .filter(({ impact }) => impact === 'critical' || impact === 'serious')
      .map(({ id, help, nodes }) => ({
        rule: id,
        help,
        count: nodes.length,
        examples: nodes.slice(0, 3).map(({ target }) => target.join(' ')),
      }));
  }, { selector: rootSelector, only: rules, own });
}
