# Labs crash beacon (Cloudflare Worker)

Anonymous crash reports from production, turned into GitHub issues. Design and privacy rules:
[ADR 0016](../../docs/adr/0016-client-crash-telemetry.md) § Phase 2.

| Route            | What                                                                              |
| ---------------- | --------------------------------------------------------------------------------- |
| `POST /v1/crash` | One beacon from `navigator.sendBeacon` (text/plain JSON). Scrubbed, counted, 202. |
| `GET /v1/digest` | Every stored crash signature, scrubbed. Read hourly by `crash-issues.yml`.        |
| `GET /health`    | `{ ok: true }`                                                                    |

## Files

- `src/handler.ts`: routing, Origin check, 4 KB body cap, validation
- `src/scrub.ts`: everything that keeps personal data out of storage and out of public issues
- `src/report.ts`: payload validation and the crash signature
- `src/store.ts`: `CrashStore`, the one SQLite-backed Durable Object; rate limits, caps, pruning
- `scripts/crashIssueSync.mjs` (repo root): digest → issues, run by `.github/workflows/crash-issues.yml`

## Test

```bash
npm ci --prefix workers/labs-crash-beacon   # once
npm run test:crash-beacon                   # unit tests (Node)
npm run typecheck:crash-beacon
npm run test:crash-beacon:e2e               # wrangler dev + fake GitHub: crash → digest → issue
```

`npm run test:changed-apps` (presubmit) runs all three when this folder or the sync script changes.

## Deploy

`.github/workflows/deploy-crash-beacon.yml` verifies every PR and push that touches the worker. It
deploys **only when run by hand on `main`** (Actions → Crash beacon worker → Run workflow): merging
never deploys, because a new public endpoint on the Cloudflare account is the owner's to switch on
(`src/shared/crashBeaconDeployGate.test.ts`). It needs the repo secret `CLOUDFLARE_API_TOKEN` with
**Workers Scripts: Edit** on the account. The worker needs no secrets of its own, and the first
deploy creates the Durable Object. From a laptop: `npm run deploy --prefix workers/labs-crash-beacon`.

## Switch on

Deploying changes nothing a visitor sees. To start collecting:

1. Run the deploy: Actions → **Crash beacon worker** → Run workflow, on `main`.
2. Confirm `/health`: the run's summary prints the worker URL, and
   `https://labs-crash-beacon.<account>.workers.dev/health` should answer `{"ok":true,...}`.
3. In GitHub, **Settings → Secrets and variables → Actions → Variables → New repository variable**:
   `VITE_LABS_CRASH_BEACON_URL` = `https://labs-crash-beacon.<account>.workers.dev/v1/crash`.

`crash-issues.yml` picks the variable up at its next hourly run. The site bakes it in at build time,
so visitors send reports only after the next site deploy, which follows the next push to `main`.

To switch off, delete the variable. The job stops at once, but the live site keeps sending until its
next deploy. To stop ingestion right away, also delete the worker in the Cloudflare dashboard, or set
its `ALLOWED_ORIGINS` to empty, which refuses every report.

## Triage

- `prod-crash` issue: one crash, all its reports. Fix it and close it; it reopens if the crash returns.
  Close as **not planned** to mute it for good.
- `prod-crash-pipeline` issue: the digest is unreachable, the worker dropped crashes in the last 3
  hours, or a cap held a crash back from an open issue. The run fails too. It closes itself on the
  next healthy run.
