# ADR 0016: Client crash telemetry

**Status:** Accepted. Phase 1 (local log) and Phase 2 (beacon → GitHub issues) are built. Phase 2 stays
off in production until the owner sets one repo variable; see [§ Switching it on](#switching-it-on).

## Context

Labs micro-apps run client-side with Dexie/localStorage. Render throws and uncaught errors currently:

- Surface in dev via `ServerLogger` (Vite terminal only)
- Are caught by `LabsErrorBoundary` with reload UX (Phase 1)
- Are logged locally in IndexedDB via `labsCrashLog.ts` (Phase 1, capped at 50 entries)

Production has **no crash visibility**. Users may hit white-screen or silent failures that are hard to reproduce. We want telemetry eventually but must stay on **free-tier** cloud services and respect privacy.

## Decision (Phase 1 — Accepted)

Ship **local-first** crash capture:

1. `LabsErrorBoundary` on every app `main.tsx`
2. `installLabsCrashHandlers` for `window.error` + `unhandledrejection`
3. IndexedDB ring buffer exportable via debug tooling
4. E2e `pageerror` guard in `app-shells.spec.ts`

**No third-party production telemetry in Phase 1.**

## Alternatives (Phase 2 — evaluate later)

| Option                        | Pros                   | Cons                                     |
| ----------------------------- | ---------------------- | ---------------------------------------- |
| **IndexedDB only**            | Zero cost, privacy     | No aggregate metrics; user must export   |
| **Cloudflare Workers beacon** | Free tier, self-hosted | Requires worker + D1/KV design           |
| **Sentry free tier**          | Mature grouping        | Event limits; PII review; vendor lock-in |

## Phase 1.5 — Opt-in production beacon (Accepted)

When `VITE_LABS_CRASH_BEACON_URL` is set at build time, production builds send an anonymous
`navigator.sendBeacon` payload: app id, sanitized route, message (first 500 chars), source, timestamp.
Never the stack. Dev builds never beacon.

## Phase 2 — Crashes become GitHub issues (Accepted, 2026-12)

The owner should learn that production broke without looking. So a crash a visitor hits becomes
a `prod-crash` issue in this repo, one per distinct crash, within the hour.

```text
browser ──sendBeacon──▶ labs-crash-beacon worker ──▶ CrashStore (one SQLite Durable Object)
                                                          │  GET /v1/digest (scrubbed)
crash-issues.yml (hourly, GITHUB_TOKEN) ◀─────────────────┘
        └─▶ open / refresh / comment / close / reopen `prod-crash` issues
```

**Decisions**

| Decision                | Chosen                                       | Why not the alternative                                                                                            |
| ----------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Who writes issues       | A scheduled workflow pulls the digest (pull) | Push would put a GitHub token in the worker: one more secret, a personal token that expires, a bigger blast radius |
| Storage                 | One SQLite-backed Durable Object             | KV's free tier allows 1,000 writes a day and cannot count atomically; D1 needs a database created by hand          |
| Grouping                | SHA-256 of app + scrubbed message (16 hex)   | Route and source vary for one bug; the stack is never sent                                                         |
| Where scrubbing happens | In the worker, on every report               | Anyone can POST; the client's sanitizing is a courtesy, not a boundary                                             |

**Privacy (no PII, and the repo is public).** The worker drops query strings everywhere, folds asset
hashes, and replaces emails, UUIDs, long ids and tokens, double-quoted text and long numbers. It folds
id-like route segments to `:id`, strips control and bidi characters, and removes backticks. Visitor IPs
are only in-memory rate-limit keys and never reach storage. Issue text keeps every digest string inside
a code span or fence, so a forged report cannot mention, link or format. Tests:
`workers/labs-crash-beacon/src/*.test.ts`, `scripts/crashBeaconE2e.mjs`.

**Abuse limits.** Origin must be `https://labs.tiffzhang.com` (a filter, not a boundary). Bodies are capped
at 4 KB, and each field is validated. Limits: 60 reports per IP per hour and 2,000 per hour overall. The
client sends at most 20 beacons per page load. The store holds at most 300 signatures and counts the
overflow. The sync opens at most 5 issues a run and 30 at once. When it hits a cap, a
`prod-crash-pipeline` issue says so. Everything runs on Cloudflare's free plan, which stops serving
rather than billing.

**Issue lifecycle.** An issue refreshes quietly each hour and comments when reports pass 10, 100 and
1,000. It closes after 14 days with no reports and reopens if the crash returns a day or more after
it closed. Closing it as _not planned_ mutes that crash for good. A crash missing from the digest is
never acted on, because absence is not evidence. An unreadable digest files a `prod-crash-pipeline` issue
and changes nothing else.

**Not reported.** A stale lazy chunk the reload guard recovers from, which happens after every deploy.
If the reload fails, the error boundary catches it and that is reported.

### Switching it on

1. The worker deploys from `main` through `deploy-crash-beacon.yml` when `CLOUDFLARE_API_TOKEN` exists.
2. Set the repo **variable** `VITE_LABS_CRASH_BEACON_URL` to the worker's `/v1/crash` URL. The next
   Pages build starts beaconing, and `crash-issues.yml` starts filing.

Deleting the variable switches both off again. The worker keeps nothing that identifies anyone, so
leaving it deployed is harmless.

## Consequences

- Agents must not ask users to "check manually" for crashes without checking crash log export
- E2e catches boot-time uncaught errors
- Production crashes reach the owner as `prod-crash` issues once the variable is set
- A crash that never reaches `window.onerror` or the error boundary (a hang, a blank page that throws
  nothing) is invisible here; `live-site.yml` covers boot failures on every route

## Links

- [`docs/SHARED_UX_PATTERNS.md`](../SHARED_UX_PATTERNS.md) — Error recovery pattern
- [`src/shared/utils/labsCrashLog.ts`](../../src/shared/utils/labsCrashLog.ts)
- [`src/shared/components/LabsErrorBoundary.tsx`](../../src/shared/components/LabsErrorBoundary.tsx)
- [`workers/labs-crash-beacon/`](../../workers/labs-crash-beacon/README.md), [`scripts/crashIssueSync.mjs`](../../scripts/crashIssueSync.mjs)
