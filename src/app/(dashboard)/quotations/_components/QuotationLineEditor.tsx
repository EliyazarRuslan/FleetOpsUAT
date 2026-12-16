'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { cn } from '@/lib/utils';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { fmtMoney } from '@/lib/format/number';
import { ITEM_TYPES, lineCents, lineIssue, type DraftLine } from './quotationForm';

interface QuotationLineEditorProps {
  line: DraftLine;
  index: number;
  /** Show the line's problem inline (after a save attempt). */
  showIssue: boolean;
  canRemove: boolean;
  onChange: (patch: Partial<DraftLine>) => void;
  onRemove: () => void;
}

/** One quotation line as a compact two-row card that fits a medium dialog. */
export default function QuotationLineEditor({ line, index, showIssue, canRemove, onChange, onRemove }: QuotationLineEditorProps) {
  const n = index + 1;
  const issue = showIssue ? lineIssue(line) : null;
  const id = `qline-${line.key}`;
  return (
    <fieldset className="space-y-2 rounded-xl border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] p-3">
      <legend className="sr-only">Line {n}</legend>
      <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2">
        <Select id={`${id}-type`} aria-label={`Line ${n} type`} selectSize="sm" value={line.item_type} onChange={(e) => onChange({ item_type: e.target.value })} options={[...ITEM_TYPES]} />
        <Input id={`${id}-desc`} aria-label={`Line ${n} description`} inputSize="sm" value={line.description} onChange={(e) => onChange({ description: e.target.value })} placeholder="e.g. Replace brake pads" />
      </div>
      <div className="grid grid-cols-[4.5rem_6.5rem_minmax(0,1fr)_auto] items-center gap-2">
        <Input id={`${id}-qty`} aria-label={`Line ${n} quantity`} inputSize="sm" type="number" min="0.01" step="0.01" inputMode="decimal" value={line.quantity} onChange={(e) => onChange({ quantity: e.target.value })} placeholder="Qty" />
        <Input id={`${id}-price`} aria-label={`Line ${n} unit price (SGD)`} inputSize="sm" type="number" min="0.01" step="0.01" inputMode="decimal" value={line.unitPrice} onChange={(e) => onChange({ unitPrice: e.target.value })} placeholder="Unit price" />
        <span className="text-right text-sm font-semibold tabular-nums text-ink" aria-label={`Line ${n} total`}>{fmtMoney(lineCents(line) / 100)}</span>
        <button
          type="button"
          onClick={onRemove}
          disabled={!canRemove}
          aria-label={`Remove line ${n}`}
          title={canRemove ? `Remove line ${n}` : 'A quotation needs at least one line'}
          className={cn('dashboard-touch rounded-md p-1.5 text-neutral-500 transition-colors hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink', DISABLED_CONTROL, 'disabled:bg-transparent disabled:border-transparent')}
        >
          <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
      {issue && <p className="text-xs text-[var(--status-danger-fg)]" role="alert">Line {n}: {issue}</p>}
    </fieldset>
  );
}
