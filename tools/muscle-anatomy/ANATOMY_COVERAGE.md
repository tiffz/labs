# Muscle anatomy coverage ledger

Single workflow for **closing gaps** without re-discovering the same missing meshes every session.

## Quick commands

```bash
# Human-readable gap report (module, full-body, CSV muscles)
npm run muscle:coverage

# Presubmit gate (blocking gaps + full-body regression baseline)
npx vitest run src/muscle/anatomy/anatomyCoverageLedger.test.ts

# Full asset validation (triangle budgets + CSV muscles)
npm run muscle:validate-assets

# Export pipeline when Blender + Z-Anatomy.blend are available
npm run muscle:export-pipeline
```

## How gaps are classified

| Kind                 | Meaning                                                                                     | CI                                   |
| -------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------ |
| `module_region_mesh` | Curriculum node missing from its **module GLB** manifest row                                | **Blocking** (unless waived)         |
| `full_body_runtime`  | Node missing from **full-body union** (atlas + module GLBs loaded by `FullBodyRegionModel`) | Baseline cap — must not **increase** |
| `csv_muscle`         | Z-Anatomy CSV `muscle_*` row missing or below triangle minimum                              | **Blocking**                         |
| `glb_runtime`        | GLB mesh name fails `resolveCurriculumNodeId()` or required id unreachable in file          | **Blocking**                         |
| `runtime_inventory`  | Manifest row exists but simulated Full body merge cannot extract the mesh                   | **Blocking** (required bones always) |

Implementation: [`src/muscle/anatomy/anatomyCoverageLedger.ts`](../../src/muscle/anatomy/anatomyCoverageLedger.ts)

## Waivers (explicit deferrals only)

[`coverage-waivers.json`](coverage-waivers.json) lists node ids that are **known missing** with a reason and export path. Waivers are not a substitute for fixing anatomy — remove a row when the mesh lands in `manifest.json`.

## Full-body baseline

[`coverage-baseline.json`](coverage-baseline.json) sets `maxFullBodyGaps`. When you fix full-body holes, **lower the number** in the same PR. CI fails if gaps **increase** above the baseline (regression guard).

## Cross-region runtime meshes

Some study nodes (e.g. `bone_femur` / `bone_tibia` in the Leg module) are loaded from another region GLB at runtime via `CrossRegionCurriculumMeshes.tsx` until they are exported into the module GLB.

## Recommended fix loop

1. `npm run muscle:coverage` — read the report; pick the highest-impact **blocking** row.
2. Update [`z_anatomy_name_map.csv`](z_anatomy_name_map.csv) if Z-Anatomy source names changed.
3. `npm run muscle:export-pipeline -- --region <region>` (or full pipeline).
4. `npm run muscle:validate-assets` + anatomy ledger test.
5. Remove waiver + lower baseline when the node is verified in-app (Full body peel + module study).

## Visual gaps not caught by manifest alone

If a node is **in manifest** but invisible in the canvas, check:

- GLB mesh name → `resolveCurriculumNodeId()` in [`zAnatomyBridge.ts`](../../src/muscle/curriculum/zAnatomyBridge.ts) — **`npm run muscle:coverage`** now audits `atlas_supplement.glb` for this
- Layer peel depth hiding muscle vs skeleton ([`layerDepthView.ts`](../../src/muscle/layerDepthView.ts))
- `isPlausibleAnatomyMesh()` rejecting degenerate geometry in [`extractGlbMeshes.ts`](../../src/muscle/components/canvas/extractGlbMeshes.ts)
- `shouldIncludeAtlasCompleteMesh()` loading decimated duplicates from `atlas_complete.glb` ([`fullBodyAtlasFilter.ts`](../../src/muscle/components/canvas/fullBodyAtlasFilter.ts))

Add a row to [`src/muscle/CUJs.md`](../../src/muscle/CUJs.md) § Manual checks when you confirm a new failure mode.

## Trust checklist (manifest → file → runtime → canvas)

1. **`npm run muscle:coverage`** — zero blocking gaps (`module_region_mesh`, `csv_muscle`, `glb_runtime`, `runtime_inventory`).
2. **Runtime inventory line** in the report — `Simulated Full body meshes: N node ids` should include all `REQUIRED_FULL_BODY_BONE_IDS`.
3. **Full-body baseline** — `full_body_runtime` gaps must not exceed [`coverage-baseline.json`](coverage-baseline.json).
4. **In-app peel sweep** — Full body: peel 0 (muscles), deeper peel (skeleton); posterior + anterior orbit.
5. **Module tabs** — spot-check any node you changed in its regional study view.

### What inventory checks cannot catch (yet)

- **`isPlausibleAnatomyMesh()` drops** — degenerate geometry removed at Three.js load time; inventory simulation does not run this pass yet.
- **In-app debug** — `/muscle/?debug=1` shows live loaded mesh ids vs required bones; e2e: `muscle-full-body-skeleton.spec.ts`.
