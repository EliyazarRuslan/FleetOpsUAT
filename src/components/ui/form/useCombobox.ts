'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { bindViewportClose, scrollOptionIntoMenu } from '../listboxMenu';
import { buildComboboxRows, matchOption, moveActive, type ComboboxOption, type ComboboxRow, type FreeTextConfig } from './comboboxModel';

export interface MenuPos {
  top: number;
  left: number;
  minWidth: number;
}

interface UseComboboxArgs extends FreeTextConfig {
  options: readonly ComboboxOption[];
  onSelect: (row: ComboboxRow) => void;
  onQueryChange?: (query: string) => void;
  /** Stored value; unmatched text is only shown while this is unchanged. */
  value: string;
}

/** Typed text that matched no option, remembered against the value it was typed over. */
interface Unmatched {
  text: string;
  forValue: string;
}

/** Fixed position under the input; the menu may grow wider than the input. */
function menuPosFor(el: HTMLElement | null): MenuPos | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { top: r.bottom + 4, left: r.left, minWidth: r.width };
}

const KEY_STEPS: Record<string, number | 'first' | 'last'> = {
  ArrowDown: 1, ArrowUp: -1, Home: 'first', End: 'last',
};

/**
 * State + keyboard for the ARIA 1.2 combobox pattern (editable input,
 * `aria-activedescendant`, portaled listbox). Kept out of the component so
 * `Combobox.tsx` exports only the component.
 */
export function useCombobox({ options, onSelect, onQueryChange, allowFreeText, freeTextLabel, value }: UseComboboxArgs) {
  const [open, setOpen] = useState(false);
  const [unmatched, setUnmatched] = useState<Unmatched | null>(null);
  // Derived, not synced: a new stored value (pick, form reset) hides stale text.
  const pendingText = unmatched && unmatched.forValue === value ? unmatched.text : '';
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<MenuPos | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const rows = open ? buildComboboxRows(options, query, { allowFreeText, freeTextLabel }) : [];

  function show(nextQuery: string) {
    setPos(menuPosFor(inputRef.current));
    setOpen(true);
    setActive(0);
    setQuery(nextQuery);
    onQueryChange?.(nextQuery);
  }
  function close() {
    setOpen(false);
    setQuery('');
  }
  function commit(row: ComboboxRow | undefined) {
    if (!row) return;
    setUnmatched(null);
    onSelect(row);
    close();
  }
  /** Escape: drop the typed text and fall back to the stored value. */
  function revert() {
    setUnmatched(null);
    close();
  }
  /**
   * Focus leaves while open. Text that equals an option picks it; any other
   * text is kept on screen (lists refuse it) so the field can say "Pick a
   * plate from the list". Free-text fields keep their old behaviour.
   */
  function settle() {
    if (!open) return;
    const typed = query.trim();
    const hit = allowFreeText ? undefined : matchOption(options, typed);
    if (hit) {
      commit(hit);
      return;
    }
    setUnmatched(typed && !allowFreeText ? { text: typed, forValue: value } : null);
    close();
  }

  useEffect(() => {
    if (!open) return;
    return bindViewportClose({ getTrigger: () => inputRef.current, getMenu: () => menuRef.current, onClose: close });
  }, [open]);
  useEffect(() => {
    if (open) scrollOptionIntoMenu(menuRef.current, active);
  }, [open, active]);

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    const step = KEY_STEPS[e.key];
    if (step !== undefined && (open || e.key === 'ArrowDown')) {
      e.preventDefault();
      if (!open) show(pendingText);
      else setActive((i) => moveActive(i, step, rows.length));
    } else if (e.key === 'Enter' && open) {
      e.preventDefault();
      commit(rows[active]);
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      revert();
    } else if (e.key === 'Tab' && open) {
      settle();
    }
  }

  return { open, query, active, setActive, pos, rows, inputRef, menuRef, show, settle, commit, onKeyDown, pendingText };
}
