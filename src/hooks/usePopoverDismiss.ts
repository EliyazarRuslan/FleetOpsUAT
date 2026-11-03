'use client';

import { useEffect, useEffectEvent, type RefObject } from 'react';

interface UsePopoverDismissOptions {
  onClose: () => void;
  /** Gets focus back after an Escape close. */
  triggerRef: RefObject<HTMLElement | null>;
  /** The popover; its first focusable (or `[data-autofocus]`) is focused on open. */
  panelRef: RefObject<HTMLElement | null>;
  /** Default true. Turn off for panels that manage their own initial focus. */
  focusOnOpen?: boolean;
}

const FOCUSABLE = '[data-autofocus],a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Standard dismissal for non-modal popovers (menus, floating panels):
 * focus moves into the panel on open; Escape closes it from anywhere on the
 * page and returns focus to the trigger. Outside-click handling stays with
 * the caller (a transparent backdrop or the shared overlay coordinator).
 */
export function usePopoverDismiss(
  open: boolean,
  { onClose, triggerRef, panelRef, focusOnOpen = true }: UsePopoverDismissOptions,
) {
  useEffect(() => {
    if (!open || !focusOnOpen) return;
    panelRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
  }, [open, focusOnOpen, panelRef]);

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    onClose();
    triggerRef.current?.focus();
  });

  useEffect(() => {
    if (!open) return;
    const listener = (e: KeyboardEvent) => onKeyDown(e);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, [open]);
}
