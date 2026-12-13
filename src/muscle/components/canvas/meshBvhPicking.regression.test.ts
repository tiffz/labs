import fs from 'node:fs';
import path from 'node:path';
import { Box3, Mesh, Raycaster, Vector3, type Intersection } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { extractGlbMeshes } from './extractGlbMeshes';
import { pickStructureFromIntersections } from './pickStructureFromIntersections';

/**
 * Clicking a structure on the canvas picks it through three-mesh-bvh: `applyMeshBvh` swaps
 * `Mesh.prototype.raycast` for `acceleratedRaycast` and builds a `MeshBVH` per geometry. That
 * library is on a 0.x version, so a Dependabot patch bump may change its behaviour, and no other
 * test clicks the canvas: the e2e smokes pick from the structure list.
 *
 * The ground truth is three's own triangle-by-triangle raycast, captured before the swap. Over a
 * grid of rays through a real region model, the accelerated hits and the structure the app picks
 * from them must match it exactly. A tree whose bounds do not match the vertices (built in the
 * wrong space, or stale after a transform) misses hits, and this test fails.
 */

const threeRaycast = Mesh.prototype.raycast;
const MODELS = path.resolve(import.meta.dirname, '../../../../public/muscle/models');
const GRID = 16;
/** Every model the app ships, so a new GLB is covered by existing. */
const GLB_FILES = fs.readdirSync(MODELS).filter((f) => f.endsWith('.glb')).sort();

async function loadRegion(file: string): Promise<Mesh[]> {
  const buffer = fs.readFileSync(path.join(MODELS, file));
  const data = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const gltf = await new GLTFLoader().parseAsync(data, '');
  return extractGlbMeshes(gltf.scene);
}

/** Parallel rays through the box, entering from the +z face (front) or the +x face (side). */
function rayGrid(box: Box3, axis: 'z' | 'x'): Array<{ origin: Vector3; direction: Vector3 }> {
  const size = box.getSize(new Vector3());
  const rays = [];
  for (let i = 0; i < GRID; i += 1) {
    for (let j = 0; j < GRID; j += 1) {
      const u = (i + 0.5) / GRID;
      const v = (j + 0.5) / GRID;
      const y = box.min.y + v * size.y;
      rays.push(
        axis === 'z'
          ? { origin: new Vector3(box.min.x + u * size.x, y, box.max.z + 1), direction: new Vector3(0, 0, -1) }
          : { origin: new Vector3(box.max.x + 1, y, box.min.z + u * size.z), direction: new Vector3(-1, 0, 0) },
      );
    }
  }
  return rays;
}

const hitList = (hits: Intersection[]) => hits.map((h) => `${h.object.name}@${h.distance.toFixed(5)}`);

describe('Muscle canvas picking through three-mesh-bvh', () => {
  it('finds the shipped models', () => {
    expect(GLB_FILES).toEqual(expect.arrayContaining(['arm.glb', 'torso.glb', 'atlas_complete.glb']));
  });

  it.each(GLB_FILES)(
    '%s: accelerated hits and picks match three’s own raycast',
    async (file) => {
      const meshes = await loadRegion(file);
      expect(meshes.length).toBeGreaterThan(4);
      expect(meshes.every((m) => m.geometry.boundsTree)).toBe(true);
      const acceleratedRaycast = Mesh.prototype.raycast;
      expect(acceleratedRaycast).not.toBe(threeRaycast);

      const box = new Box3();
      for (const m of meshes) box.expandByObject(m);
      const raycaster = new Raycaster();
      const picked = new Set<string>();
      let hitRays = 0;
      const mismatches: string[] = [];

      for (const axis of ['z', 'x'] as const) {
        for (const { origin, direction } of rayGrid(box, axis)) {
          raycaster.set(origin, direction);
          const accelerated = raycaster.intersectObjects(meshes, false);
          Mesh.prototype.raycast = threeRaycast;
          const reference = raycaster.intersectObjects(meshes, false);
          Mesh.prototype.raycast = acceleratedRaycast;

          const pick = pickStructureFromIntersections(accelerated, 0);
          const referencePick = pickStructureFromIntersections(reference, 0);
          if (pick !== referencePick || hitList(accelerated).join() !== hitList(reference).join()) {
            mismatches.push(
              `${axis} ${origin.toArray().map((n) => n.toFixed(3))}: picked ${pick} from ${accelerated.length} hits,` +
                ` expected ${referencePick} from ${reference.length}`,
            );
          }
          if (referencePick) {
            hitRays += 1;
            picked.add(referencePick);
          }
        }
      }

      // The grid has to land on anatomy, or matching an empty result proves nothing.
      expect(hitRays).toBeGreaterThan(GRID * GRID * 0.2);
      expect(picked.size).toBeGreaterThan(3);
      expect(mismatches.slice(0, 5)).toEqual([]);
    },
    60_000,
  );
});
