'use client';

import { useEffect, useEffectEvent, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

interface UseFocusTrapOptions {
  /** Called when Escape is pressed while the trap is active — wire to the
   *  modal's close handler (guard it yourself if closing must be blocked,
   *  e.g. while a save is in flight). Omit to leave Escape to the caller. */
  onEscape?: () => void;
}

/**
 * Focus trap for modal overlays (extracted from the Dialog primitive):
 * - moves focus to the first focusable element inside `containerRef` on activate
 * - cycles Tab / Shift+Tab within the container
 * - restores focus to the previously focused element on deactivate/unmount
 * - optionally closes on Escape via `onEscape`
 *
 * Portal-gated modals (`if (!mounted) return null`) must pass their `mounted`
 * flag as `active` so the effects run only once the container is in the DOM.
 */
export function useFocusTrap(
  active: boolean,
  containerRef: RefObject<HTMLElement | null>,
  { onEscape }: UseFocusTrapOptions = {},
) {
  // Capture the opener when activating; restore focus on deactivate.
  useEffect(() => {
    if (!active) return;
    const previousActive = document.activeElement as HTMLElement | null;
    return () => {
      previousActive?.focus?.();
    };
  }, [active]);

  // Initial focus on the first focusable child.
  useEffect(() => {
    if (!active || !containerRef.current) return;
    const first = containerRef.current.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
    first?.focus();
  }, [active, containerRef]);

  // Effect Event: the keydown subscription binds once per activation, and the
  // handler always sees the latest props/state without being a dependency.
  const onDocumentKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === 'Escape' && onEscape) {
      e.stopPropagation();
      onEscape();
      return;
    }
    if (e.key !== 'Tab' || !containerRef.current) return;

    const focusable = Array.from(
      containerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
    ).filter((el) => !el.hasAttribute('disabled'));
    if (focusable.length === 0) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const current = document.activeElement;

    if (e.shiftKey && current === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && current === last) {
      e.preventDefault();
      first.focus();
    }
  });

  useEffect(() => {
    if (!active) return;
    const listener = (e: KeyboardEvent) => onDocumentKeyDown(e);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, [active]);
}
