'use client';

import { useId } from 'react';
import { THEME_PREVIEWS } from '@/lib/theme/previews.generated';
import { THEMES, type ThemeId } from '@/lib/theme/recipes';
import type { ResolvedMode } from '@/lib/theme/theme';
import { MiniPage } from './MiniPage';
import { usePickerRadios, type PickerChange } from './usePickerRadios';

interface LookTilesProps {
  value: ThemeId;
  mode: ResolvedMode;
  touchFirst: boolean;
  onChange: PickerChange<ThemeId>;
}

export function LookTiles({ value, mode, touchFirst, onChange }: LookTilesProps) {
  const available = THEMES.filter(theme => !touchFirst || !theme.desktopOnly);
  const standard = available.filter(theme => !theme.special);
  const special = available.filter(theme => theme.special);
  const labelId = useId();
  const radio = usePickerRadios([...standard, ...special], value, onChange);

  function grid(looks: typeof THEMES) {
    return (
      <div className="grid grid-cols-4 gap-3">
        {looks.map(({ id, label, summary }) => (
          <label key={id} className="relative min-w-0" title={summary}>
            <input {...radio(id)} />
            <span className="tp-tile">
              <MiniPage preview={THEME_PREVIEWS[id][mode]} />
              <span>{label}</span>
              <svg className="tp-check" aria-hidden="true" viewBox="0 0 16 16" fill="none">
                <path d="m4 8 3 3 5-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </label>
        ))}
      </div>
    );
  }

  return (
    <div role="radiogroup" aria-labelledby={labelId}>
      <p id={labelId} className="mb-3 text-sm font-semibold">Theme</p>
      {grid(standard)}
      {special.length > 0 && (
        <>
          <p aria-hidden="true" className="mb-3 mt-4 border-t border-warm-border pt-3 text-sm font-semibold">Special</p>
          {grid(special)}
        </>
      )}
    </div>
  );
}
