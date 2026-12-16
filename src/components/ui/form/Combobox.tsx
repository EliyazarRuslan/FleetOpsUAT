'use client';

import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import FormField from './FormField';
import { FieldShell } from './LockedAdornment';
import { CONTROL_CLS, NATIVE_FIELD_CLS } from './controlStyles';
import { emptyMessage, pickMessage, selectedLabel, type ComboboxOption, type ComboboxRow } from './comboboxModel';
import { useReportUnmatched } from './lookupDrafts';
import { useCombobox, type MenuPos } from './useCombobox';
import { CspUl } from '@/components/security/Csp';

interface ComboboxProps {
  id: string;
  /** Stored value (an option value, or accepted free text). */
  value: string;
  onChange: (value: string, option?: ComboboxOption) => void;
  options: readonly ComboboxOption[];
  /** Plural noun for the empty state: "No plates match 'q'". */
  noun: string;
  /** Singular noun for "Pick a plate from the list"; defaults to `noun` minus a trailing "s". */
  pickNoun?: string;
  /** Visible label; omit and pass aria-label for table cells. */
  label?: string;
  'aria-label'?: string;
  unit?: string;
  required?: boolean;
  hint?: string;
  error?: string | null;
  placeholder?: string;
  disabled?: boolean;
  /** Options are still loading (async lookups). */
  loading?: boolean;
  /** The master list failed to load. */
  loadError?: boolean;
  /** Shown instead of the empty message, e.g. "Type 2 or more characters". */
  prompt?: string;
  /** Async lookups: called with the typed text so the hook can refetch. */
  onQueryChange?: (query: string) => void;
  /** Only when a value outside the master list is genuinely valid. Adds an explicit "Use 'x'" row. */
  allowFreeText?: boolean;
  freeTextLabel?: (query: string) => string;
  /** Upper-case what is typed (plates). */
  // polish-allow:uppercase Plate normalisation option.
  uppercase?: boolean;
  onBlur?: () => void;
  className?: string;
}

const noopSubscribe = () => () => {};

/** "Pick a plate from the list" while typed text matches nothing, else null. */
function pickError(p: Pick<ComboboxProps, 'pickNoun' | 'noun'>, pendingText: string): string | null {
  if (!pendingText) return null;
  return pickMessage(p.pickNoun ?? p.noun.replace(/s$/, ''));
}

/**
 * Field error (given error, else "Pick a … from the list"), mirrored into the
 * dialog's `SubmitHint`. Cells without a visible label get it as a tooltip.
 */
function useLookupError(props: ComboboxProps, pendingText: string) {
  const pickMsg = pickError(props, pendingText);
  const name = props.label ?? props['aria-label'] ?? props.noun;
  useReportUnmatched(props.id, pickMsg ? { label: name, message: pickMsg } : null);
  return { name, error: props.error || pickMsg, cellTitle: props.label ? undefined : pickMsg ?? undefined };
}

function statusLine(p: Pick<ComboboxProps, 'loading' | 'loadError' | 'prompt' | 'noun'>, query: string): string {
  if (p.loading) return 'Loading…';
  if (p.loadError) return `Couldn't load ${p.noun}`;
  return p.prompt ?? emptyMessage(p.noun, query);
}

interface MenuProps {
  listId: string;
  idPrefix: string;
  label: string;
  pos: MenuPos;
  rows: ComboboxRow[];
  active: number;
  value: string;
  status: string;
  /** Portal target — passed by the mounted parent so SSR never touches `document`. */
  container: Element;
  menuRef: React.RefObject<HTMLUListElement | null>;
  onPick: (row: ComboboxRow) => void;
  onHover: (i: number) => void;
}

