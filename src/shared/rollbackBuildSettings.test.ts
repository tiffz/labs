import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** Settings on the workflow step that runs the production build, comments left out. */
function buildSettings(workflow: string, step: string): string[] {
  const text = readFileSync(`.github/workflows/${workflow}`, 'utf8');
  const start = text.indexOf(`- name: ${step}\n`);
  expect(start, `${workflow} has a "${step}" step`).toBeGreaterThan(-1);
  const body = text.slice(start, text.indexOf('run: npm run build', start));
  return [...body.matchAll(/^\s+([A-Z][A-Z_]+): (.+)$/gm)].map((m) => `${m[1]}=${m[2]}`).sort();
}

describe('rollback build', () => {
  /** A rollback once built without the API key, so it would have broken every shared link. */
  it('builds the site with the same settings as a normal deploy', () => {
    const deploy = buildSettings('ci.yml', 'Build project');
    expect(deploy.some((s) => s.startsWith('VITE_GOOGLE_API_KEY='))).toBe(true);
    expect(buildSettings('rollback.yml', 'Build rollback artifact')).toEqual(deploy);
  });
});

describe('rollback concurrency', () => {
  /** The job's `group`, worked out as GitHub does: the text in `${{ }}` is also valid JavaScript. */
  const group = (workflow: string, dryRun: boolean): string => {
    const [, text] = /^ {6}group: (.*(?:pages-deploy).*)$/m.exec(readFileSync(`.github/workflows/${workflow}`, 'utf8')) ?? [];
    return text.replace(/\$\{\{(.+?)\}\}/g, (_all, expression: string) =>
      String(
        new Function('inputs', 'github', 'format', `return ${expression}`)(
          { dry_run: dryRun },
          { ref: 'refs/heads/main' },
          (pattern: string, value: string) => pattern.replace('{0}', value),
        ),
      ),
    );
  };

  it('a real rollback waits its turn with the deploy; a rehearsal cannot cancel one', () => {
    const deploy = group('ci.yml', false);
    expect(deploy).toBe('pages-deploy-refs/heads/main');
    expect(group('rollback.yml', false)).toBe(deploy);
    expect(group('rollback.yml', true)).toBe('rollback-rehearsal-refs/heads/main');
  });
});
