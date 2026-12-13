import { crashSignature, MAX_BODY_BYTES, parseCrashReport } from './report';
import type { CrashDigest, RecordOutcome } from './store';

/** The slice of the store the handler calls, so tests can pass a fake without the Workers runtime. */
export type CrashStoreApi = {
  record(
    signature: string,
    report: import('./report').CrashReport,
    clientKey: string
  ): Promise<RecordOutcome>;
  digest(clientKey: string): Promise<CrashDigest | null>;
};

export type Env = {
  /** Comma-separated. Production lists only https://labs.tiffzhang.com. */
  ALLOWED_ORIGINS: string;
};

function parseOrigins(raw: string): string[] {
  return raw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

function corsHeaders(
  origin: string | null,
  allowed: string[]
): Record<string, string> {
  return {
    'Access-Control-Allow-Origin':
      origin && allowed.includes(origin) ? origin : (allowed[0] ?? ''),
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
}

function json(
  data: unknown,
  status: number,
  headers: Record<string, string>
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

/**
 * The body as text, or null when it is larger than `maxBytes`. Reads the stream rather than
 * trusting Content-Length, which a chunked request does not send.
 */
export async function readCappedText(
  request: Request,
  maxBytes: number
): Promise<string | null> {
  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Routes:
 * - `POST /v1/crash` — one beacon from `navigator.sendBeacon` (text/plain JSON). 202 when taken.
 * - `GET /v1/digest` — every stored signature, scrubbed. Read hourly by `crash-issues.yml`.
 * - `GET /health`
 */
export async function handleRequest(
  request: Request,
  env: Env,
  store: () => CrashStoreApi
): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  const allowed = parseOrigins(env.ALLOWED_ORIGINS ?? '');
  const cors = corsHeaders(origin, allowed);
  // Set by Cloudflare's edge. Used as an in-memory rate-limit key only; never stored or logged.
  const clientKey = request.headers.get('CF-Connecting-IP') ?? 'unknown';

  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: cors });

  if (url.pathname === '/health') {
    return json({ ok: true, service: 'labs-crash-beacon' }, 200, cors);
  }

  if (url.pathname === '/v1/crash') {
    if (request.method !== 'POST')
      return json({ error: 'Use POST' }, 405, cors);
    // Browsers send Origin on every POST, sendBeacon included. Anything else can forge it, so
    // this keeps out drive-by noise, not a determined sender; the rate limits and caps do that.
    if (!origin || !allowed.includes(origin))
      return json({ error: 'Origin not allowed' }, 403, cors);
    const text = await readCappedText(request, MAX_BODY_BYTES);
    if (text === null) return json({ error: 'Body too large' }, 413, cors);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return json({ error: 'Body is not JSON' }, 400, cors);
    }
    const parsed = parseCrashReport(body);
    if (!parsed.ok) return json({ error: parsed.error }, 400, cors);
    const signature = await crashSignature(
      parsed.report.app,
      parsed.report.message
    );
    const outcome = await store().record(signature, parsed.report, clientKey);
    if (outcome === 'rate-limited')
      return json({ error: 'Too many reports' }, 429, cors);
    return json({ ok: true, outcome }, 202, cors);
  }

  if (url.pathname === '/v1/digest') {
    if (request.method !== 'GET') return json({ error: 'Use GET' }, 405, cors);
    const digest = await store().digest(clientKey);
    if (!digest) return json({ error: 'Too many requests' }, 429, cors);
    return json(digest, 200, cors);
  }

  return json({ error: 'Not found' }, 404, cors);
}
