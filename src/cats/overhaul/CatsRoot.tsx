import { lazy, Suspense } from 'react';
import App from './App';
import { CoordinateSystemProvider } from './context/CoordinateSystemContext';
import WorldProvider from './context/WorldProvider';

const ArtLab = lazy(() => import('./artlab/ArtLab'));
const showArtLab = new URLSearchParams(window.location.search).has('artlab');

/** The game, or with `/cats/?artlab` the page for testing generated furniture. */
export default function CatsRoot() {
  if (showArtLab)
    return (
      <Suspense fallback={null}>
        <ArtLab />
      </Suspense>
    );
  return (
    <CoordinateSystemProvider>
      <WorldProvider>
        <App />
      </WorldProvider>
    </CoordinateSystemProvider>
  );
}
