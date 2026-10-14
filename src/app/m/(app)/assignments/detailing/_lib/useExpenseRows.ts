'use client';

import { useCallback, useState, type Dispatch, type SetStateAction } from 'react';
import type { PickedPhoto } from '@/lib/mobile/photoUpload';
import type { FormState, VehicleExpenseRow } from '../_components/types';
import { uploadDetailingPhotos } from './uploadDetailingPhotos';

/** A row the user hasn't touched at all — ignored on save/submit. */
function isEmptyExpense(r: VehicleExpenseRow, picked: number): boolean {
  return (
    !r.type && !r.amount.trim() && r.billable === '' && r.ccrClaim === '' &&
    r.photoUrls.length === 0 && picked === 0
  );
}

/** Validation message for one filled row — Type/Amount/Billable/CCR Claim
 *  required; a billable expense needs at least one receipt photo. */
function expenseRowError(r: VehicleExpenseRow, picked: number): string | null {
  if (isEmptyExpense(r, picked)) return null;
  if (!r.type) return 'Select the expense type.';
  const amount = Number.parseFloat(r.amount);
  if (!Number.isFinite(amount) || amount <= 0) return 'Enter the amount.';
  if (r.billable === '') return 'Choose whether this is billable to the customer.';
  if (r.ccrClaim === '') return 'Choose whether this is a CCR claim.';
  if (r.billable === 'YES' && r.photoUrls.length === 0 && picked === 0) {
    return 'Attach a receipt photo for a billable expense.';
  }
  return null;
}

const BLANK_ROW: VehicleExpenseRow = { type: '', amount: '', billable: '', ccrClaim: '', photoUrls: [], forVehicle: '' };

/**
 * Vehicle expense rows: the rows live in FormState (they are part of the
 * draft); the receipt picks and per-row errors run parallel to them here
 * (blobs can't live in the JSON-serializable draft).
 */
export function useExpenseRows(
  expenses: readonly VehicleExpenseRow[],
  setForm: Dispatch<SetStateAction<FormState>>,
  target: { vehicleNumber: string; assignmentId: string },
) {
  const [expensePhotos, setExpensePhotos] = useState<PickedPhoto[][]>([]);
  const [expenseErrors, setExpenseErrors] = useState<(string | null)[]>([]);

  function setExpenseRow(index: number, patch: Partial<VehicleExpenseRow>) {
    setForm((prev) => ({
      ...prev,
      expenses: prev.expenses.map((r, i) => (i === index ? { ...r, ...patch } : r)),
    }));
    setExpenseErrors((prev) => prev.map((e, i) => (i === index ? null : e)));
  }

  function addExpenseRow() {
    setForm((prev) => ({ ...prev, expenses: [...prev.expenses, { ...BLANK_ROW }] }));
    setExpensePhotos((prev) => [...prev, []]);
    setExpenseErrors((prev) => [...prev, null]);
  }

  function removeExpenseRow(index: number) {
    setForm((prev) => ({ ...prev, expenses: prev.expenses.filter((_, i) => i !== index) }));
    setExpensePhotos((prev) => prev.filter((_, i) => i !== index));
    setExpenseErrors((prev) => prev.filter((_, i) => i !== index));
  }

  function setExpenseRowPhotos(index: number, picked: PickedPhoto[]) {
    setExpensePhotos((prev) => {
      const next = [...prev];
      while (next.length <= index) next.push([]);
      next[index] = picked;
      return next;
    });
    setExpenseErrors((prev) => prev.map((e, i) => (i === index ? null : e)));
  }

  /** Parallel picker/error state for rows restored from a draft (stable — prefill uses it). */
  const resetRows = useCallback((count: number) => {
    setExpensePhotos(Array.from({ length: count }, () => []));
    setExpenseErrors(Array.from({ length: count }, () => null));
  }, []);

  /** Validate filled rows; true when every row is complete. */
  function validateExpenses(): boolean {
    const errors = expenses.map((r, i) => expenseRowError(r, expensePhotos[i]?.length ?? 0));
    setExpenseErrors(errors);
    return errors.every((e) => e === null);
  }

  /** Upload each row's pending receipts and fold the URLs into the row.
   *  Returns the updated rows (also written into form state). */
  async function uploadExpensePhotos(token: string): Promise<VehicleExpenseRow[]> {
    const updated = await Promise.all(
      expenses.map(async (row, i) => {
        const picked = expensePhotos[i] ?? [];
        if (picked.length === 0) return row;
        const urls = await uploadDetailingPhotos(picked, token, target.vehicleNumber, target.assignmentId);
        return urls.length > 0 ? { ...row, photoUrls: [...new Set([...row.photoUrls, ...urls])] } : row;
      }),
    );
    setForm((prev) => ({ ...prev, expenses: updated }));
    setExpensePhotos(updated.map(() => []));
    return updated;
  }

  return {
    expensePhotos,
    expenseErrors,
    setExpenseRow,
    addExpenseRow,
    removeExpenseRow,
    setExpenseRowPhotos,
    resetRows,
    validateExpenses,
    uploadExpensePhotos,
  };
}
