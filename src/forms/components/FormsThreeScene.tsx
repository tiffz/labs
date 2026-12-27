import { Canvas } from '@react-three/fiber';
import { OrbitControls, PerspectiveCamera } from '@react-three/drei';
import type { FormConfig, ViewSettings } from '../types';
import FormMesh from './FormMesh';
import IntersectionLines from './IntersectionLines';

export interface FormsThreeSceneProps {
  forms: FormConfig[];
  viewSettings: ViewSettings;
  cameraSettings: {
    position: [number, number, number];
    fov: number;
  };
}

export default function FormsThreeScene({
  forms,
  viewSettings,
  cameraSettings,
}: FormsThreeSceneProps) {
  return (
    <Canvas gl={{ antialias: true, alpha: true }} style={{ background: '#fafafa' }}>
      <PerspectiveCamera
        makeDefault
        position={cameraSettings.position}
        fov={cameraSettings.fov}
      />

      <ambientLight intensity={0.4} />
      <directionalLight position={[10, 10, 5]} intensity={0.6} />
      <directionalLight position={[-10, -10, -5]} intensity={0.3} />

      {forms.map((form) => (
        <FormMesh key={form.id} form={form} viewSettings={viewSettings} />
      ))}

      <IntersectionLines forms={forms} viewSettings={viewSettings} />

      <OrbitControls
        enableDamping
        dampingFactor={0.05}
        minDistance={3}
        maxDistance={30}
      />
    </Canvas>
  );
}