function ComboboxMenu({ listId, idPrefix, label, pos, rows, active, value, status, container, menuRef, onPick, onHover }: MenuProps) {
  return createPortal(
    // react-doctor-disable-next-line react-doctor/no-noninteractive-element-to-interactive-role -- WAI-ARIA combobox: focus stays on the input, options are referenced by aria-activedescendant
    <CspUl
      ref={menuRef}
      id={listId}
      role="listbox"
      aria-label={label}
      style={{ position: 'fixed', top: pos.top, left: pos.left, minWidth: pos.minWidth, maxWidth: `max(${pos.minWidth}px, min(28rem, calc(100vw - ${pos.left + 8}px)))` }}
      className="z-[80] max-h-72 overflow-y-auto rounded-md bg-surface-raised p-1.5 shadow-[0_2px_8px_rgba(28,28,30,0.06),0_16px_40px_rgba(28,28,30,0.14)] ring-1 ring-black/[0.04]"
    >
      {rows.length === 0 && <li role="presentation" className="px-3 py-2 text-xs text-neutral-500">{status}</li>}
      {rows.map((row, i) => (
        // react-doctor-disable-next-line react-doctor/no-noninteractive-element-to-interactive-role -- option of the listbox above
        <li
          key={`${row.freeText ? 'free' : 'opt'}-${row.value}`}
          id={`${idPrefix}-opt-${i}`}
          role="option"
          aria-selected={!row.freeText && row.value === value}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(row)}
          onMouseEnter={() => onHover(i)}
          className={cn(
            'flex cursor-pointer items-baseline gap-2 rounded-md px-3 py-2 text-sm',
            i === active ? 'bg-[var(--color-muted-bg)] text-ink' : 'text-neutral-700',
            row.freeText && 'border-t border-[var(--color-warm-border)] italic',
          )}
        >
          <span className="whitespace-nowrap font-medium">{row.label}</span>
          {row.hint && <span className="min-w-0 truncate text-xs text-neutral-500">{row.hint}</span>}
        </li>
      ))}
    </CspUl>,
    container,
  );
}

/**
 * Searchable lookup for any field backed by a master list (plate, customer,
 * workshop, CCE, salesperson, vehicle type, job type). Type to filter, arrows
 * to move, Enter to pick, Escape to close. Values outside the list are only
 * accepted with `allowFreeText`, through an explicit "Use 'x'" row; otherwise
 * typed text that matches nothing stays visible with "Pick a plate from the
 * list" (also fed to the dialog's `SubmitHint`) and the stored value is kept.
 * Pair with the `use*Options` hooks in `./lookups`.
 */
export default function Combobox(props: ComboboxProps) {
  // polish-allow:uppercase Read the plate normalisation option.
  const { id, value, onChange, options, label, required, disabled, placeholder, uppercase } = props;
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const { open, query, active, setActive, pos, rows, inputRef, menuRef, show, settle, commit, onKeyDown, pendingText } = useCombobox({
    options,
    value,
    onQueryChange: props.onQueryChange,
    allowFreeText: props.allowFreeText,
    freeTextLabel: props.freeTextLabel,
    onSelect: (row) => onChange(row.value, row.freeText ? undefined : row),
  });
  const { name, error, cellTitle } = useLookupError(props, pendingText);
  const listId = `${id}-listbox`;
  const activeId = open && rows[active] ? `${id}-opt-${active}` : undefined;

  const input = (
    <FieldShell locked={disabled}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={activeId}
        aria-label={label ? undefined : props['aria-label']}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        title={cellTitle}
        autoComplete="off"
        disabled={disabled}
        placeholder={placeholder}
        value={open ? query : pendingText || selectedLabel(options, value)}
        // polish-allow:uppercase Normalise plate input.
        onChange={(e) => show(uppercase ? e.target.value.toUpperCase() : e.target.value)}
        onClick={() => { if (!open) show(pendingText); }}
        onKeyDown={onKeyDown}
        onBlur={() => { settle(); props.onBlur?.(); }}
        className={cn(CONTROL_CLS, NATIVE_FIELD_CLS, error && 'border-[var(--color-danger)]')}
      />
    </FieldShell>
  );
  const menu = open && mounted && pos ? (
    <ComboboxMenu
      listId={listId}
      idPrefix={id}
      label={name}
      pos={pos}
      rows={rows}
      active={active}
      value={value}
      status={statusLine(props, query)}
      container={document.body}
      menuRef={menuRef}
      onPick={commit}
      onHover={setActive}
    />
  ) : null;

  if (!label) return <div className={cn('min-w-0', props.className)}>{input}{menu}</div>;
  return (
    <FormField label={label} htmlFor={id} unit={props.unit} required={required} hint={props.hint} error={error} className={props.className}>
      {input}
      {menu}
    </FormField>
  );
}
