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

/** Editable form fields — the preferred initial focus target. */
const FIELD_SELECTOR = [
  'input:not([type="hidden"]):not([disabled]):not([readonly])',
  'select:not([disabled])',
  'textarea:not([disabled]):not([readonly])',
].join(',');

interface UseFocusTrapOptions {
  /** Called when Escape is pressed while the trap is active — wire to the
   *  modal's close handler (guard it yourself if closing must be blocked,
   *  e.g. while a save is in flight). Omit to leave Escape to the caller. */
  onEscape?: () => void;
}

interface TrapEntry {
  id: symbol;
  ref: RefObject<HTMLElement | null>;
}

// Active traps in activation order. Replaced (never mutated) on change.
let activeTraps: readonly TrapEntry[] = [];

/**
 * The trap that owns a key event: the innermost active trap containing the
 * event target, or — when focus sits outside every trap (e.g. on <body>) —
 * the most recently activated one.
 */
function ownerTrap(target: EventTarget | null): symbol | undefined {
  const node = target instanceof Node ? target : null;
  const containing = activeTraps.filter((t) => node && t.ref.current?.contains(node));
  if (containing.length === 0) return activeTraps[activeTraps.length - 1]?.id;
  const innermost = containing.find((t) =>
    containing.every((o) => o === t || !t.ref.current?.contains(o.ref.current ?? null)),
  );
  return (innermost ?? containing[containing.length - 1]).id;
}

/** An open combobox/menu (focus on its expanded trigger or inside its list)
 *  handles its own Escape — it closes the list first, the dialog stays. */
function innerWidgetOwnsEscape(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.getAttribute('aria-expanded') === 'true') return true;
  return target.closest('[role="listbox"],[role="menu"]') !== null;
}

/** Elements Tab can actually reach: matches the selector, not disabled, and
 *  not removed from the tab order (roving-tabindex items use tabindex=-1). */
function tabbable(root: HTMLElement, selector = FOCUSABLE_SELECTOR): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => el.tabIndex >= 0 && !el.hasAttribute('disabled'),
  );
}

const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

/** `[data-autofocus]`, then the first editable field, then the first tabbable element. */
function initialFocusTarget(container: HTMLElement): HTMLElement | null {
  return (
    container.querySelector<HTMLElement>('[data-autofocus]') ??
    tabbable(container, FIELD_SELECTOR)[0] ??
    tabbable(container)[0] ??
    null
  );
}

function cycleTab(e: KeyboardEvent, container: HTMLElement) {
  const focusable = tabbable(container);
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const current = document.activeElement;
  const outside = !current || !container.contains(current);
  // Focus may sit on a non-tabbable element (a roving item, a clicked
  // tabindex=-1 control): wrap when no tabbable lies beyond it.
  const noneBefore = outside || !focusable.some((el) => follows(el, current));
  const noneAfter = outside || !focusable.some((el) => follows(current, el));
  if (e.shiftKey && noneBefore) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && noneAfter) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * Focus trap for modal overlays (used by the Dialog/Modal primitive and the
 * remaining hand-rolled overlays):
 * - moves focus to `[data-autofocus]` or the first form field (falling back to
 *   the first TABBABLE element: tabIndex >= 0, not disabled) on activate,
 *   unless focus is already inside
 * - cycles Tab / Shift+Tab within the container's tabbable elements
 * - restores focus to the previously focused element on deactivate/unmount
 * - optionally closes on Escape via `onEscape`. Listens in the capture phase
 *   so an inner `stopPropagation()` cannot swallow it; an open combobox
 *   (`aria-expanded="true"`) keeps its Escape, and with stacked overlays only
 *   the top-most trap reacts.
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
    const container = containerRef.current;
    return () => {
      if (!previousActive || container?.contains(previousActive)) return;
      previousActive.focus?.();
      // The opener can still sit inside the inert background here (a sibling
      // effect lifts `inert` after this cleanup) — retry once it is focusable.
      if (document.activeElement !== previousActive) queueMicrotask(() => previousActive.focus?.());
    };
  }, [active, containerRef]);

  // Initial focus — respects a child that already took focus (autoFocus).
  useEffect(() => {
    const container = containerRef.current;
    if (!active || !container) return;
    if (container.contains(document.activeElement)) return;
    initialFocusTarget(container)?.focus();
  }, [active, containerRef]);

  // Effect Event: the keydown subscription binds once per activation, and the
  // handler always sees the latest props/state without being a dependency.
  const onDocumentKeyDown = useEffectEvent((e: KeyboardEvent, id: symbol) => {
    const container = containerRef.current;
    if (!container || ownerTrap(e.target) !== id) return;
    if (e.key === 'Escape' && onEscape) {
      if (innerWidgetOwnsEscape(e.target)) return;
      e.stopPropagation();
      onEscape();
      return;
    }
    if (e.key === 'Tab') cycleTab(e, container);
  });

  useEffect(() => {
    if (!active) return;
    const entry: TrapEntry = { id: Symbol('focus-trap'), ref: containerRef };
    activeTraps = [...activeTraps, entry];
    const listener = (e: KeyboardEvent) => onDocumentKeyDown(e, entry.id);
    document.addEventListener('keydown', listener, true);
    return () => {
      document.removeEventListener('keydown', listener, true);
      activeTraps = activeTraps.filter((t) => t !== entry);
    };
  }, [active, containerRef]);
}
