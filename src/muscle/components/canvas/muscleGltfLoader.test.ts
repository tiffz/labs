import { expect, it, vi } from 'vitest';

const useGLTF = vi.hoisted(() => Object.assign(vi.fn(), { preload: vi.fn() }));
vi.mock('@react-three/drei', () => ({ useGLTF }));

import { preloadMuscleGltf, useMuscleGltf as loadMuscleGltf } from './muscleGltfLoader';

/**
 * Unless it is told `false`, drei uses a Draco decoder on Google's servers. That no shipped model
 * needs one is checked by meshBvhPicking.regression.test.ts, which loads them all without a decoder.
 */
it('loads models without a decoder from another site', () => {
  loadMuscleGltf('/arm.glb');
  preloadMuscleGltf('/arm.glb');
  expect(useGLTF).toHaveBeenCalledWith('/arm.glb', false);
  expect(useGLTF.preload).toHaveBeenCalledWith('/arm.glb', false);
});
