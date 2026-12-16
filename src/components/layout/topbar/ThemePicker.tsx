'use client';

import { useId, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { useOverlay } from '@/components/providers/useOverlay';
import { useTheme } from '@/components/providers/useTheme';
import { effectiveTheme, isTouchFirstDevice } from '@/lib/theme/dom';
import { THEMES } from '@/lib/theme/recipes';
import { IconButton } from './IconButton';
import { ModeRadioGroup } from './ModeRadioGroup';
import { LookTiles } from './LookTiles';
import '@/app/theme/picker.css';

const MODE_LABEL = { light: 'Light', dark: 'Dark', system: 'Match system' };
const serverTouchFirst = () => false;

function watchPointer(change: () => void) {
  const coarse = window.matchMedia?.('(pointer: coarse)');
  coarse?.addEventListener('change', change);
  return () => coarse?.removeEventListener('change', change);
}

export function ThemePicker() {
  const { theme, resolvedMode, chooseTheme, chooseMode, setPickerOpen, flush } = useTheme();
  const touchFirst = useSyncExternalStore(watchPointer, isTouchFirstDevice, serverTouchFirst);
  const applied = effectiveTheme(theme, touchFirst);
  const current = THEMES.find(({ id }) => id === applied)!;
  const { activeOverlay, setActiveOverlay } = useOverlay();
  const open = activeOverlay === 'theme';
  const panelId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const tabbing = useRef(false);

  useLayoutEffect(() => {
    if (!open) return;
    setPickerOpen(true);
    panelRef.current?.querySelector<HTMLInputElement>('input:checked')?.focus({ preventScroll: true });
    function outside(event: PointerEvent) {
      tabbing.current = false;
      if (event.target instanceof Element && event.target.closest('.toast-region')) return;
      if (event.target instanceof Node && !panelRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target)) {
        setActiveOverlay(null);
      }
    }
    document.addEventListener('pointerdown', outside, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      setPickerOpen(false);
      void flush();
    };
  }, [open, setActiveOverlay, setPickerOpen, flush]);

  return (
    <div className="relative">
      <IconButton
        ref={triggerRef}
        label={`Theme: ${current.label}, ${MODE_LABEL[theme.mode]}. Choose a theme.`}
        active={open}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setActiveOverlay(open ? null : 'theme')}
        onKeyDown={event => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setActiveOverlay('theme');
          }
        }}
      >
        <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M4.098 19.902a3.75 3.75 0 005.304 0l6.401-6.402M6.75 21A3.75 3.75 0 013 17.25V4.125C3 3.504 3.504 3 4.125 3h5.25c.621 0 1.125.504 1.125 1.125v4.072M6.75 21a3.75 3.75 0 003.75-3.75V8.197M6.75 21h13.125c.621 0 1.125-.504 1.125-1.125v-5.25c0-.621-.504-1.125-1.125-1.125h-4.072M10.5 8.197l2.88-2.88c.438-.439 1.15-.439 1.59 0l3.712 3.713c.44.44.44 1.152 0 1.59l-2.879 2.88M6.75 17.25h.008v.008H6.75v-.008z" />
        </svg>
      </IconButton>

      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label="Appearance and theme"
          data-theme-panel
          tabIndex={-1}
          className="fixed right-2 top-[4.5rem] z-50 grid max-h-[calc(100dvh-5rem)] w-[344px] max-w-[calc(100vw-1rem)] gap-4 overflow-y-auto rounded-md border border-warm-border bg-surface-overlay p-4 text-ink shadow-[var(--shadow-overlay)] sm:absolute sm:right-0 sm:top-full sm:mt-2"
          onKeyDown={event => {
            tabbing.current = event.key === 'Tab';
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setActiveOverlay(null);
              triggerRef.current?.focus();
            }
          }}
          onBlur={event => {
            if (tabbing.current && !event.currentTarget.contains(event.relatedTarget)) setActiveOverlay(null);
            tabbing.current = false;
          }}
        >
          <ModeRadioGroup value={theme.mode} onChange={chooseMode} />
          <LookTiles value={current.id} mode={resolvedMode} touchFirst={touchFirst} onChange={chooseTheme} />
        </div>
      )}
    </div>
  );
}
