import { useGLTF } from '@react-three/drei';

// `false`: none of our models use Draco, and by default drei points at a decoder on Google's servers.

export function useMuscleGltf(url: string) {
  return useGLTF(url, false);
}

export function preloadMuscleGltf(url: string) {
  useGLTF.preload(url, false);
}
