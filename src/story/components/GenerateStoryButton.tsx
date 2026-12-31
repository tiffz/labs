import React from 'react';

interface GenerateStoryButtonProps {
  onClick: () => void;
  /**
   * Fires on hover and focus, so the app can warm up the generator data + component chunks before
   * the click lands. Cheap to call repeatedly (downloads are memoised).
   */
  onIntent?: () => void;
}

export const GenerateStoryButton: React.FC<GenerateStoryButtonProps> = ({ onClick, onIntent }) => (
  <button
    type="button"
    onClick={onClick}
    onPointerEnter={onIntent}
    onFocus={onIntent}
    className="w-full bg-linear-to-br from-orange-500 via-orange-500 to-pink-500/80 hover:from-orange-600 hover:via-orange-600 hover:to-pink-600/80 text-white font-bold py-2.5 px-6 rounded-lg text-base transition-all duration-200 focus:outline-hidden focus:ring-2 focus:ring-orange-400 focus:ring-offset-2 shadow-xs hover:shadow-md"
  >
    Generate Story
  </button>
);
