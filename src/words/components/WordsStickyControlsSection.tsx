import type { RefObject } from 'react';
import { useCallback, useRef } from 'react';
import { useFocusMenuOnOpen } from '../../shared/a11y/useFocusMenuOnOpen';
import { useLabsDisclosureMenu } from '../../shared/a11y/useLabsDisclosureMenu';
import LabsDisclosureChevron from '../../shared/components/LabsDisclosureChevron';
import { useIsNarrowViewport } from '../../shared/layout/useViewportMatch';
import type { WordRhythmGenerationSettings } from '../utils/prosodyEngine';
import type { RandomizeMode } from '../utils/randomizeModes';
import { RANDOMIZE_MODE_OPTIONS } from '../utils/randomizeModes';
import { WORDS_PHONE_MAX_WIDTH_PX } from '../utils/wordsLayout';
import WordsGenerationSettingsPanel from './WordsGenerationSettingsPanel';
import WordsRandomizeMenuPopover from './WordsRandomizeMenuPopover';
import WordsPlaybackRail from './WordsPlaybackRail';

export type WordsStickyControlsSectionProps = {
  sectionRef: RefObject<HTMLElement | null>;
  isStuck: boolean;
  randomizeButtonRef: RefObject<HTMLDivElement | null>;
  randomizeMenuOpen: boolean;
  selectedRandomizeMode: RandomizeMode;
  /** Run a mode once, or the selected one. */
  onRandomize: (mode?: RandomizeMode) => void;
  onToggleRandomizeMenu: () => void;
  onCloseRandomizeMenu: () => void;
  onSelectRandomizeMode: (mode: RandomizeMode) => void;
  generationButtonRef: RefObject<HTMLButtonElement | null>;
  generationMenuRef: RefObject<HTMLDivElement | null>;
  generationMenuOpen: boolean;
  onToggleGenerationMenu: () => void;
  generationSettings: WordRhythmGenerationSettings;
  onResetGenerationSettings: () => void;
  onSelectAllRules: () => void;
  onClearAllRules: () => void;
  onSetRule: React.ComponentProps<typeof WordsGenerationSettingsPanel>['onSetRule'];
  onSetNoteValueBias: React.ComponentProps<typeof WordsGenerationSettingsPanel>['onSetNoteValueBias'];
  onSetStressAlignment: React.ComponentProps<typeof WordsGenerationSettingsPanel>['onSetStressAlignment'];
  onSetWordStartAlignment: React.ComponentProps<typeof WordsGenerationSettingsPanel>['onSetWordStartAlignment'];
  onGenerationSettingsChange: React.ComponentProps<typeof WordsGenerationSettingsPanel>['onSettingsChange'];
  playbackRailProps: React.ComponentProps<typeof WordsPlaybackRail>;
};

export default function WordsStickyControlsSection({
  sectionRef,
  isStuck,
  randomizeButtonRef,
  randomizeMenuOpen,
  selectedRandomizeMode,
  onRandomize,
  onToggleRandomizeMenu,
  onCloseRandomizeMenu,
  onSelectRandomizeMode,
  generationButtonRef,
  generationMenuRef,
  generationMenuOpen,
  onToggleGenerationMenu,
  generationSettings,
  onResetGenerationSettings,
  onSelectAllRules,
  onClearAllRules,
  onSetRule,
  onSetNoteValueBias,
  onSetStressAlignment,
  onSetWordStartAlignment,
  onGenerationSettingsChange,
  playbackRailProps,
}: WordsStickyControlsSectionProps) {
  const isPhone = useIsNarrowViewport(WORDS_PHONE_MAX_WIDTH_PX);
  const randomizeMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const randomizeDisclosure = useLabsDisclosureMenu({ menuId: 'words-randomize-mode-menu' });
  const generationDisclosure = useLabsDisclosureMenu({
    menuId: 'words-generation-settings-menu',
    hasPopup: 'dialog',
  });

  useFocusMenuOnOpen(generationMenuOpen, generationMenuRef);

  const closeRandomizeMenu = useCallback(() => {
    onCloseRandomizeMenu();
    randomizeMenuTriggerRef.current?.focus();
  }, [onCloseRandomizeMenu]);

  const setRandomizeMenuTrigger = (element: HTMLButtonElement | null) => {
    randomizeMenuTriggerRef.current = element;
    // Phones open the generation settings from this menu, so focus returns here when they close.
    if (isPhone) generationButtonRef.current = element;
  };

  const randomizeTriggerA11y =
    randomizeDisclosure.getTriggerA11yProps(randomizeMenuOpen);
  const generationTriggerA11y =
    generationDisclosure.getTriggerA11yProps(generationMenuOpen);

  return (
    <section
      ref={sectionRef}
      className={`words-sticky-controls${isStuck ? ' is-stuck' : ''}`}
    >
      <div className="words-regenerate-row">
        <div className="words-randomize-anchor">
          <div className="words-split-button" ref={randomizeButtonRef}>
            <button
              className="words-button words-split-action"
              type="button"
              onClick={() => onRandomize()}
            >
              Randomize
            </button>
            <button
              {...randomizeTriggerA11y}
              ref={setRandomizeMenuTrigger}
              className="words-button words-split-menu-trigger"
              type="button"
              aria-label={
                isPhone ? 'More ways to randomize' : 'Choose randomization mode'
              }
              onClick={onToggleRandomizeMenu}
            >
              {isPhone
                ? null
                : RANDOMIZE_MODE_OPTIONS.find(
                    (o) => o.mode === selectedRandomizeMode
                  )?.label}
              <LabsDisclosureChevron open={randomizeMenuOpen} />
            </button>
          </div>
          <WordsRandomizeMenuPopover
            open={randomizeMenuOpen}
            anchorEl={randomizeButtonRef.current}
            onClose={closeRandomizeMenu}
            menuId={randomizeDisclosure.menuId}
            // The bar has no room to say which mode is set, so on a phone a mode runs instead.
            activeMode={isPhone ? undefined : selectedRandomizeMode}
            onSelect={isPhone ? onRandomize : onSelectRandomizeMode}
            onOpenGenerationSettings={
              isPhone
                ? () => {
                    onCloseRandomizeMenu();
                    onToggleGenerationMenu();
                  }
                : undefined
            }
          />
        </div>
        <div className="words-generation-anchor">
          {isPhone ? null : (
            <button
              ref={generationButtonRef}
              {...generationTriggerA11y}
              className={`words-button words-gear-button${generationMenuOpen ? ' is-open' : ''}`}
              type="button"
              aria-label="Generation settings"
              onClick={onToggleGenerationMenu}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                settings
              </span>
            </button>
          )}
          {generationMenuOpen ? (
            <div ref={generationMenuRef}>
              <WordsGenerationSettingsPanel
                menuId={generationDisclosure.menuId}
                settings={generationSettings}
                onReset={onResetGenerationSettings}
                onSelectAll={onSelectAllRules}
                onClearAll={onClearAllRules}
                onSetRule={onSetRule}
                onSetNoteValueBias={onSetNoteValueBias}
                onSetStressAlignment={onSetStressAlignment}
                onSetWordStartAlignment={onSetWordStartAlignment}
                onSettingsChange={onGenerationSettingsChange}
              />
            </div>
          ) : null}
        </div>
      </div>
      <WordsPlaybackRail {...playbackRailProps} />
    </section>
  );
}
