'use client';

import { useState, useRef, useId } from 'react';
import Button from '@/components/ui/Button';
import Textarea from '@/components/ui/textarea';
import {
  GST_RATE,
  draftInputCls,
  fmtMoney,
  lineTotal,
  lineTotalCents,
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
}

/** Raise a new quotation: dynamic line items + 9% GST preview + optional approver. */
export default function NewQuotationForm({
  onSubmit,
  onCancel,
  isPending,
  error,
  approvers,
  canSubmit,
}: NewQuotationFormProps) {
  const nextKey = useRef(1);
  const [items, setItems] = useState<DraftItem[]>([
    { key: 0, description: '', quantity: '1', unitPrice: '' },
  ]);
  const [notes, setNotes] = useState('');
  const [approverId, setApproverId] = useState('');
  const notesId = useId();
  const approverSelectId = useId();

  const setItem = (key: number, patch: Partial<DraftItem>) =>
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)));
  const addItem = () => {
    // Key minted OUTSIDE the updater — updaters must stay pure (StrictMode
    // double-invokes them; a ref increment inside would skip keys).
    const key = nextKey.current++;
    setItems((prev) => [...prev, { key, description: '', quantity: '1', unitPrice: '' }]);
  };
  const removeItem = (key: number) => setItems((prev) => prev.filter((it) => it.key !== key));

  const subtotalCents = items.reduce((sum, it) => sum + lineTotalCents(it), 0);
  const gstCents = Math.round(subtotalCents * GST_RATE);
  const subtotal = subtotalCents / 100;
  const gst = gstCents / 100;
  const total = (subtotalCents + gstCents) / 100;

  const valid = items.every(
    (it) => it.description.trim() && (parseFloat(it.quantity) || 0) > 0 && (parseFloat(it.unitPrice) || 0) > 0,
  );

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
      <h4 className="text-sm font-semibold text-ink">New Quotation</h4>

      {/* Line items */}
      <div className="space-y-2">
        <div className="hidden sm:grid grid-cols-[1fr_4.5rem_6rem_6rem_2rem] gap-2">
          <span className="label-th">Description</span>
          <span className="label-th">Qty</span>
          <span className="label-th">Unit Price</span>
          <span className="label-th text-right">Line Total</span>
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
              className="justify-self-end text-neutral-400 hover:text-[var(--status-danger-fg)] disabled:opacity-30 disabled:hover:text-neutral-400 p-1 rounded transition-colors"
            >
              <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={addItem}>
          + Add Item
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
        onChange={(e) => setNotes(e.target.value)}
        placeholder="Optional remarks..."
      />

      {approvers.length > 0 && (
        <div>
          <label htmlFor={approverSelectId} className="label-th block mb-1">Assign approver</label>
          <select
            id={approverSelectId}
            value={approverId}
            onChange={(e) => setApproverId(e.target.value)}
            className="h-9 w-full max-w-72 rounded-lg border border-neutral-200 bg-surface-raised px-2.5 text-xs focus-visible:border-ink focus-visible:outline-none"
          >
            <option value="">Any approver</option>
            {approvers.map((a) => (
              <option key={a.userId} value={a.userId}>{a.name}</option>
            ))}
          </select>
        </div>
      )}

      <div className="flex gap-2">
        <Button
          type="submit"
          size="sm"
          loading={isPending}
          disabled={!valid || isPending || !canSubmit}
          title={canSubmit ? undefined : 'Not permitted for your role'}
        >
          Submit Quotation
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={isPending}>
          Cancel
        </Button>
      </div>
      {error && <p className="text-xs text-[var(--status-danger-fg)]">{error}</p>}
    </form>
  );
}
