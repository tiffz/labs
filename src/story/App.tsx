import React, { useEffect, useRef, useState } from 'react';
import SkipToMain from '../shared/components/SkipToMain';
import { useIsNarrowViewport, useIsTouchPointer } from '../shared/layout/useViewportMatch';
import type { StoryDNA } from './types';
import { GenerateStoryButton } from './components/GenerateStoryButton';
import { Sidebar } from './components/Sidebar';
import './styles/story.css';
import { createAppAnalytics } from '../shared/utils/analytics';
import type { FixedStoryHeaderProps } from './components/FixedStoryHeader';
import type { BeatChartProps } from './components/BeatChart';

const analytics = createAppAnalytics('story');

// Heavy parts of the story app (generator data, logline engine, beat chart
// visualization) are all deferred until the user asks to generate a story.
// That keeps the initial page weight near zero for the welcome screen.
//
// We deliberately avoid `React.lazy` + `<Suspense>` here: the first render
// after `setStoryDNA` would briefly show a second "Loading story…" fallback
// while the component chunks finished loading, on top of the "Generating
// story…" indicator — a confusing double spinner. Instead we imperatively
// import the chunks, warm them in the background after mount, and gate the
// render on both the data AND the components being in hand. Result: one
// loading indicator, and the result panel appears in a single frame.

type StoryGeneratorModule = typeof import('./data/storyGenerator');
type LoglineMappingModule = typeof import('./kimberly/logline-element-mapping');
type LoglinesModule = typeof import('./kimberly/loglines');

type StoryEngine = {
  generator: StoryGeneratorModule;
  mapping: LoglineMappingModule;
  loglines: LoglinesModule;
};

type StoryComponents = {
  FixedStoryHeader: React.FC<FixedStoryHeaderProps>;
  BeatChart: React.FC<BeatChartProps>;
};

let enginePromise: Promise<StoryEngine> | null = null;
function loadEngine(): Promise<StoryEngine> {
  if (!enginePromise) {
    enginePromise = Promise.all([
      import('./data/storyGenerator'),
      import('./kimberly/logline-element-mapping'),
      import('./kimberly/loglines'),
    ]).then(([generator, mapping, loglines]) => ({ generator, mapping, loglines }));
  }
  return enginePromise;
}

let componentsPromise: Promise<StoryComponents> | null = null;
function loadComponents(): Promise<StoryComponents> {
  if (!componentsPromise) {
    componentsPromise = Promise.all([
      import('./components/FixedStoryHeader'),
      import('./components/BeatChart'),
    ]).then(([headerMod, chartMod]) => ({
      FixedStoryHeader: headerMod.FixedStoryHeader,
      BeatChart: chartMod.BeatChart,
    }));
  }
  return componentsPromise;
}

/** Kick off both downloads without waiting — safe to call multiple times. */
function warmupStoryApp(): void {
  void loadEngine();
  void loadComponents();
}

