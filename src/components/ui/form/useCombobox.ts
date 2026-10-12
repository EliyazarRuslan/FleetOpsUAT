'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { bindViewportClose, scrollOptionIntoMenu } from '../listboxMenu';
import { buildComboboxRows, moveActive, type ComboboxOption, type ComboboxRow, type FreeTextConfig } from './comboboxModel';

export interface MenuPos {
  top: number;
  left: number;
  minWidth: number;
}

interface UseComboboxArgs extends FreeTextConfig {
  options: readonly ComboboxOption[];
  onSelect: (row: ComboboxRow) => void;
  onQueryChange?: (query: string) => void;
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
export function useCombobox({ options, onSelect, onQueryChange, allowFreeText, freeTextLabel }: UseComboboxArgs) {
  const [open, setOpen] = useState(false);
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
    onSelect(row);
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
      if (!open) show(query);
      else setActive((i) => moveActive(i, step, rows.length));
    } else if (e.key === 'Enter' && open) {
      e.preventDefault();
      commit(rows[active]);
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab' && open) {
      close();
    }
  }

  return { open, query, active, setActive, pos, rows, inputRef, menuRef, show, close, commit, onKeyDown };
}
