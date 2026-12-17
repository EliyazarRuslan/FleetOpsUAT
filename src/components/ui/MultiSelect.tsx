'use client';

import { FieldShell } from './form/LockedAdornment';
import { LOCKED_SHELL_CLS } from './form/controlStyles';
import { DISABLED_CONTROL } from './controlStates';
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { bindViewportClose, scrollOptionIntoMenu } from './listboxMenu';
import { CspUl } from '@/components/security/Csp';


interface MultiSelectOption {
  label: string;
  value: string;
}

interface MultiSelectProps {
  options: MultiSelectOption[];
  /** Selected values, in selection order. */
  value: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
  /** Block deselecting the last remaining value (e.g. a user must keep one role). */
  requireOne?: boolean;
  className?: string;
  'aria-label'?: string;
}

const MENU_MAX_HEIGHT = 288;

/**
 * GB CRM-style chip multi-select: selected values render as removable chips
 * inside the control, a type-to-filter input sits after them, and options
 * toggle from a floating listbox (gold check = selected). The panel stays
 * open across toggles.
 */
export default function MultiSelect({
  options,
  value,
  onChange,
  placeholder = 'Search…',
  disabled,
  requireOne,
  className,
  'aria-label': ariaLabel,
}: MultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; up: boolean } | null>(null);
  const [mounted, setMounted] = useState(false);
  const boxRef = useRef<HTMLLabelElement>(null);
  const inputId = useId();
  const listboxId = `${inputId}-listbox`;
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);

  const selected = useMemo(() => new Set(value), [value]);
  const labelOf = useMemo(() => new Map(options.map((o) => [o.value, o.label])), [options]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter((o) => o.label.toLowerCase().includes(needle));
  }, [options, query]);

  // SSR-safe portal mount flag.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- portal mount flag set once on mount; SSR-safe gate before createPortal
  useEffect(() => { setMounted(true); }, []); // react-doctor-disable-line react-doctor/rendering-hydration-no-flicker react-doctor/no-initialize-state -- SSR-safe portal gate

  // Position the portaled menu under the control (flip above when cramped).
  useLayoutEffect(() => {
    if (!open || !boxRef.current) return;
    const rect = boxRef.current.getBoundingClientRect();
    const margin = 8;
    const spaceBelow = window.innerHeight - rect.bottom;
    const up = spaceBelow < Math.min(MENU_MAX_HEIGHT, filtered.length * 40 + 16) && rect.top > spaceBelow;
    setPos({
      top: up ? rect.top - 6 : rect.bottom + 6,
      left: Math.max(margin, Math.min(rect.left, window.innerWidth - rect.width - margin)),
      width: rect.width,
      up,
    });
  }, [open, filtered.length, value.length]);

  function closePanel() {
    setOpen(false);
    setPos(null);
    setQuery('');
  }

  useEffect(() => {
    if (!open) return;
    return bindViewportClose({
      getTrigger: () => boxRef.current,
      getMenu: () => menuRef.current,
      onClose: closePanel,
    });
  }, [open]);

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!menuRef.current?.contains(e.target as Node) && !boxRef.current?.contains(e.target as Node)) {
        closePanel();
      }
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  // Keep the active row visible while navigating.
  useEffect(() => {
    if (!open) return;
    scrollOptionIntoMenu(menuRef.current, activeIdx);
  }, [open, activeIdx]);

  function openPanel() {
    if (disabled) return;
    setActiveIdx(0);
    setOpen(true);
  }

  function toggle(v: string) {
    if (selected.has(v)) {
      if (requireOne && value.length === 1) return;
      onChange(value.filter((x) => x !== v));
    } else {
      onChange([...value, v]);
    }
    inputRef.current?.focus();
  }

  function handleKey(e: React.KeyboardEvent) {
    if (e.key === 'Backspace' && query === '' && value.length > 0) {
      if (!(requireOne && value.length === 1)) onChange(value.slice(0, -1));
      return;
    }
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); setActiveIdx(0); setOpen(true); }
      return;
    }
    if (e.key === 'Escape' || e.key === 'Tab') {
      setOpen(false);
      if (e.key === 'Escape') e.preventDefault();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const opt = filtered[activeIdx];
      if (opt) toggle(opt.value);
    }
  }

  return (
    <div className={cn('relative', className)}>
      {/* Control: chips + filter input. A <label htmlFor> makes a click anywhere
          on the control focus the input natively; focusing opens the panel. */}
      <FieldShell locked={disabled}>
        <label
          ref={boxRef}
          htmlFor={inputId}
          className={cn(
            'control-composite flex min-h-11 md:min-h-10 w-full flex-wrap items-center gap-1.5 rounded-md border bg-surface-raised px-2 md:pointer-fine:py-1.5 transition-colors',
            disabled
              ? `kit-multi-locked dashboard:pr-9 border-warm-border ${LOCKED_SHELL_CLS}`
              : open
                ? 'border-[var(--color-primary)]'
                : 'border-neutral-200 hover:border-[var(--color-warm-border)]',
          )}
        >
          {value.map((v) => {
            const lockedOn = requireOne && value.length === 1;
            return (
              <span
                key={v}
                className={cn(
                  'inline-flex items-center gap-1 rounded-sm border border-warm-border pl-2.5 md:pointer-fine:pr-2.5 md:pointer-fine:py-1 text-xs font-medium',
                  disabled ? 'bg-muted-bg text-ink' : 'bg-[color-mix(in_srgb,var(--color-cream)_60%,var(--color-surface-raised))] text-ink',
                )}
              >
                {labelOf.get(v) ?? v}
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); toggle(v); }}
                  disabled={disabled || lockedOn}
                  aria-label={`Remove ${labelOf.get(v) ?? v}`}
                  title={lockedOn ? 'At least one is required' : undefined}
                  className={cn('inline-flex size-11 shrink-0 items-center justify-center text-neutral-500 transition-colors hover:text-neutral-700 md:pointer-fine:size-auto', DISABLED_CONTROL, 'disabled:border-transparent disabled:bg-transparent')}
                >
                  <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </span>
            );
          })}
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            value={query}
            disabled={disabled}
            onFocus={openPanel}
            onClick={openPanel}
            onChange={(e) => { setQuery(e.target.value); setActiveIdx(0); setOpen(true); }}
            onKeyDown={handleKey}
            role="combobox"
            aria-expanded={open}
            aria-controls={open ? listboxId : undefined}
            aria-label={ariaLabel ?? 'Filter options'}
            placeholder={value.length === 0 ? placeholder : ''}
            className={cn(
              'min-h-11 min-w-16 flex-1 appearance-none md:pointer-fine:min-h-0 border-none bg-transparent text-sm text-ink placeholder:text-neutral-500',
              disabled ? 'cursor-default' : DISABLED_CONTROL,
            )}
          />
          <svg className={cn('mr-1 size-4 shrink-0 text-neutral-500', disabled && 'dashboard:hidden')} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z" />
          </svg>
        </label>
      </FieldShell>

      {open && mounted && pos && createPortal(
        // react-doctor-disable-next-line react-doctor/no-noninteractive-element-to-interactive-role -- WAI-ARIA APG listbox pattern; keyboard handled on the combobox input
        <CspUl
          ref={menuRef}
          id={listboxId}
          role="listbox"
          aria-multiselectable="true"
          aria-label={ariaLabel ?? 'Options'}
          tabIndex={-1}
          style={{
            position: 'fixed',
            left: pos.left,
            width: pos.width,
            maxHeight: MENU_MAX_HEIGHT,
            ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }),
          }}
          className={cn(
            'z-[80] overflow-y-auto rounded-md bg-surface-overlay p-1.5',
            'shadow-[0_2px_8px_rgba(28,28,30,0.06),0_16px_40px_rgba(28,28,30,0.14)]',
            'ring-1 ring-[var(--color-overlay-ring)]',
          )}
        >
          {filtered.length === 0 && (
            <li className="px-3 py-2 text-sm text-neutral-500">No matches</li>
          )}
          {filtered.map((opt, i) => {
            const isSel = selected.has(opt.value);
            const active = i === activeIdx;
            return (
              // react-doctor-disable-next-line react-doctor/no-noninteractive-element-to-interactive-role -- option within the APG listbox above
              <li
                key={opt.value}
                role="option"
                aria-selected={isSel}
                // Keep focus in the input so the panel survives the toggle click.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => toggle(opt.value)}
                onMouseEnter={() => setActiveIdx(i)}
                className={cn(
                  'flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                  isSel
                    ? 'bg-[var(--color-primary-50)] font-semibold text-ink'
                    : active
                      ? 'bg-[var(--color-muted-bg)] text-ink'
                      : 'text-neutral-700',
                )}
              >
                <span className="truncate">{opt.label}</span>
                {isSel && (
                  <svg className="size-4 shrink-0 text-[var(--color-primary-accessible)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                )}
              </li>
            );
          })}
        </CspUl>,
        document.body,
      )}
    </div>
  );
}
