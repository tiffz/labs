import CircularProgress from '@mui/material/CircularProgress';
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';

import SkipToMain from '../shared/components/SkipToMain';
import { touchLabsGoogleSessionConsumer } from '../shared/google/labsGoogleSessionConsumers';
import { LabsKeyboardShortcutsHost } from '../shared/keyboardShortcuts';
import { AppShellLayout } from '../shared/layout/AppShellLayout';
import { LabsUndoProvider } from '../shared/undo/LabsUndoContext';
import { LyreflyAppHeader } from './components/LyreflyAppHeader';
import { LyreflyDriveBackupProvider } from './context/LyreflyDriveBackupContext';
import { applyLyreflyRisoCubeCssVars } from './design/risoCubeTheme';
import { seedLyreflyE2eProjectIfEmpty } from './e2e/lyreflyE2eSeed';
import { useLyreflyUrlState } from './hooks/useLyreflyUrlState';
import { lyreflyKeyboardShortcutSections } from './keyboard/lyreflyKeyboardShortcuts';
import {
  lyreflyDrawHref,
  lyreflyGalleryHref,
  lyreflySketchHref,
  navigateLyreflyHash,
} from './routes/lyreflyHash';
import { createQuickSketch } from './studio/storage/lyreflyCanvasStorage';
import { BrandKitsSheet } from './studio/ui/BrandKitsSheet';
import { StudioShelf } from './studio/ui/StudioShelf';

// Lazy-load the Drawing Studio canvas engine and Collections viewer so the Shelf stays fast.
const DrawingStudio = lazy(() => import('./studio/ui/DrawingStudio'));
const LyreflyCollectionsView = lazy(() =>
  import('./components/LyreflyCollectionsView').then((m) => ({ default: m.LyreflyCollectionsView })),
);

function StudioLoadingFallback(): ReactElement {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100dvh',
      }}
      data-testid="lyrefly-loading"
    >
      <CircularProgress size={28} aria-label="Loading Lyrefly" />
    </div>
  );
}

function PocketSketchLauncher(): ReactElement {
  useEffect(() => {
    let active = true;
    void createQuickSketch().then(({ seed }) => {
      if (active) navigateLyreflyHash(lyreflySketchHref(seed.id, true));
    });
    return () => {
      active = false;
    };
  }, []);
  return <StudioLoadingFallback />;
}

export default function App(): ReactElement {
  const appRef = useRef<HTMLDivElement>(null);
  const { route } = useLyreflyUrlState();
  const [brandKitsOpen, setBrandKitsOpen] = useState(false);

  const e2eSeedRequested =
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('e2eSeed') === '1';
  const [e2eSeedReady, setE2eSeedReady] = useState(() => !e2eSeedRequested);

  useLayoutEffect(() => {
    if (appRef.current) applyLyreflyRisoCubeCssVars(appRef.current);
  }, []);

  useEffect(() => {
    touchLabsGoogleSessionConsumer('lyrefly');
    if (e2eSeedRequested) {
      // eslint-disable-next-line labs-effects/guard-async-effect -- test-only seed; the flag only ever turns on
      void seedLyreflyE2eProjectIfEmpty().finally(() => setE2eSeedReady(true));
    }
    if (!window.location.hash) {
      navigateLyreflyHash(lyreflyGalleryHref());
    }
  }, [e2eSeedRequested]);

  const isCanvasRoute =
    route.kind === 'draw' ||
    route.kind === 'sketch' ||
    route.kind === 'pocket' ||
    route.kind === 'project' ||
    route.kind === 'profile' ||
    route.kind === 'script';

  const effectiveBrandKitsOpen = brandKitsOpen || route.kind === 'accounts';
  const handleCloseBrandKits = (): void => {
    setBrandKitsOpen(false);
    if (route.kind === 'accounts') navigateLyreflyHash(lyreflyGalleryHref());
  };

  let content: ReactElement;
  if (!e2eSeedReady) {
    content = <StudioLoadingFallback />;
  } else if (route.kind === 'pocket') {
    content = <PocketSketchLauncher />;
  } else if (route.kind === 'sketch') {
    content = (
      <DrawingStudio
        key={`sketch:${route.seedId}:${route.pocket ? 'pocket' : 'std'}`}
        mode="sketch"
        sketchSeedId={route.seedId}
        pocketMode={Boolean(route.pocket)}
      />
    );
  } else if (route.kind === 'draw') {
    content = (
      <DrawingStudio
        key={`draw:${route.projectId}`}
        mode="comic"
        projectId={route.projectId}
        pageNodeId={route.pageNodeId}
        initialDrawer={route.drawer}
      />
    );
  } else if (route.kind === 'project') {
    const initialDrawer =
      route.stage === 'script'
        ? 'script'
        : route.stage === 'brainstorm'
          ? 'reference'
          : route.stage === 'publish'
            ? 'book'
            : undefined;
    content = (
      <DrawingStudio
        key={`project:${route.projectId}:${initialDrawer ?? 'canvas'}`}
        mode="comic"
        projectId={route.projectId}
        initialDrawer={initialDrawer}
      />
    );
  } else if (route.kind === 'script') {
    content = (
      <DrawingStudio
        key={`script:${route.projectId}`}
        mode="comic"
        projectId={route.projectId}
        initialDrawer="script"
      />
    );
  } else if (route.kind === 'profile') {
    content = (
      <DrawingStudio
        key={`profile:${route.projectId}`}
        mode="comic"
        projectId={route.projectId}
      />
    );
  } else if (route.kind === 'collections') {
    content = (
      <LyreflyCollectionsView
        collectionId={route.collectionId}
        onOpenProject={(id) => navigateLyreflyHash(lyreflyDrawHref(id))}
      />
    );
  } else {
    content = <StudioShelf onOpenBrandKits={() => setBrandKitsOpen(true)} />;
  }

  return (
    <LyreflyDriveBackupProvider>
      <LabsUndoProvider>
        <LabsKeyboardShortcutsHost sections={lyreflyKeyboardShortcutSections} theme="default">
          <div ref={appRef} className="lyrefly-app" data-testid="lyrefly-app" data-lyrefly-theme="risocube">
            <SkipToMain />
            {isCanvasRoute ? (
              <Suspense
                fallback={
                  <main id="main">
                    <StudioLoadingFallback />
                  </main>
                }
              >
                {content}
              </Suspense>
            ) : (
              <AppShellLayout
                rootClassName="lyrefly-layout app-shell-root"
                header={<LyreflyAppHeader onOpenBrandKits={() => setBrandKitsOpen(true)} />}
              >
                <main id="main">
                  <Suspense fallback={<StudioLoadingFallback />}>{content}</Suspense>
                </main>
              </AppShellLayout>
            )}
            <BrandKitsSheet open={effectiveBrandKitsOpen} onClose={handleCloseBrandKits} />
          </div>
        </LabsKeyboardShortcutsHost>
      </LabsUndoProvider>
    </LyreflyDriveBackupProvider>
  );
}
