'use client';

import { useId } from 'react';
import type { ThemeMode } from '@/lib/theme/theme';
import { usePickerRadios, type PickerChange } from './usePickerRadios';

const MODES = [
  { id: 'light', label: 'Light', icon: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0Z' },
  { id: 'dark', label: 'Dark', icon: 'M21 14A9 9 0 0 1 10 3a9.1 9.1 0 1 0 11 11Z' },
  { id: 'system', label: 'System', icon: 'M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM12 17v4m-4 0h8' },
] as const;

export function ModeRadioGroup({ value, onChange }: { value: ThemeMode; onChange: PickerChange<ThemeMode> }) {
  const labelId = useId();
  const radio = usePickerRadios(MODES, value, onChange);
  return (
    <div role="radiogroup" aria-labelledby={labelId}>
      <p id={labelId} className="mb-2 text-sm font-semibold">Appearance</p>
      <div className="grid grid-cols-3 gap-1 rounded-md bg-muted-bg p-1">
        {MODES.map(({ id, label, icon }) => (
          <label key={id} className="relative">
            <input {...radio(id)} aria-label={id === 'system' ? 'Match system' : undefined} />
            <span className="tp-mode dashboard-touch flex items-center justify-center gap-1.5 rounded-sm py-2 text-xs">
              <svg aria-hidden="true" className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
                <path d={icon} />
              </svg>
              {label}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
