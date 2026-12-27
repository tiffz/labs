#!/usr/bin/env sh
# Full type check that rechecks only what changed since the last run, plus whatever depends on it.
set -e
node scripts/seed-check-cache.mjs tsc/full.tsbuildinfo
exec npx tsc -p tsconfig.json --noEmit --incremental --tsBuildInfoFile .cache/tsc/full.tsbuildinfo
