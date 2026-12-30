import { lazy, Suspense, useRef, type ComponentType } from 'react';
import { runWithHandledChunkImport } from '../../shared/utils/labsCrashLog';
import { useLyricScoreSpace } from '../hooks/useLyricScoreSpace';
import type { VexLyricScoreProps } from './VexLyricScore';

function ScoreLoadFailed() {
  return (
    <p className="words-score-failed" role="alert">
      Could not load the score. Check your connection and refresh the page.
    </p>
  );
}

// VexFlow is ~185 KB gzipped, so the lyrics and controls paint without it. If it fails, the lyrics
// stay on screen: a rejected import would reload the page or replace it with the crash screen.
const VexLyricScore = lazy<ComponentType<VexLyricScoreProps>>(() =>
  runWithHandledChunkImport(() => import('./VexLyricScore')).then(
    (module) => module,
    (error: unknown) => {
      console.error('The score failed to load', error);
      return { default: ScoreLoadFailed };
    }
  )
);

function LyricScoreSpace({
  rhythm,
  hitMap,
  zoomLevel = 1,
}: Pick<VexLyricScoreProps, 'rhythm' | 'hitMap' | 'zoomLevel'>) {
  const containerRef = useRef<HTMLDivElement>(null);
  useLyricScoreSpace(containerRef, rhythm, hitMap, zoomLevel);
  return <div className="words-vex-score" ref={containerRef} />;
}

/** One section's score. Holds the score's space until the notation library arrives. */
export default function LyricScore(props: VexLyricScoreProps) {
  return (
    <Suspense
      fallback={
        <LyricScoreSpace rhythm={props.rhythm} hitMap={props.hitMap} zoomLevel={props.zoomLevel} />
      }
    >
      <VexLyricScore {...props} />
    </Suspense>
  );
}
