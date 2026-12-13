import React from 'react';
import AppTooltip from '../../shared/components/AppTooltip';
import DiceIcon from '../../shared/components/DiceIcon';

interface GeneratedChipProps {
  rerollId: string;
  content: string;
  onReroll: (rerollId: string) => void;
  compact?: boolean;
  inline?: boolean;
}

export const GeneratedChip: React.FC<GeneratedChipProps> = ({ 
  rerollId, 
  content, 
  onReroll,
  compact = false,
  inline = false
}) => {
  const containerClass = inline
    ? "inline-flex items-center gap-1 bg-linear-to-br from-orange-50/60 via-white to-pink-50/40 border border-orange-200 rounded-md px-1.5 py-0.5 shadow-xs"
    : compact
    ? "inline-flex items-center gap-1.5 bg-linear-to-br from-orange-50/60 via-white to-pink-50/40 border border-orange-200 rounded-lg px-2 py-1 shadow-xs"
    : "inline-flex items-center gap-1.5 bg-linear-to-br from-orange-50/60 via-white to-pink-50/40 border border-orange-200 rounded-lg px-2 py-1 shadow-xs";
  
  const buttonClass = inline
    ? "flex items-center justify-center w-4 h-4 pointer-coarse:w-6 pointer-coarse:h-6 shrink-0 rounded-sm bg-linear-to-br from-orange-50/90 to-pink-50/80 text-orange-500 hover:text-orange-600 hover:from-orange-100/90 hover:to-pink-100/80 transition-all duration-150 focus:outline-hidden focus:ring-1 focus:ring-orange-400 shadow-xs"
    : compact
    ? "flex items-center justify-center w-4 h-4 pointer-coarse:w-6 pointer-coarse:h-6 shrink-0 rounded-sm bg-linear-to-br from-orange-50/90 to-pink-50/80 text-orange-500 hover:text-orange-600 hover:from-orange-100/90 hover:to-pink-100/80 transition-all duration-150 focus:outline-hidden focus:ring-1 focus:ring-orange-400 shadow-xs"
    : "flex items-center justify-center w-5 h-5 pointer-coarse:w-6 pointer-coarse:h-6 shrink-0 rounded-sm bg-linear-to-br from-orange-50/90 to-pink-50/80 text-orange-500 hover:text-orange-600 hover:from-orange-100/90 hover:to-pink-100/80 transition-all duration-150 focus:outline-hidden focus:ring-1 focus:ring-orange-400 shadow-xs";
  
  const textClass = inline
    ? "text-xs font-medium text-slate-700"
    : compact
    ? "text-xs font-medium text-slate-700"
    : "text-xs font-medium text-slate-700";
  
  const iconSize = inline ? 12 : compact ? 12 : 14;

  return (
    <div className={containerClass}>
      <AppTooltip title="Reroll this element">
        <button
          className={`${buttonClass} self-start`}
          onClick={() => onReroll(rerollId)}
          aria-label={`Reroll ${rerollId}`}
        >
          <DiceIcon variant="single" size={iconSize} opacity={0.8} />
        </button>
      </AppTooltip>
      <span className={textClass}>{content}</span>
    </div>
  );
};

