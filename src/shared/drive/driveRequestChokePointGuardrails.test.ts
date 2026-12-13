import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Every OAuth Drive request goes through the request governor (Drive red-team rec #3).
 *
 * `driveRequestGovernor.ts` caps in-flight requests, backs off with jitter and honours
 * `Retry-After` — but only for requests that reach it. A module that builds a Drive API URL
 * and calls `fetch` or `XMLHttpRequest` itself skips all three, and nothing else in the repo
 * would notice. Two did: revision pinning (`fetch`) and resumable uploads (`fetch` for the
 * session, XHR for chunks, on a fixed retry table).
 *
 * The set is DERIVED: every non-test source file that names a Drive API host. A new file that
 * talks to Drive is enrolled by existing, and fails until it is one of the governed modules
 * below or is exempted by name with a reason.
 */

const __filename = fileURLToPath(import.meta.url);
const SRC_ROOT = path.resolve(path.dirname(__filename), '..', '..');

/**
 * A Drive API endpoint: v2 or v3, the upload and batch paths, any letter case. Blind spot: a URL
 * built from a host and a path held in separate strings. Every Drive module today writes the
 * host and path in one literal; the detector test below pins each spelling it catches.
 */
const DRIVE_API_HOST = /googleapis\.com\/(?:upload\/|batch\/)?drive\/v\d/i;

/** Modules whose every Drive request runs inside `runWithDriveConcurrencyLimit`. */
const GOVERNED = new Map<string, RegExp>([
  // `driveFetch` is the choke point itself.
  ['shared/drive/driveFetch.ts', /runWithDriveConcurrencyLimit\(/],
  // Session init, chunk PUTs and status queries each take a slot; retries wait on the governor.
  ['shared/drive/driveResumableUpload.ts', /runWithDriveConcurrencyLimit\(/],
]);

/** Drive URLs that are not OAuth requests on the owner's account. Say why. */
const EXEMPT = new Map<string, string>([
  [
    'shared/drive/buildPublicDriveAltMediaUrl.ts',
    'Builds API-key URLs for anonymous guest reads of published files, not OAuth requests on ' +
      "the owner's account. The session BFF proxies them when configured.",
  ],
]);

function listSourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules') continue;
        walk(full);
      } else if (/\.(ts|tsx|js|mjs|cjs)$/.test(entry.name) && !/\.(test|spec)\.[cm]?[jt]sx?$/.test(entry.name)) {
        out.push(full);
      }
    }
  };
  walk(SRC_ROOT);
  return out;
}

/**
 * Drop whole comment lines only. Stripping `/* … *\/` spans across the file let a string such
 * as `'image/*'` open a fake comment that hid every URL up to the next doc comment.
 */
function stripCommentLines(src: string): string {
  return src
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join('\n');
}

function namesDriveApi(src: string): boolean {
  return DRIVE_API_HOST.test(stripCommentLines(src));
}

const driveTalkers = listSourceFiles()
  .filter((file) => namesDriveApi(fs.readFileSync(file, 'utf8')))
  .map((file) => path.relative(SRC_ROOT, file).replaceAll('\\', '/'));

describe('Drive request choke point', () => {
  it('finds the modules that talk to Drive (guards the detector)', () => {
    expect(driveTalkers).toContain('shared/drive/driveFetch.ts');
  });

  it('the detector catches every spelling of a Drive endpoint and skips comment lines', () => {
    const caught = [
      "fetch('https://www.googleapis.com/drive/v3/files')",
      "fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable')",
      "fetch('https://www.googleapis.com/batch/drive/v3')",
      "fetch('https://www.googleapis.com/drive/v2/files')",
      "fetch('https://WWW.GoogleAPIs.com/drive/v3/files')",
      "const accept = 'image/*';\nfetch('https://www.googleapis.com/drive/v3/files');\n/** Later doc. */",
    ];
    for (const src of caught) expect(namesDriveApi(src), src).toBe(true);
    expect(namesDriveApi('// See https://www.googleapis.com/drive/v3/files')).toBe(false);
    expect(namesDriveApi('/**\n * Calls https://www.googleapis.com/drive/v3/files\n */')).toBe(false);
  });

  it('every module that builds a Drive API URL is governed or exempt by name', () => {
    const ungoverned = driveTalkers.filter((rel) => !GOVERNED.has(rel) && !EXEMPT.has(rel));
    expect(
      ungoverned,
      'These modules call Drive without the request governor, so their requests skip the ' +
        'concurrency cap, jittered backoff and Retry-After. Route them through driveFetch.ts.',
    ).toEqual([]);
  });

  // A source check, so it only proves the call is present. The behavioural proof that each
  // request holds a slot lives in driveFetch.test.ts and driveResumableUpload.test.ts.
  it('each governed module still takes a governor slot', () => {
    for (const [rel, marker] of GOVERNED) {
      const code = stripCommentLines(fs.readFileSync(path.join(SRC_ROOT, rel), 'utf8'));
      expect(marker.test(code), `${rel} no longer calls the governor`).toBe(true);
    }
  });

  it('every allowlisted module still exists and still talks to Drive', () => {
    for (const rel of [...GOVERNED.keys(), ...EXEMPT.keys()]) {
      expect(driveTalkers, `${rel}: stale row, remove it`).toContain(rel);
    }
  });
});
