import React from 'react';
import { SubtitleCue, SubtitlePreset, SubtitleDisplayMode } from '../types';

interface SubtitleOverlayProps {
  currentTime: number;
  cues: SubtitleCue[];
  preset: SubtitlePreset;
  displayMode: SubtitleDisplayMode;
  bottomOffsetPercent?: number;
}

export const SubtitleOverlay: React.FC<SubtitleOverlayProps> = ({
  currentTime,
  cues,
  preset,
  displayMode,
  bottomOffsetPercent = 6,
}) => {
  // Find cues matching currentTime
  // Include small buffer so subtitles don't jitter
  const activeCues = cues.filter(
    (cue) => currentTime >= cue.start && currentTime <= cue.end + 0.1
  );

  if (activeCues.length === 0) {
    return null;
  }

  return (
    <div
      className="absolute left-0 right-0 pointer-events-none flex flex-col items-center justify-end z-20 px-6 transition-all duration-150"
      style={{ bottom: `${bottomOffsetPercent}%` }}
    >
      {activeCues.map((cue) => {
        const hasZh = Boolean(cue.textZh && cue.textZh.trim().length > 0);
        const hasEn = Boolean(cue.textEn && cue.textEn.trim().length > 0);

        // Determine what to show based on displayMode
        const showZh = (displayMode === 'bilingual' || displayMode === 'zh-only') && hasZh;
        const showEn = (displayMode === 'bilingual' || displayMode === 'en-only' || !hasZh) && hasEn;

        return (
          <div
            key={cue.id}
            className={`sub-preset-${preset} max-w-[90%] my-1 transition-all select-none`}
          >
            {/* Chinese subtitle line */}
            {showZh && (
              <div className="sub-zh whitespace-pre-line leading-snug">
                {cue.textZh}
              </div>
            )}

            {/* English subtitle line */}
            {showEn && (
              <div className="sub-en whitespace-pre-line leading-snug">
                {cue.textEn}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
