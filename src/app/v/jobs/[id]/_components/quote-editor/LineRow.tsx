'use client';

import { fmtMoneyLegacy } from '@/lib/format/number';
import type { LineType } from '@/lib/vendorPortal/totals';
import DescriptionCombobox from './DescriptionCombobox';
import { lineAmount, type EditorLine, type LineErrors, type LineField } from './editorModel';
import TypeSegmented from './TypeSegmented';

interface LineRowProps {
  line: EditorLine;
  index: number;
  count: number;
  errors: LineErrors;
  templates: readonly string[];
  onChange: (patch: Partial<Omit<EditorLine, 'id'>>) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
}

/**
 * Wide editors: one ledger row per line under LineHeader. Phones: a stacked
 * card (number + type + controls, description, qty | unit, line total) with a
 * small visible label on each field. `@5xl:contents` + `order` let the same
 * markup do both.
 */
// Fixed type + action columns so the header labels sit exactly over their fields.
const LINE_GRID = '@5xl:grid-cols-[2rem_18.5rem_minmax(0,1fr)_5.5rem_7.5rem_7rem_7.5rem]';

const fieldId = (line: EditorLine, f: LineField) => `${line.id}-${f}`;
const errorId = (line: EditorLine, f: LineField) => `${line.id}-${f}-error`;
const PHONE_LABEL = 'mb-1 block text-mobile-label font-semibold uppercase tracking-label text-neutral-600 @5xl:sr-only';

const ICON_BUTTON =
  'flex size-9 items-center justify-center rounded-md border border-warm-border text-neutral-600 transition-colors duration-150 ' +
  'hover:border-charcoal hover:text-charcoal active:bg-command-active-bg focus-visible:outline-2 focus-visible:outline-offset-1 ' +
  'focus-visible:outline-charcoal disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-warm-border';

/** Desktop-only column headings; every input carries its own accessible name. */
export function LineHeader() {
  return (
    <div aria-hidden className={`hidden border-b-2 border-charcoal pb-2 text-mobile-label font-semibold uppercase tracking-label text-neutral-600 @5xl:grid @5xl:gap-x-3 ${LINE_GRID}`}>
      <span>#</span>
      <span>Type</span>
      <span>Description</span>
      <span className="pr-3 text-right">Qty</span>
      <span className="whitespace-nowrap pr-3 text-right">Unit price</span>
      <span className="pr-3 text-right">Line total</span>
      <span />
    </div>
  );
}

export default function LineRow({ line, index, count, errors, templates, onChange, onMove, onRemove }: LineRowProps) {
  const n = index + 1;
  return (
    <li className="border-b border-dashed border-warm-border last:border-b-0">
      <div
        role="group"
        aria-label={`Line ${n}`}
        className={`grid grid-cols-2 gap-x-3 gap-y-3 py-4 @5xl:items-start @5xl:gap-y-0 ${LINE_GRID}`}
      >
        <div className="col-span-2 flex flex-wrap items-center gap-3 @5xl:contents">
          <span aria-hidden className="w-6 font-mono text-mobile-support font-semibold tabular-nums text-primary-accessible @5xl:order-1 @5xl:pt-2.5">
            {String(n).padStart(2, '0')}
          </span>
          <div className="@5xl:order-2 @5xl:pt-0.5">
            <TypeSegmented value={line.itemType} label={`Line ${n} type`} onChange={(itemType: LineType) => onChange({ itemType })} />
          </div>
          <div className="ml-auto flex gap-1.5 @5xl:order-7 @5xl:ml-0 @5xl:pt-1">
            <button type="button" className={ICON_BUTTON} aria-label={`Move line ${n} up`} disabled={index === 0} onClick={() => onMove(-1)}>
              <span aria-hidden>↑</span>
            </button>
            <button type="button" className={ICON_BUTTON} aria-label={`Move line ${n} down`} disabled={index === count - 1} onClick={() => onMove(1)}>
              <span aria-hidden>↓</span>
            </button>
            <button type="button" className={`${ICON_BUTTON} hover:border-danger hover:text-danger`} aria-label={`Remove line ${n}`} disabled={count === 1} onClick={onRemove}>
              <span aria-hidden>✕</span>
            </button>
          </div>
        </div>

        <div className="col-span-2 @5xl:order-3 @5xl:col-span-1">
          <span aria-hidden className={PHONE_LABEL}>Description</span>
          <DescriptionCombobox
            inputId={fieldId(line, 'description')}
            label={`Line ${n} description`}
            value={line.description}
            templates={templates}
            onChange={(description) => onChange({ description })}
            error={errors.description}
            errorId={errorId(line, 'description')}
          />
          <FieldError id={errorId(line, 'description')} message={errors.description} />
        </div>
        <NumberCell line={line} n={n} field="quantity" visible="Quantity" name="quantity" error={errors.quantity} onChange={(quantity) => onChange({ quantity })} />
        <NumberCell line={line} n={n} field="unitPrice" visible="Unit price (SGD)" name="unit price" error={errors.unitPrice} onChange={(unitPrice) => onChange({ unitPrice })} />
        <p className="col-span-2 flex h-11 items-center justify-between rounded-md bg-muted-bg px-3 @5xl:order-6 @5xl:col-span-1 @5xl:justify-end">
          <span className="text-mobile-label uppercase tracking-label text-neutral-600 @5xl:sr-only">Line total</span>
          <output aria-label={`Line ${n} total`} className="font-mono text-mobile-body font-semibold tabular-nums text-charcoal">
            {fmtMoneyLegacy(lineAmount(line))}
          </output>
        </p>
      </div>
    </li>
  );
}

interface NumberCellProps {
  line: EditorLine;
  n: number;
  field: 'quantity' | 'unitPrice';
  /** Phone label text, e.g. "Quantity". */
  visible: string;
  /** Accessible-name noun, e.g. "quantity" → "Line 1 quantity". */
  name: string;
  error?: string;
  onChange: (value: string) => void;
}

function NumberCell({ line, n, field, visible, name, error, onChange }: NumberCellProps) {
  const id = fieldId(line, field);
  return (
    <div className={field === 'quantity' ? '@5xl:order-4' : '@5xl:order-5'}>
      <span aria-hidden className={PHONE_LABEL}>{visible}</span>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        aria-label={`Line ${n} ${name}`}
        value={line[field]}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.preventDefault();
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId(line, field) : undefined}
        placeholder={field === 'quantity' ? '1' : '0.00'}
        className={
          'block h-11 w-full rounded-md border border-neutral-500 bg-surface-raised px-3 text-right font-mono text-mobile-body tabular-nums text-charcoal ' +
          'placeholder:text-neutral-500 transition-[border-color,box-shadow] duration-150 hover:border-charcoal ' +
          'focus-visible:border-charcoal focus-visible:outline-none focus-visible:shadow-[0_0_0_3px_var(--color-primary)] aria-[invalid=true]:border-danger'
        }
      />
      <FieldError id={errorId(line, field)} message={error} />
    </div>
  );
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1 text-mobile-label font-medium text-[var(--status-danger-fg)]">
      {message}
    </p>
  );
}
