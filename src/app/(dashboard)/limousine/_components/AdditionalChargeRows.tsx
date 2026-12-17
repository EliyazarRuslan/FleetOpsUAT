'use client';

import { fmtMoneyShort } from '@/lib/format/number';
import Button from '@/components/ui/Button';
import { amountToCents } from '@/lib/limousineCharges';
import { ADDITIONAL_DESCRIPTION_MAX, ADDITIONAL_ITEM_MAX, isRateValueValid, type AdditionalCharge } from '@/lib/limousineRates';
import { focusOnMount } from '../_lib/focusOnMount';

export interface AdditionalChargeDraft { id: string | null; item: string; charge: string; description: string }

export const ADDITIONAL_TH = 'border border-[var(--color-warm-border)] px-3 py-2.5 text-left font-bold text-ink';
const TD = 'border border-[var(--color-warm-border)] px-3 py-2 align-top';
const FIELD = 'dashboard-control w-full rounded-md border bg-surface-raised px-2 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink';

const money = (v: string) => {
  const c = amountToCents(v);
  return c === null ? '—' : fmtMoneyShort(c / 100);
};

/** The row being added or edited: Item · Charge · Description · Save/Cancel. */
export function AdditionalChargeEditRow({ draft, valid, saving, onChange, onSave, onCancel }: {
  draft: AdditionalChargeDraft;
  valid: boolean;
  saving: boolean;
  onChange: (draft: AdditionalChargeDraft) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const chargeOk = isRateValueValid(draft.charge);
  return (
    <tr className="bg-[var(--color-primary-100)]">
      <td className={TD}>
        <label htmlFor="lj-addl-item" className="sr-only">Item</label>
        <input id="lj-addl-item" ref={focusOnMount} maxLength={ADDITIONAL_ITEM_MAX} value={draft.item} placeholder="e.g. Child seat" onChange={(e) => onChange({ ...draft, item: e.target.value })} className={`${FIELD} border-neutral-200 font-semibold`} />
      </td>
      <td className={TD}>
        <label htmlFor="lj-addl-charge" className="sr-only">Charge (SGD)</label>
        <div className="flex items-center gap-1">
          <span className="text-xs text-neutral-500" aria-hidden="true">SGD</span>
          <input id="lj-addl-charge" inputMode="decimal" autoComplete="off" value={draft.charge} placeholder="0.00" aria-invalid={!chargeOk}
            onChange={(e) => onChange({ ...draft, charge: e.target.value.replace(/[^\d.]/g, '') })}
            className={`${FIELD} w-24 text-right ${chargeOk ? 'border-neutral-200' : 'border-[var(--color-danger)]'}`} />
        </div>
      </td>
      <td className={TD}>
        <label htmlFor="lj-addl-description" className="sr-only">Description</label>
        <input id="lj-addl-description" maxLength={ADDITIONAL_DESCRIPTION_MAX} value={draft.description} placeholder="What the charge is for" onChange={(e) => onChange({ ...draft, description: e.target.value })} className={`${FIELD} border-neutral-200`} />
      </td>
      <td className={`${TD} whitespace-nowrap`}>
        <div className="flex gap-1">
          <Button type="button" size="sm" disabled={!valid || saving} onClick={onSave}>{saving ? 'Saving...' : 'Save'}</Button>
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>Cancel</Button>
        </div>
      </td>
    </tr>
  );
}

/** A saved row, read-only. A row the pricing reads (it has a code) cannot be deleted. */
export function AdditionalChargeRow({ row, locked, onEdit, onDelete }: {
  row: AdditionalCharge;
  /** Another row is being edited. */
  locked: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <tr className="bg-surface-raised">
      <td className={`${TD} font-semibold text-ink`}>
        {row.item}
      </td>
      <td className={`${TD} font-medium text-ink`}>{money(row.charge)}</td>
      <td className={`${TD} text-neutral-700`}>{row.description || <span className="text-decor">—</span>}</td>
      <td className={`${TD} whitespace-nowrap`}>
        <div className="flex gap-1">
          <Button type="button" variant="outline" size="sm" disabled={locked} onClick={onEdit}>Edit</Button>
          {!row.code && <Button type="button" variant="outline" size="sm" disabled={locked} aria-label={`Delete ${row.item}`} onClick={onDelete}>Delete</Button>}
        </div>
      </td>
    </tr>
  );
}
