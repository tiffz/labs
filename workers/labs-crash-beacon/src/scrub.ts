/**
 * Turn a raw crash message and route into something safe to store and to print in a PUBLIC
 * GitHub issue, and stable enough that the same crash groups under one signature.
 *
 * The client already strips query strings from the route and caps the message at 500 chars
 * (`src/shared/utils/labsCrashLog.ts`), but anyone can POST here, so the worker scrubs again and
 * trusts nothing. Best effort against known shapes of personal data; see ADR 0016 § Privacy.
 */

export const MAX_MESSAGE_CHARS = 300;
export const MAX_ROUTE_CHARS = 120;

const UUID =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const EMAIL = /[^\s@<>()"'`]+@[^\s@<>()"'`]+\.[a-z]{2,}/gi;
const URL_RE = /\bhttps?:\/\/[^\s"'`<>()]+/gi;
/** Vite asset names: `PerformancesScreen-BxY12_3a.js` → `PerformancesScreen-<hash>.js`. */
const ASSET_HASH = /-[A-Za-z0-9_]{6,12}(?=\.(?:m?js|css|wasm|json)\b)/g;
/** A long run of letters, digits, `_` and `-` that holds a digit: ids, keys, tokens. */
const TOKEN =
  /\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{16,}\b/g;
const HEX_RUN = /\b(?:0x)?[0-9a-f]{12,}\b/gi;
/**
 * Double-quoted text is usually data, often the user's own (`Unexpected token 'M', "My song" is
 * not valid JSON`). Single quotes usually wrap a property or method name (`reading 'title'`), so
 * they stay: they are what makes a message useful.
 *
 * A quote with no close runs to the end: the client cuts messages at 500 chars, so a long quoted
 * value arrives with its closing quote cut off. One pass, so the quotes it writes are not re-read.
 */
const QUOTED_TEXT = /"[^"]*"?|\u201c[^\u201d]*\u201d?/g;
/** The long runs `TOKEN` leaves behind, those with no digit: only `looksRandom` can tell an id from a name. */
const LONG_WORD = /\b[A-Za-z0-9_-]{20,}\b/g;
/** A number with a unit: heap sizes, timings. `812MB`, `1.5s`, `85%`. */
const NUMBER_WITH_UNIT =
  /\b\d+(?:\.\d+)?(?=\s?(?:[KMG]i?B|ms|s|px|%)(?![A-Za-z]))/g;
const LONG_NUMBER = /\b\d{4,}\b/g;
/** Control, zero-width and bidi characters: they can hide or reorder text in an issue. */
const CONTROL =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g;

function scrubUrl(match: string): string {
  try {
    const url = new URL(match);
    const path = url.pathname
      .split('/')
      .map((segment) => (looksLikeId(segment) ? ':id' : segment))
      .join('/');
    return `${url.protocol}//${url.host}${path}`;
  } catch {
    return '<url>';
  }
}

/**
 * A long run of mixed case that reads as random rather than as a name: a Drive file id with no
 * digit in it (`#/share/AbCdEf…`). A camelCase name such as `useLabsKeyboardShortcutsHelp` is
 * mostly lower case, so it stays; a random id is about half upper case.
 */
export function looksRandom(text: string): boolean {
  if (text.length < 20 || !/^[A-Za-z0-9_-]+$/.test(text)) return false;
  const upper = text.replace(/[^A-Z]/g, '').length;
  const lower = text.replace(/[^a-z]/g, '').length;
  const letters = upper + lower;
  return letters > 0 && upper / letters >= 0.3 && lower / letters >= 0.3;
}

/** A path segment that names one record rather than a screen. */
export function looksLikeId(segment: string): boolean {
  if (!segment) return false;
  if (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      segment
    )
  )
    return true;
  if (/^\d{3,}$/.test(segment)) return true;
  if (
    segment.length >= 8 &&
    /\d/.test(segment) &&
    /^[A-Za-z0-9_-]+$/.test(segment)
  )
    return true;
  if (segment.includes('@') || segment.includes('%40')) return true;
  if (looksRandom(segment)) return true;
  return false;
}

export function scrubMessage(raw: string): string {
  let text = raw.replace(CONTROL, ' ');
  // Backticks would end a Markdown code span or fence in the issue body.
  text = text.replace(/`/g, "'");
  text = text.replace(EMAIL, '<email>');
  text = text.replace(URL_RE, scrubUrl);
  text = text.replace(UUID, '<uuid>');
  text = text.replace(ASSET_HASH, '-<hash>');
  text = text.replace(QUOTED_TEXT, (quoted) =>
    quoted.length > 1 && /["\u201d]$/.test(quoted) ? '"<text>"' : '"<text>'
  );
  text = text.replace(TOKEN, '<id>');
  text = text.replace(LONG_WORD, (word) => (looksRandom(word) ? '<id>' : word));
  text = text.replace(HEX_RUN, '<id>');
  text = text.replace(NUMBER_WITH_UNIT, '<n>');
  text = text.replace(LONG_NUMBER, '<n>');
  text = text.replace(/\s+/g, ' ').trim();
  if (!text) return 'Unknown error';
  return text.length > MAX_MESSAGE_CHARS
    ? `${text.slice(0, MAX_MESSAGE_CHARS - 1)}…`
    : text;
}

/**
 * Path plus hash route, with no query anywhere and id-like segments folded to `:id`, so
 * `/encore/#/song/3f9a…` and `/encore/#/song/77b2…` count as one route.
 */
export function normalizeRoute(raw: string): string {
  let route = raw.replace(CONTROL, '').trim();
  if (!route) return '/';
  try {
    // Absolute URL from an old client: keep only path and hash.
    if (/^https?:\/\//i.test(route)) {
      const url = new URL(route);
      route = `${url.pathname}${url.hash}`;
    }
  } catch {
    return '/';
  }
  const [beforeHash, ...hashParts] = route.split('#');
  const hash = hashParts.join('#');
  const path = (beforeHash ?? '').split('?')[0] ?? '';
  const hashPath = hash.split('?')[0] ?? '';
  const fold = (value: string) =>
    value
      .split('/')
      .map((segment) => (looksLikeId(segment) ? ':id' : segment))
      .join('/');
  let out = fold(path.startsWith('/') ? path : `/${path}`);
  if (hashPath) out += `#${fold(hashPath)}`;
  out = out.replace(/[`<>"'\s]/g, '');
  return out.length > MAX_ROUTE_CHARS ? out.slice(0, MAX_ROUTE_CHARS) : out;
}
