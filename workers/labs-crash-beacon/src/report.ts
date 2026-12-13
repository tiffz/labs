import { normalizeRoute, scrubMessage } from './scrub';

/** Mirrors `LabsCrashLogEntry['source']` in `src/shared/utils/labsCrashLog.ts`. */
export const CRASH_SOURCES = [
  'error-boundary',
  'window-error',
  'unhandled-rejection',
] as const;
export type CrashSource = (typeof CRASH_SOURCES)[number];

/** One scrubbed report, ready to store. Nothing here can identify a person. */
export type CrashReport = {
  app: string;
  source: CrashSource;
  message: string;
  route: string;
};

/** Raw bodies above this are refused before parsing. A real beacon is well under 1 KB. */
export const MAX_BODY_BYTES = 4096;

const APP_ID = /^[a-z][a-z0-9-]{1,31}$/;

export type ParseResult =
  { ok: true; report: CrashReport } | { ok: false; error: string };

/** Validate and scrub one beacon body. Rejects rather than guesses: a bad field is a 400. */
export function parseCrashReport(body: unknown): ParseResult {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Body must be a JSON object' };
  }
  const raw = body as Record<string, unknown>;
  if (typeof raw.appId !== 'string' || !APP_ID.test(raw.appId)) {
    return { ok: false, error: 'appId is missing or malformed' };
  }
  if (
    typeof raw.source !== 'string' ||
    !(CRASH_SOURCES as readonly string[]).includes(raw.source)
  ) {
    return { ok: false, error: 'source is not a known crash source' };
  }
  if (typeof raw.message !== 'string' || !raw.message.trim()) {
    return { ok: false, error: 'message is missing' };
  }
  const route = typeof raw.route === 'string' ? raw.route : '/';
  return {
    ok: true,
    report: {
      app: raw.appId,
      source: raw.source as CrashSource,
      message: scrubMessage(raw.message.slice(0, 2000)),
      route: normalizeRoute(route.slice(0, 2000)),
    },
  };
}

/** First 16 hex chars of SHA-256 over app and scrubbed message. Route and source do not split a crash. */
export async function crashSignature(
  app: string,
  message: string
): Promise<string> {
  const bytes = new TextEncoder().encode(`${app}\n${message}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
}
