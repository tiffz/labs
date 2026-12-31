---
paths:
  - 'src/muscle/components/canvas/**/*'
  - 'src/muscle/store/**'
  - 'src/muscle/canvasPerfGuardrails.test.ts'
  - 'src/muscle/muscleAssetPerfBudget.test.ts'
---

<!-- AUTO-GENERATED from .agents/rules/muscle.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you edit the Muscle Memory 3D view or its store. What keeps it fast

# Muscle Memory 3D view

Read [`CUJs.md`](../../src/muscle/CUJs.md) CUJ-001 before you change orbit, picking or materials.

- `GlbRegionModel` never subscribes to Zustand. Each mesh uses `useAnatomyMeshFlags`.
- Keep the BVH from `prepareAnatomyGeometry` (`extractGlbMeshes.ts`).
- At most 25,000 triangles a mesh and 80,000 a region; the atlas has its own limits in `muscleAssetPerfBudget.ts`.
- Take materials from the `acquireAnatomyMaterial` pool. Never construct one per mesh.
- Hover goes through the store once per animation frame. Never set `hoveredNodeId` on each pointer move.
- `frameloop="demand"`: call `invalidate()` when the module or view changes, and from OrbitControls while they are on.

Before you finish, run `npm run muscle:validate-assets`, `canvasPerfGuardrails.test.ts` and `muscleAssetPerfBudget.test.ts`. Then hard refresh `/muscle/`, orbit, and check frame time by hand as CUJ-001 says: no test covers it.