const App: React.FC = () => {
  const [storyDNA, setStoryDNA] = useState<StoryDNA | null>(null);
  const [selectedGenre, setSelectedGenre] = useState('Random');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [components, setComponents] = useState<StoryComponents | null>(null);
  const closeMobileNav = () => setMobileNavOpen(false);
  /** Below Tailwind's `md`, the genres are behind the menu button. */
  const sidebarIsDrawer = useIsNarrowViewport(767);
  const touch = useIsTouchPointer();

  // After first paint of the welcome screen, kick off both downloads in the
  // background so that by the time the user clicks "Generate Story" the
  // generator data + lazy component code is already cached. This
  // is the main reason post-lazy loading had felt slower than before: we
  // used to ship everything in the main chunk, but deferring it without
  // warming meant clicking generate always blocked on a cold fetch.
  const didPrefetchRef = useRef(false);
  useEffect(() => {
    if (didPrefetchRef.current) return;
    didPrefetchRef.current = true;
    const idle =
      (window as unknown as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback ??
      ((cb: () => void) => window.setTimeout(cb, 300));
    idle(() => { warmupStoryApp(); });
  }, []);

  // Escape hatch: if the user moves toward the Generate button before the
  // idle warmup has fired (fast click, slow idle), force the downloads to
  // start now.
  const handleGenerateIntent = () => { warmupStoryApp(); };

  const handleGenerate = async (genre: string = selectedGenre) => {
    setIsGenerating(true);
    try {
      const [{ generator }, comps] = await Promise.all([
        loadEngine(),
        loadComponents(),
      ]);
      const newDNA = generator.generateStoryDNA(genre, 'Random');
      setComponents(comps);
      setStoryDNA(newDNA);
      analytics.trackEvent('generate', { genre });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleReroll = async (rerollId: string) => {
    if (!storyDNA) return;
    analytics.trackEvent('reroll', { section: rerollId });
    const { generator, mapping, loglines } = await loadEngine();
    const { generateStoryDNA, getNewSuggestion } = generator;
    const { regenerateElement, getLoglineProperty } = mapping;
    const { regenerateLoglineFromElements } = loglines;
    const asRegenerationElements = (
      elements: Record<string, string>,
    ): Parameters<typeof regenerateLoglineFromElements>[5] => (
      elements as unknown as Parameters<typeof regenerateLoglineFromElements>[5]
    );

    // Handle genre reroll - regenerate entire story
    if (rerollId === 'genre') {
      const newDNA = generateStoryDNA('Random', 'Random');
      setStoryDNA(newDNA);
      return;
    }
    
    // Handle theme reroll - regenerate entire story with new theme
    if (rerollId === 'theme') {
      const newDNA = generateStoryDNA(storyDNA.genre, 'Random');
      setStoryDNA(newDNA);
      return;
    }

    // Check if this is a genre element that maps to logline elements
    const loglineProperty = getLoglineProperty(storyDNA.genre, rerollId);
    
    if (loglineProperty && storyDNA.loglineElements) {
      // This is a genre element - regenerate it and update the logline
      const updatedDNA = { ...storyDNA };
      const regeneratedData = regenerateElement(storyDNA.genre, rerollId);
      
      if (regeneratedData) {
        // Update loglineElements with the regenerated data
        updatedDNA.loglineElements = {
          ...updatedDNA.loglineElements,
          [loglineProperty]: regeneratedData
        };
        
        // Regenerate the logline using the UPDATED elements (not generating new ones)
        updatedDNA.logline = regenerateLoglineFromElements(
          updatedDNA.genre,
          updatedDNA.heroName,
          updatedDNA.bStoryCharacterName,
          updatedDNA.hero.split(', ')[1] || '', // hero identity
          updatedDNA.theme,
          asRegenerationElements(updatedDNA.loglineElements) // Use the updated elements
        );
        
        // Clear the cached content for this element (create new object to trigger React update)
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { [rerollId]: _, ...remainingContent } = updatedDNA.generatedContent;
        updatedDNA.generatedContent = remainingContent;
        
        // Also update any core DNA fields that map to this logline element
        if (loglineProperty === 'incompleteness' || loglineProperty === 'sin' || 
            loglineProperty === 'obsession' || loglineProperty === 'desire' ||
            loglineProperty === 'wrongWay' || loglineProperty === 'rebelliousNature' ||
            loglineProperty === 'gift' || loglineProperty === 'underestimation') {
          updatedDNA.flaw = updatedDNA.loglineElements[loglineProperty];
        }
        if (loglineProperty === 'situation' || loglineProperty === 'monster' ||
            loglineProperty === 'journey' || loglineProperty === 'consequence' ||
            loglineProperty === 'suddenEvent' || loglineProperty === 'group' ||
            loglineProperty === 'establishment' || loglineProperty === 'mystery') {
          updatedDNA.nemesis = updatedDNA.loglineElements[loglineProperty];
        }
      }
      
      setStoryDNA(updatedDNA);
      return;
    }

    // Handle core element rerolls (hero, flaw, nemesis, etc.)
    const newContent = getNewSuggestion(rerollId, storyDNA);
    const updatedDNA = { ...storyDNA };
    
    if (rerollId === 'hero') {
      updatedDNA.hero = newContent;
      const namePart = newContent.split(',')[0];
      updatedDNA.heroName = namePart;
      
      // Regenerate logline using existing elements, just with new hero name
      updatedDNA.logline = regenerateLoglineFromElements(
        updatedDNA.genre,
        namePart,
        updatedDNA.bStoryCharacterName,
        newContent.split(', ')[1] || '',
        updatedDNA.theme,
        asRegenerationElements(updatedDNA.loglineElements)
      );
      
      // Clear all generated content that uses the hero name
      updatedDNA.generatedContent = {};
    } else if (rerollId === 'flaw') {
      updatedDNA.flaw = newContent;
      
      // For flaw, we need to check if it's a logline element property
      // and update the loglineElements accordingly
      let flawProperty = null;
      if (updatedDNA.genre === 'Buddy Love') flawProperty = 'incompleteness';
      else if (updatedDNA.genre === 'Monster in the House') flawProperty = 'sin';
      else if (updatedDNA.genre === 'Golden Fleece') flawProperty = 'obsession';
      else if (updatedDNA.genre === 'Out of the Bottle') flawProperty = 'desire';
      else if (updatedDNA.genre === 'Rites of Passage') flawProperty = 'wrongWay';
      else if (updatedDNA.genre === 'Whydunit') flawProperty = 'obsession';
      else if (updatedDNA.genre === 'Fool Triumphant') flawProperty = 'underestimation';
      else if (updatedDNA.genre === 'Institutionalized') flawProperty = 'rebelliousNature';
      else if (updatedDNA.genre === 'Superhero') flawProperty = 'gift';
      
      if (flawProperty && updatedDNA.loglineElements) {
        updatedDNA.loglineElements = {
          ...updatedDNA.loglineElements,
          [flawProperty]: newContent
        };
      }
      
      // Regenerate logline using updated elements
      updatedDNA.logline = regenerateLoglineFromElements(
        updatedDNA.genre,
        updatedDNA.heroName,
        updatedDNA.bStoryCharacterName,
        updatedDNA.hero.split(', ')[1] || '',
        updatedDNA.theme,
        asRegenerationElements(updatedDNA.loglineElements)
      );
    } else if (rerollId === 'nemesis') {
      updatedDNA.nemesis = newContent;
      const namePart = newContent.split(',')[0];
      updatedDNA.nemesisName = namePart;
      
      // For nemesis, check if it's a logline element property
      let nemesisProperty = null;
      if (updatedDNA.genre === 'Monster in the House') nemesisProperty = 'monster';
      else if (updatedDNA.genre === 'Buddy Love') nemesisProperty = 'situation';
      else if (updatedDNA.genre === 'Golden Fleece') nemesisProperty = 'journey';
      else if (updatedDNA.genre === 'Out of the Bottle') nemesisProperty = 'consequence';
      else if (updatedDNA.genre === 'Dude with a Problem') nemesisProperty = 'suddenEvent';
      else if (updatedDNA.genre === 'Whydunit') nemesisProperty = 'mystery';
      else if (updatedDNA.genre === 'Fool Triumphant') nemesisProperty = 'establishment';
      else if (updatedDNA.genre === 'Institutionalized') nemesisProperty = 'group';
      else if (updatedDNA.genre === 'Superhero') nemesisProperty = 'villain';
      
      if (nemesisProperty && updatedDNA.loglineElements) {
        updatedDNA.loglineElements = {
          ...updatedDNA.loglineElements,
          [nemesisProperty]: newContent
        };
      }
      
      // Regenerate logline using updated elements
      updatedDNA.logline = regenerateLoglineFromElements(
        updatedDNA.genre,
        updatedDNA.heroName,
        updatedDNA.bStoryCharacterName,
        updatedDNA.hero.split(', ')[1] || '',
        updatedDNA.theme,
        asRegenerationElements(updatedDNA.loglineElements)
      );
      
      // Clear generated content that uses the nemesis name
      updatedDNA.generatedContent = Object.fromEntries(
        Object.entries(updatedDNA.generatedContent).filter(
          ([key]) => !key.includes('Nemesis') && !key.includes('BadGuysCloseIn') && !key.includes('Finale')
        )
      );
    } else {
      // Store the new content in the generatedContent cache
      updatedDNA.generatedContent = {
        ...updatedDNA.generatedContent,
        [rerollId]: newContent,
      };
    }
    
    setStoryDNA(updatedDNA);
  };

  return (
    <div className="min-h-screen bg-linear-to-br from-orange-50/60 via-pink-50/30 to-purple-50/40">
      <SkipToMain />
      <header
        className="sticky top-0 z-40 flex h-[52px] shrink-0 items-center gap-3 border-b border-orange-200/90 bg-linear-to-r from-white via-orange-50/40 to-white px-3 shadow-[0_1px_0_rgba(251,146,60,0.12)] backdrop-blur-md md:hidden"
        role="banner"
      >
        <button
          type="button"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-orange-200/80 bg-white/90 text-orange-800 shadow-xs ring-1 ring-orange-100/80 transition hover:border-orange-300 hover:bg-orange-50/90 hover:text-orange-900 active:scale-[0.98]"
          aria-label="Open menu"
          aria-expanded={mobileNavOpen}
          onClick={() => setMobileNavOpen(true)}
        >
          <span className="material-symbols-outlined text-[22px]" aria-hidden>
            menu
          </span>
        </button>
        <span className="min-w-0 truncate font-bold tracking-tight text-slate-900">Save the Cat</span>
      </header>

      {mobileNavOpen ? (
        <button
          type="button"
          className="fixed inset-0 z-45 bg-slate-900/45 backdrop-blur-[2px] transition-opacity md:hidden"
          aria-label="Close menu"
          onClick={closeMobileNav}
        />
      ) : null}

      <Sidebar
        selectedGenre={selectedGenre}
        onGenreChange={setSelectedGenre}
        onGenerate={() => handleGenerate()}
        onGenerateIntent={handleGenerateIntent}
        hasStory={storyDNA !== null}
        mobileOpen={mobileNavOpen}
        onMobileClose={closeMobileNav}
      />

      <div className="ml-0 md:ml-80">
        {storyDNA && components ? (
          <>
            <components.FixedStoryHeader dna={storyDNA} onReroll={handleReroll} />

            <main id="main" className="px-3 py-4 sm:px-6 sm:py-6">
              <components.BeatChart dna={storyDNA} onReroll={handleReroll} />
            </main>
          </>
        ) : isGenerating ? (
          <main id="main" className="flex min-h-[calc(100dvh-52px)] items-center justify-center md:min-h-screen text-slate-500">
            Generating story…
          </main>
        ) : (
          <div className="flex min-h-[calc(100dvh-52px)] items-center justify-center md:min-h-screen">
            <div className="max-w-md px-4 text-center sm:px-6">
              <img
                src="/icons/cat-android.png"
                alt="Save the Cat"
                className="mx-auto mb-6 h-32 w-32"
                width={128}
                height={128}
                decoding="async"
              />
              <h2 className="mb-4 text-2xl font-bold text-slate-800 sm:text-3xl">
                Welcome to Save the Cat!
              </h2>
              <p className="mb-6 text-base text-slate-600 sm:text-lg">
                {sidebarIsDrawer
                  ? 'Get a random plot with the 15-beat Save the Cat! structure. Open the menu to pick a genre.'
                  : `Pick a genre, then ${touch ? 'tap' : 'click'} Generate Story for a random plot with the 15-beat Save the Cat! structure.`}
              </p>
              {sidebarIsDrawer ? (
                <GenerateStoryButton
                  onClick={() => void handleGenerate()}
                  onIntent={handleGenerateIntent}
                />
              ) : null}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default App;

