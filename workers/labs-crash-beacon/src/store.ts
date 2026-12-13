import { DurableObject } from 'cloudflare:workers';
import { WindowLimiter } from './rateLimit';
import type { CrashReport } from './report';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Distinct crashes kept at once. Past this, new signatures count as `overflow` and are dropped. */
export const MAX_SIGNATURES = 300;
export const MAX_ROUTES_PER_SIGNATURE = 10;
/** A signature with no report for this long is forgotten. Its issue closed long before (14 days). */
export const RETENTION_MS = 90 * DAY_MS;

/** One visitor in a crash loop is still one crash; the client already caps itself per page load. */
const REPORTS_PER_IP_PER_HOUR = 60;
const REPORTS_PER_HOUR = 2000;
const DIGESTS_PER_IP_PER_HOUR = 120;

export type RecordOutcome = 'new' | 'counted' | 'overflow' | 'rate-limited';

export type DigestEntry = {
  signature: string;
  app: string;
  message: string;
  sources: string[];
  routes: string[];
  count: number;
  firstSeen: number;
  lastSeen: number;
};

/**
 * What `GET /v1/digest` returns, and all `scripts/crashIssueSync.mjs` reads. Everything in it is
 * already scrubbed and is printed in public issues.
 */
export type CrashDigest = {
  version: 1;
  generatedAt: number;
  signatures: DigestEntry[];
  /** Reports dropped because the table held MAX_SIGNATURES. Persisted; never reset. */
  overflow: number;
  /**
   * When the last report was dropped, or null if none ever was. `overflow` only grows, so the sync
   * judges current health by this: one burst months ago must not hold the pipeline issue open.
   */
  lastOverflowAt: number | null;
  maxSignatures: number;
};

type SignatureRow = {
  signature: string;
  app: string;
  message: string;
  sources: string;
  routes: string;
  count: number;
  first_seen: number;
  last_seen: number;
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS signatures (
  signature TEXT PRIMARY KEY,
  app TEXT NOT NULL,
  message TEXT NOT NULL,
  sources TEXT NOT NULL,
  routes TEXT NOT NULL,
  count INTEGER NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
`;

function parseList(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value)
      ? value.filter((v): v is string => typeof v === 'string')
      : [];
  } catch {
    return [];
  }
}

/** Most recent first, no repeats, capped. */
export function addRecent(
  list: string[],
  value: string,
  max: number
): string[] {
  return [value, ...list.filter((v) => v !== value)].slice(0, max);
}

/**
 * The one store for every crash: a single SQLite-backed Durable Object (free plan, no namespace
 * to create by hand). One instance means one place to count and one place to rate-limit.
 *
 * IPs reach this object only as rate-limit keys in memory. They are never written to storage.
 */
/** The store reads no bindings. */
type StoreEnv = Record<string, unknown>;

export class CrashStore extends DurableObject<StoreEnv> {
  private readonly perIp = new WindowLimiter(REPORTS_PER_IP_PER_HOUR, HOUR_MS);
  private readonly overall = new WindowLimiter(REPORTS_PER_HOUR, HOUR_MS, 1);
  private readonly digestPerIp = new WindowLimiter(
    DIGESTS_PER_IP_PER_HOUR,
    HOUR_MS
  );
  private lastPruneAt = 0;

  constructor(ctx: DurableObjectState, env: StoreEnv) {
    super(ctx, env);
    ctx.storage.sql.exec(SCHEMA);
  }

  async record(
    signature: string,
    report: CrashReport,
    clientKey: string
  ): Promise<RecordOutcome> {
    const now = Date.now();
    if (!this.perIp.allow(clientKey, now) || !this.overall.allow('all', now))
      return 'rate-limited';
    this.pruneIfDue(now);

    const sql = this.ctx.storage.sql;
    const existing = sql
      .exec<Pick<SignatureRow, 'sources' | 'routes'>>(
        'SELECT sources, routes FROM signatures WHERE signature = ?',
        signature
      )
      .toArray()[0];

    if (!existing) {
      const { n } = sql
        .exec<{ n: number }>('SELECT COUNT(*) AS n FROM signatures')
        .one();
      if (n >= MAX_SIGNATURES) {
        sql.exec(
          `INSERT INTO counters (name, value) VALUES ('overflow', 1)
           ON CONFLICT(name) DO UPDATE SET value = value + 1`
        );
        sql.exec(
          `INSERT INTO counters (name, value) VALUES ('overflow_at', ?)
           ON CONFLICT(name) DO UPDATE SET value = excluded.value`,
          now
        );
        return 'overflow';
      }
      sql.exec(
        `INSERT INTO signatures (signature, app, message, sources, routes, count, first_seen, last_seen)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
        signature,
        report.app,
        report.message,
        JSON.stringify([report.source]),
        JSON.stringify([report.route]),
        now,
        now
      );
      return 'new';
    }

    const sources = addRecent(parseList(existing.sources), report.source, 3);
    const routes = addRecent(
      parseList(existing.routes),
      report.route,
      MAX_ROUTES_PER_SIGNATURE
    );
    sql.exec(
      'UPDATE signatures SET sources = ?, routes = ?, count = count + 1, last_seen = ? WHERE signature = ?',
      JSON.stringify(sources),
      JSON.stringify(routes),
      now,
      signature
    );
    return 'counted';
  }

  /** Null when this caller has asked too often. */
  async digest(clientKey: string): Promise<CrashDigest | null> {
    const now = Date.now();
    if (!this.digestPerIp.allow(clientKey, now)) return null;
    this.pruneIfDue(now);
    const sql = this.ctx.storage.sql;
    const rows = sql
      .exec<SignatureRow>(
        'SELECT * FROM signatures ORDER BY last_seen DESC LIMIT ?',
        MAX_SIGNATURES
      )
      .toArray();
    const counter = (name: string): number | null =>
      sql
        .exec<{ value: number }>(
          'SELECT value FROM counters WHERE name = ?',
          name
        )
        .toArray()[0]?.value ?? null;
    return {
      version: 1,
      generatedAt: now,
      signatures: rows.map((row) => ({
        signature: row.signature,
        app: row.app,
        message: row.message,
        sources: parseList(row.sources),
        routes: parseList(row.routes),
        count: row.count,
        firstSeen: row.first_seen,
        lastSeen: row.last_seen,
      })),
      overflow: counter('overflow') ?? 0,
      lastOverflowAt: counter('overflow_at'),
      maxSignatures: MAX_SIGNATURES,
    };
  }

  private pruneIfDue(now: number): void {
    if (now - this.lastPruneAt < HOUR_MS) return;
    this.lastPruneAt = now;
    this.ctx.storage.sql.exec(
      'DELETE FROM signatures WHERE last_seen < ?',
      now - RETENTION_MS
    );
  }
}
