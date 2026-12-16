'use client';

import { FOCUS_RING } from './controlStates';
import { FieldShell } from './form/LockedAdornment';
import { LOCKED_SHELL_CLS } from './form/controlStyles';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { bindViewportClose, scrollOptionIntoMenu } from './listboxMenu';
import { CspUl } from '@/components/security/Csp';
import { menuGeometry, tooFewOptions, type MenuGeometry } from './selectModel';
import FieldLabel from './form/FieldLabel';

type ControlSize = 'sm' | 'dense' | 'md' | 'lg' | 'compact';

interface SelectOption {
  /** Sentence case, e.g. "Accident repair". */
  label: string;
  value: string;
  /** Optional count shown right-aligned in the menu, e.g. rows per CCE. */
  count?: number;
}

interface SelectProps {
  label?: string;
  options: SelectOption[];
  error?: string;
  placeholder?: string;
  required?: boolean;
  className?: string;
  id?: string;
  selectSize?: ControlSize;
  value?: string | number;
  disabled?: boolean;
  'aria-label'?: string;
  /** Unit in brackets after the label, e.g. "km". */
  unit?: string;
  /** Hide the whole control when it offers fewer real choices than this (use 2 for filters). */
  hideWhenFewerThan?: number;
  /** Like hideWhenFewerThan, but keep the control visible and disabled. */
  disableWhenFewerThan?: number;
  /** Decoration before the selected label inside the trigger (e.g. a status tone dot). */
  leading?: React.ReactNode;
  /** Same shape callers already use: read `e.target.value`. */
  onChange?: (e: React.ChangeEvent<HTMLSelectElement>) => void;
}

// Unified height scale — matches Button/Input/Textarea.
const sizeClasses: Record<ControlSize, string> = {
  compact: 'h-7 px-2.5 text-xs',
  sm: 'h-8 px-3 text-xs',
  dense: 'h-9 px-3 text-sm',
  md: 'h-10 px-3 text-sm',
  lg: 'h-11 px-3.5 text-sm',
};

// A query container contributes no intrinsic width. In auto-sized flex rows,
// let the label, gap and original chevron slot size the column as before.
function SelectShell({ locked, size, text, children }: {
  locked: boolean;
  size: ControlSize;
  text: string;
  children: React.ReactNode;
}) {
  return (
    <div className={locked ? 'min-w-0' : 'contents'}>
      {locked && (
        <span
          aria-hidden="true"
          data-select-width={text}
          className={cn(
            sizeClasses[size],
            'invisible block h-0 overflow-hidden whitespace-nowrap border-x',
            'before:content-[attr(data-select-width)] after:ml-2 after:inline-block after:w-3.5',
          )}
        />
      )}
      <FieldShell locked={locked}>{children}</FieldShell>
    </div>
  );
}

const MENU_MAX_HEIGHT = 288;

type MenuPos = MenuGeometry;

/** Render-only derived values, kept out of the component so its body stays flat. */
function deriveSelection(
  options: SelectOption[],
  value: string | number | undefined,
  label: string | undefined,
  id: string | undefined,
) {
  const selectId = id ?? (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);
  const strValue = value === undefined || value === null ? '' : String(value);
  const selectedIdx = options.findIndex((o) => o.value === strValue);
  const selectedLabel = selectedIdx >= 0 ? options[selectedIdx].label : '';
  return { selectId, strValue, selectedIdx, selectedLabel, listboxId: `${selectId ?? 'select'}-listbox` };
}

function triggerStateClass(open: boolean, error: string | undefined): string {
  if (open) return 'border-[var(--color-primary)]';
  if (error) return 'border-[color-mix(in_srgb,var(--color-danger)_55%,var(--color-surface-raised))]';
  return 'border-[var(--color-control-border)] enabled:hover:border-neutral-400';
}

function optionStateClass(selected: boolean, active: boolean): string {
  if (selected) return 'bg-[var(--color-primary-50)] font-semibold text-ink';
  if (active) return 'bg-[var(--color-muted-bg)] text-ink';
  return 'text-neutral-700';
}



