'use client';

import { useRef } from 'react';
import { useOverlay } from '@/components/providers/useOverlay';
import { useTheme } from '@/components/providers/useTheme';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { DEFAULT_PALETTE, paletteName } from '@/lib/theme/palettes';
import { IconButton } from './IconButton';
import { PaletteGrid } from './PaletteGrid';

const MODES = [
  { id: 'light', label: 'Light', available: true },
  { id: 'dark', label: 'Dark', available: false },
  { id: 'system', label: 'System', available: false },
] as const;

export function ThemePicker() {
  const { theme, choosePalette } = useTheme();
  const { activeOverlay, setActiveOverlay } = useOverlay();
  const open = activeOverlay === 'theme';
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Safari doesn't focus buttons on click, so the trap can't restore focus itself.
  const close = () => {
    setActiveOverlay(null);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };
  useFocusTrap(open, panelRef, { onEscape: close });

  return (
    <div className="relative">
      <IconButton
        ref={triggerRef}
        label={`Theme: ${paletteName(theme.palette)}`}
        active={open}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setActiveOverlay(open ? null : 'theme')}
      >
        <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M4.098 19.902a3.75 3.75 0 005.304 0l6.401-6.402M6.75 21A3.75 3.75 0 013 17.25V4.125C3 3.504 3.504 3 4.125 3h5.25c.621 0 1.125.504 1.125 1.125v4.072M6.75 21a3.75 3.75 0 003.75-3.75V8.197M6.75 21h13.125c.621 0 1.125-.504 1.125-1.125v-5.25c0-.621-.504-1.125-1.125-1.125h-4.072M10.5 8.197l2.88-2.88c.438-.439 1.15-.439 1.59 0l3.712 3.713c.44.44.44 1.152 0 1.59l-2.879 2.88M6.75 17.25h.008v.008H6.75v-.008z" />
        </svg>
      </IconButton>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={close} aria-hidden="true" />
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Theme"
            className="absolute right-0 top-full z-50 mt-2 w-80 overflow-hidden rounded-lg border border-warm-border bg-surface-raised text-charcoal shadow-[var(--shadow-overlay)]"
          >
            <div className="flex items-center justify-between border-b border-warm-border px-4 py-3">
              <p className="text-sm font-semibold">Theme</p>
              <p className="text-2xs text-neutral-500">Saved to your account</p>
            </div>

            <div className="px-4 pt-3">
              <p className="text-3xs font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-500">Mode</p>
              <div role="radiogroup" aria-label="Mode" className="mt-1.5 flex overflow-hidden rounded-md border border-warm-border text-xs">
                {MODES.map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    role="radio"
                    aria-checked={mode.id === theme.mode}
                    aria-disabled={!mode.available}
                    tabIndex={mode.available ? 0 : -1}
                    onClick={(event) => { if (!mode.available) event.preventDefault(); }}
                    className="flex-1 py-1.5 text-center aria-checked:bg-[var(--color-primary-50)] aria-checked:font-semibold aria-disabled:cursor-not-allowed aria-disabled:text-neutral-500"
                  >
                    {mode.label}
                    {!mode.available && <span className="ml-1 text-3xs">soon</span>}
                  </button>
                ))}
              </div>
            </div>

            <div className="px-4 pb-4 pt-3">
              <p className="mb-1.5 text-3xs font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-500">Palette</p>
              <PaletteGrid value={theme.palette} onChange={(id) => void choosePalette(id)} />
            </div>

            <div className="border-t border-warm-border px-4 py-2.5">
              <button
                type="button"
                onClick={() => void choosePalette(DEFAULT_PALETTE)}
                className="text-xs font-medium text-neutral-600 hover:text-charcoal"
              >
                Reset to Paper gold
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
