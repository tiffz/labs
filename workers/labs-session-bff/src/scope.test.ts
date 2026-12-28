/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * ADR 0014: this Worker brokers Google sign-in and calls nothing else, least of all Drive. The line
 * was prose for six months while a Drive proxy lived here. To widen the scope, change the ADR first.
 */
const ALLOWED = new Set([
  'GOOGLE_TOKEN_URL',
  'GOOGLE_USERINFO_URL',
  // The sign-in popup's page script calling this Worker.
  "'/v1/session/google/access-token'",
]);
const ALLOWED_URLS = new Set([
  'https://accounts.google.com/o/oauth2/v2/auth',
  'https://oauth2.googleapis.com/token',
  'https://www.googleapis.com/oauth2/v3/userinfo',
]);

const dir = decodeURIComponent(new URL('.', import.meta.url).pathname);
const source = (readdirSync(dir, { recursive: true }) as string[])
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
  .map((f) => readFileSync(`${dir}${f}`, 'utf8'))
  .join('\n')
  // Comments may link to documentation. `[^:]` keeps the `//` in a web address.
  .replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1');

describe('session BFF scope (ADR 0014)', () => {
  it('fetches only the sign-in addresses', () => {
    const targets = [...source.matchAll(/(?<!async )\bfetch\(\s*([^,)\s]+)/g)].map((m) => m[1]!);
    expect(targets).toContain('GOOGLE_TOKEN_URL');
    expect(targets.filter((t) => !ALLOWED.has(t))).toEqual([]);
  });

  it('names no other web address, apart from OAuth scopes', () => {
    const urls = [...source.matchAll(/https?:\/\/[^\s'"`]+/g)].map((m) => m[0]);
    expect(urls).toContain('https://oauth2.googleapis.com/token');
    expect(
      urls.filter((u) => !ALLOWED_URLS.has(u) && !u.startsWith('https://www.googleapis.com/auth/')),
    ).toEqual([]);
  });
});
