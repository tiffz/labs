import { lazy, Suspense } from 'react';
import CorpApp from './App';

const WontFix = lazy(() => import('./wontfix/WontFix'));

/** `/corp/?prototype` plays the one-floor Won't Fix prototype. The plain URL is the original game. */
export default function CorpRoot() {
  if (!new URLSearchParams(window.location.search).has('prototype'))
    return <CorpApp />;
  return (
    <Suspense fallback={null}>
      <WontFix />
    </Suspense>
  );
}
