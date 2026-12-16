'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { cn } from '@/lib/utils';
import { useState, useRef, useId } from 'react';
import Button from '@/components/ui/Button';
import Textarea from '@/components/ui/textarea';
import Select from '@/components/ui/Select';
import {
  GST_RATE,
  draftInputCls,
  fmtMoney,
  lineTotal,
  BLANK_ITEM,
  lineTotalCents,
  isBlankItem,
  quotationLinesHint,
  type Approver,
  type DraftItem,
} from './quotationPanelShared';

export interface NewQuotationFormProps {
  onSubmit: (
    items: { description: string; quantity: number; unitPrice: number }[],
    notes?: string,
    approverId?: number,
  ) => void;
  onCancel: () => void;
  isPending: boolean;
  error: string | null;
  approvers: Approver[];
  canSubmit: boolean;
  /** Reports whether anything has been typed, so the container can guard closing. */
  onDirtyChange?: (dirty: boolean) => void;
}

/** Raise a new quotation: dynamic line items + 9% GST preview + optional approver. */
export default function NewQuotationForm({
  onSubmit,
  onCancel,
  isPending,
  error,
  approvers,
  canSubmit,
  onDirtyChange,
}: NewQuotationFormProps) {
  const nextKey = useRef(1);
  const [items, setItems] = useState<DraftItem[]>([
    { key: 0, ...BLANK_ITEM },
  ]);
  const [notes, setNotes] = useState('');
  const [approverId, setApproverId] = useState('');
  const notesId = useId();
  const approverSelectId = useId();

  const report = (nextItems: DraftItem[], nextNotes: string, nextApprover: string) =>
    onDirtyChange?.(nextItems.some((it) => !isBlankItem(it)) || nextItems.length > 1 || Boolean(nextNotes.trim() || nextApprover));
  const replaceItems = (next: DraftItem[]) => { setItems(next); report(next, notes, approverId); };
  const setItem = (key: number, patch: Partial<DraftItem>) =>
    replaceItems(items.map((it) => (it.key === key ? { ...it, ...patch } : it)));
  const addItem = () => replaceItems([...items, { key: nextKey.current++, ...BLANK_ITEM }]);
  const removeItem = (key: number) => replaceItems(items.filter((it) => it.key !== key));
  const changeNotes = (v: string) => { setNotes(v); report(items, v, approverId); };
  const changeApprover = (v: string) => { setApproverId(v); report(items, notes, v); };

  const subtotalCents = items.reduce((sum, it) => sum + lineTotalCents(it), 0);
  const gstCents = Math.round(subtotalCents * GST_RATE);
  const subtotal = subtotalCents / 100;
  const gst = gstCents / 100;
  const total = (subtotalCents + gstCents) / 100;

  const hint = quotationLinesHint(items);
  const hintId = useId();

  return (
    <form
      onSubmit={(e) => {
        // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission
        e.preventDefault();
        onSubmit(
          items.map((it) => ({
            description: it.description.trim(),
            quantity: parseFloat(it.quantity),
            unitPrice: parseFloat(it.unitPrice),
          })),
          notes.trim() || undefined,
          approverId ? Number(approverId) : undefined,
        );
      }}
      className="rounded-xl border border-neutral-200 bg-neutral-50/60 p-4 space-y-3"
    >
      <h4 className="text-sm font-semibold text-ink">New quotation</h4>

      {/* Line items */}
      <div className="space-y-2">
        <div className="hidden sm:grid grid-cols-[1fr_4.5rem_6rem_6rem_2rem] gap-2">
          <span className="label-th">Description</span>
          <span className="label-th">Qty</span>
          <span className="label-th">Unit price</span>
          <span className="label-th text-right">Line total</span>
          <span />
        </div>
        {items.map((it, idx) => (
          <div key={it.key} className="grid grid-cols-2 sm:grid-cols-[1fr_4.5rem_6rem_6rem_2rem] gap-2 items-center">
            <input
              type="text"
              aria-label={`Item ${idx + 1} description`}
              placeholder="e.g. Replace brake pads"
              value={it.description}
              onChange={(e) => setItem(it.key, { description: e.target.value })}
              className={`${draftInputCls} col-span-2 sm:col-span-1`}
            />
            <input
              type="number"
              min="0"
              step="any"
              aria-label={`Item ${idx + 1} quantity`}
              placeholder="Qty"
              value={it.quantity}
              onChange={(e) => setItem(it.key, { quantity: e.target.value })}
              className={draftInputCls}
            />
            <input
              type="number"
              min="0"
              step="0.01"
              aria-label={`Item ${idx + 1} unit price`}
              placeholder="0.00"
              value={it.unitPrice}
              onChange={(e) => setItem(it.key, { unitPrice: e.target.value })}
              className={draftInputCls}
            />
            <span className="text-xs text-neutral-600 text-right tabular-nums truncate">
              {fmtMoney(lineTotal(it))}
            </span>
            <button
              type="button"
              onClick={() => removeItem(it.key)}
              disabled={items.length === 1}
              aria-label={`Remove item ${idx + 1}`}
              className={cn('dashboard-touch justify-self-end text-neutral-500 hover:text-[var(--status-danger-fg)] p-1 rounded transition-colors', DISABLED_CONTROL, 'disabled:bg-transparent disabled:border-transparent')}
            >
              <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={addItem}>
          + Add item
        </Button>
      </div>

      {/* Totals */}
      <div className="ml-auto w-full sm:w-56 space-y-1 text-xs text-neutral-600">
        <div className="flex justify-between"><span>Subtotal</span><span className="tabular-nums">{fmtMoney(subtotal)}</span></div>
        <div className="flex justify-between"><span>GST (9%)</span><span className="tabular-nums">{fmtMoney(gst)}</span></div>
        <div className="flex justify-between border-t border-neutral-200 pt-1 text-sm font-semibold text-ink">
          <span>Total</span><span className="tabular-nums">{fmtMoney(total)}</span>
        </div>
      </div>

      <Textarea
        id={notesId}
        label="Notes"
        rows={2}
        value={notes}
        onChange={(e) => changeNotes(e.target.value)}
        placeholder="Optional remarks..."
      />

      {approvers.length > 0 && (
        <Select
          id={approverSelectId}
          label="Assign approver"
          value={approverId}
          onChange={(e) => changeApprover(e.target.value)}
          options={[{ label: 'Any approver', value: '' }, ...approvers.map((a) => ({ label: a.name, value: String(a.userId) }))]}
          className="max-w-72"
        />
      )}

      {hint && <p id={hintId} className="text-xs text-neutral-500" aria-live="polite">{hint}</p>}
      <div className="flex items-center justify-between gap-2">
        <Button type="button" variant="command" size="sm" onClick={onCancel} disabled={isPending}>
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          loading={isPending}
          disabled={Boolean(hint) || isPending || !canSubmit}
          title={canSubmit ? undefined : 'Not permitted for your role'}
          aria-describedby={hint ? hintId : undefined}
        >
          Submit quotation
        </Button>
      </div>
      {error && <p role="alert" className="text-xs text-[var(--status-danger-fg)]">{error}</p>}
    </form>
  );
}