interface SelectMenuProps {
  menuRef: React.RefObject<HTMLUListElement | null>;
  listboxId: string;
  ariaLabel?: string;
  label?: string;
  pos: MenuPos;
  /** Portal target — read by the mounted parent so SSR never touches `document`. */
  container: Element;
  /** `window.innerHeight` at render time, for the flipped-up placement. */
  viewportHeight: number;
  options: SelectOption[];
  strValue: string;
  activeIdx: number;
  onKeyDown: (e: React.KeyboardEvent) => void;
  onCommit: (idx: number) => void;
  onHover: (idx: number) => void;
}

/** The portaled listbox — positioned under (or above) the trigger. */
function SelectMenu({
  menuRef,
  listboxId,
  ariaLabel,
  label,
  pos,
  container,
  viewportHeight,
  options,
  strValue,
  activeIdx,
  onKeyDown,
  onCommit,
  onHover,
}: SelectMenuProps) {
  return createPortal(
    // react-doctor-disable-next-line react-doctor/no-noninteractive-element-to-interactive-role -- WAI-ARIA APG listbox pattern; full keyboard support on trigger + options
    <CspUl
      ref={menuRef}
      id={listboxId}
      role="listbox"
      aria-label={ariaLabel ?? label ?? 'Options'}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      style={{
        position: 'fixed',
        left: pos.left,
        minWidth: pos.minWidth,
        maxWidth: pos.maxWidth,
        maxHeight: MENU_MAX_HEIGHT,
        ...(pos.up ? { bottom: viewportHeight - pos.top } : { top: pos.top }),
      }}
      className={cn(
        'z-[80] overflow-y-auto rounded-md bg-surface-overlay p-1.5',
        'shadow-[0_2px_8px_rgba(28,28,30,0.06),0_16px_40px_rgba(28,28,30,0.14)]',
        'ring-1 ring-[var(--color-overlay-ring)]',
      )}
    >
      {options.map((opt, i) => {
        const selected = opt.value === strValue;
        const active = i === activeIdx;
        return (
          // react-doctor-disable-next-line react-doctor/no-noninteractive-element-to-interactive-role -- option within the APG listbox above
          <li
            key={opt.value}
            role="option"
            aria-selected={selected}
            onClick={() => onCommit(i)}
            onMouseEnter={() => onHover(i)}
            className={cn(
              'flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm transition-colors',
              optionStateClass(selected, active),
            )}
          >
            <span className="truncate">{opt.label}</span>
            {opt.count !== undefined && (
              <span className="ml-auto shrink-0 text-xs tabular-nums text-neutral-500">{opt.count}</span>
            )}
            {selected && (
              <svg className="size-4 shrink-0 text-[var(--color-primary-accessible)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            )}
          </li>
        );
      })}
    </CspUl>,
    container,
  );
}

/**
 * Custom listbox select (native <select> popups cannot be styled).
 * Keeps the old native API: controlled `value` + `onChange` where callers
 * read `e.target.value`. Keyboard: arrows/Home/End navigate, Enter/Space
 * select, Escape closes.
 */
export default function Select({
  label,
  options,
  error,
  placeholder,
  required,
  className,
  id,
  selectSize = 'md',
  value,
  disabled,
  onChange,
  'aria-label': ariaLabel,
  unit,
  hideWhenFewerThan,
  disableWhenFewerThan,
  leading,
}: SelectProps) {
  const { selectId, strValue, selectedIdx, selectedLabel, listboxId } = deriveSelection(options, value, label, id);

  const isDisabled = disabled || tooFewOptions(options, disableWhenFewerThan, strValue);
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [pos, setPos] = useState<MenuPos | null>(null);
  const [mounted, setMounted] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);

  // SSR-safe portal mount flag.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- portal mount flag set once on mount; SSR-safe gate before createPortal
  useEffect(() => { setMounted(true); }, []); // react-doctor-disable-line react-doctor/rendering-hydration-no-flicker react-doctor/no-initialize-state -- SSR-safe portal gate: server renders null, `mounted` flips after hydration so the listbox portals client-side only

  // Position the portaled menu under the trigger (flip above when cramped).
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    if (isDisabled) return closeMenu();
    const rect = triggerRef.current.getBoundingClientRect();
    const wanted = Math.min(MENU_MAX_HEIGHT, options.length * 44 + 16);
    setPos(menuGeometry(rect, { width: window.innerWidth, height: window.innerHeight }, wanted));
  }, [open, options.length, isDisabled]);

  function closeMenu() {
    setOpen(false);
    setPos(null);
  }

  // Close only when the trigger actually moves (dashboard scrolls in <main>)
  // or the viewport resizes — not on every capture-phase scroll.
  useEffect(() => {
    if (!open) return;
    return bindViewportClose({
      getTrigger: () => triggerRef.current,
      getMenu: () => menuRef.current,
      onClose: closeMenu,
    });
  }, [open]);

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!menuRef.current?.contains(e.target as Node) && !triggerRef.current?.contains(e.target as Node)) {
        closeMenu();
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

  function openMenu() {
    if (isDisabled) return;
    setActiveIdx(selectedIdx >= 0 ? selectedIdx : 0);
    setOpen(true);
  }

  function commit(idx: number) {
    const opt = options[idx];
    if (!opt) return;
    onChange?.({ target: { value: opt.value } } as React.ChangeEvent<HTMLSelectElement>);
    closeMenu();
    triggerRef.current?.focus();
  }

  function handleKey(e: React.KeyboardEvent) {
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    if (e.key === 'Escape' || e.key === 'Tab') {
      closeMenu();
      if (e.key === 'Escape') { e.preventDefault(); triggerRef.current?.focus(); }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(i + 1, options.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveIdx(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveIdx(options.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      commit(activeIdx);
    }
  }

  if (tooFewOptions(options, hideWhenFewerThan, strValue)) return null;
  const displayText = selectedLabel || placeholder || 'Select…';

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && <FieldLabel htmlFor={selectId} label={label} unit={unit} required={required} />}
      <SelectShell locked={isDisabled} size={selectSize} text={displayText}>
        <button
          ref={triggerRef}
          type="button"
          id={selectId}
          disabled={isDisabled}
          aria-required={required || undefined}
          onClick={() => (open ? closeMenu() : openMenu())}
          onKeyDown={handleKey}
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          aria-label={ariaLabel ?? label}
          className={cn(
            'dashboard-control w-full text-ink rounded-md border bg-surface-raised text-left transition-colors',
            'inline-flex items-center justify-between gap-2',
            FOCUS_RING,
            sizeClasses[selectSize],
            isDisabled && LOCKED_SHELL_CLS,
            triggerStateClass(open, error),
          )}
        >
          <span className={cn(
            'flex min-w-0 items-center gap-2',
            // The lock slot takes up to 4px more than the original chevron and gap.
            isDisabled && '@min-[96px]:[body:has(.dashboard-theme)_&]:-mr-1',
          )}>
            {leading}
            <span className={cn('truncate', !selectedLabel && 'kit-select-placeholder', !selectedLabel && !isDisabled && 'text-neutral-500')}>
              {displayText}
            </span>
          </span>
          <svg
            data-select-chevron={!isDisabled || undefined}
            data-legacy-chevron={isDisabled || undefined}
            className={cn('size-3.5 shrink-0 transition-transform', isDisabled ? 'hidden' : 'text-neutral-400', open && 'rotate-180')}
            fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>
      </SelectShell>

      {open && mounted && pos && (
        <SelectMenu
          menuRef={menuRef}
          listboxId={listboxId}
          ariaLabel={ariaLabel}
          label={label}
          pos={pos}
          container={document.body}
          viewportHeight={window.innerHeight}
          options={options}
          strValue={strValue}
          activeIdx={activeIdx}
          onKeyDown={handleKey}
          onCommit={commit}
          onHover={setActiveIdx}
        />
      )}
      {error && <p className="text-xs text-[var(--status-danger-fg)]">{error}</p>}
    </div>
  );
}
