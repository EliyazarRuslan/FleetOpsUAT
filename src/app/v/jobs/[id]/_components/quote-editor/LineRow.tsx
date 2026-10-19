'use client';

import { fmtMoney } from '@/lib/format/number';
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

const fieldId = (line: EditorLine, f: LineField) => `${line.id}-${f}`;
const errorId = (line: EditorLine, f: LineField) => `${line.id}-${f}-error`;

const ICON_BUTTON =
  'flex size-9 items-center justify-center rounded-md border border-warm-border text-neutral-600 transition-colors duration-150 ' +
  'hover:border-charcoal hover:text-charcoal active:bg-command-active-bg focus-visible:outline-2 focus-visible:outline-offset-1 ' +
  'focus-visible:outline-charcoal disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-warm-border';

/** One ledger entry: number + type + controls on top, then description / qty / unit / amount. */
export default function LineRow({ line, index, count, errors, templates, onChange, onMove, onRemove }: LineRowProps) {
  const n = index + 1;
  return (
    <li role="group" aria-label={`Line ${n}`} className="border-b border-dashed border-warm-border py-4 last:border-b-0">
      <div className="flex flex-wrap items-center gap-3">
        <span aria-hidden className="w-6 font-mono text-mobile-support font-semibold tabular-nums text-primary-accessible">
          {String(n).padStart(2, '0')}
        </span>
        <TypeSegmented value={line.itemType} label={`Line ${n} type`} onChange={(itemType: LineType) => onChange({ itemType })} />
        <div className="ml-auto flex gap-1.5">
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

      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 @xl:grid-cols-[minmax(0,1fr)_6rem_8rem_7rem] @xl:items-start @xl:pl-9">
        <div className="col-span-2 @xl:col-span-1">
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
        <NumberCell line={line} n={n} field="quantity" label="Qty" error={errors.quantity} onChange={(quantity) => onChange({ quantity })} />
        <NumberCell line={line} n={n} field="unitPrice" label="Unit $" error={errors.unitPrice} onChange={(unitPrice) => onChange({ unitPrice })} />
        <p className="col-span-2 flex h-11 items-center justify-between rounded-md bg-muted-bg px-3 @xl:col-span-1 @xl:justify-end">
          <span className="text-mobile-label uppercase tracking-label text-neutral-600 @xl:sr-only">Amount</span>
          <span className="font-mono text-mobile-body font-semibold tabular-nums text-charcoal" aria-label={`Line ${n} amount`}>
            {fmtMoney(lineAmount(line))}
          </span>
        </p>
      </div>
    </li>
  );
}

interface NumberCellProps {
  line: EditorLine;
  n: number;
  field: 'quantity' | 'unitPrice';
  label: string;
  error?: string;
  onChange: (value: string) => void;
}

function NumberCell({ line, n, field, label, error, onChange }: NumberCellProps) {
  const id = fieldId(line, field);
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-mobile-label font-semibold uppercase tracking-label text-neutral-600 @xl:sr-only">
        {label}
        <span className="sr-only"> for line {n}</span>
      </label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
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
