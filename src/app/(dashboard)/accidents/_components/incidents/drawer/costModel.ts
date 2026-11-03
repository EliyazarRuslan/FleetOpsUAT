/**
 * Pure logic for the Costs tab: the add/edit form's draft, its validation
 * into an API body (amount as a DECIMAL(12,2) string, never cents or a
 * float), the patch of changed fields, and the totals rows.
 */
import { parseMoney } from '@/lib/accidents/costs';
import { COST_CLAIM_TYPE_LABELS, PAYER_LABELS } from '@/lib/accidents/labels';
import { COST_CLAIM_TYPES, COST_PAYERS } from '@/lib/accidents/vocabulary';
import type { CostLineDto, CostsDto } from '@/lib/accidents/web/types';

export interface CostDraft {
  costType: string;
  claimType: string;
  payer: string;
  amount: string;
  invoiceNo: string;
  note: string;
}

export type CostDraftErrors = Partial<Record<keyof CostDraft, string>>;

export const INVOICE_MAX = 100;
export const NOTE_MAX = 500;

export function emptyCostDraft(): CostDraft {
  return { costType: '', claimType: '', payer: '', amount: '', invoiceNo: '', note: '' };
}

export function draftFromLine(line: CostLineDto): CostDraft {
  return {
    costType: line.costType,
    claimType: line.claimType,
    payer: line.payer,
    amount: line.amount,
    invoiceNo: line.invoiceNo ?? '',
    note: line.note ?? '',
  };
}

function draftErrors(draft: CostDraft): CostDraftErrors {
  const errors: CostDraftErrors = {};
  if (!draft.costType) errors.costType = 'Pick a cost type';
  if (!draft.claimType) errors.claimType = 'Pick a claim type';
  if (!draft.payer) errors.payer = 'Pick who pays';
  if (!draft.amount.trim()) errors.amount = 'Enter an amount';
  else if (parseMoney(draft.amount) === null) errors.amount = 'Enter an amount in SGD with at most 2 decimals, e.g. 1200.50';
  if (draft.invoiceNo.trim().length > INVOICE_MAX) errors.invoiceNo = `Keep the invoice number under ${INVOICE_MAX} characters`;
  if (draft.note.trim().length > NOTE_MAX) errors.note = `Keep the note under ${NOTE_MAX} characters`;
  return errors;
}

/** Draft → full POST body, or the field errors to show. */
export function validateCostDraft(draft: CostDraft): { body: Record<string, string> | null; errors: CostDraftErrors } {
  const errors = draftErrors(draft);
  if (Object.keys(errors).length > 0) return { body: null, errors };
  return {
    errors,
    body: {
      costType: draft.costType,
      claimType: draft.claimType,
      payer: draft.payer,
      amount: parseMoney(draft.amount) as string,
      invoiceNo: draft.invoiceNo.trim(),
      note: draft.note.trim(),
    },
  };
}

/** Only the fields that differ from the stored line (PATCH body); {} when nothing changed. */
export function costPatch(line: CostLineDto, body: Record<string, string>): Record<string, string> {
  const before: Record<string, string> = {
    costType: line.costType,
    claimType: line.claimType,
    payer: line.payer,
    amount: parseMoney(line.amount) ?? line.amount,
    invoiceNo: line.invoiceNo ?? '',
    note: line.note ?? '',
  };
  return Object.fromEntries(Object.entries(body).filter(([key, value]) => before[key] !== value));
}

export interface TotalRow {
  key: string;
  label: string;
  amount: string;
}

function rowsOf<K extends string>(order: readonly K[], labels: Record<K, string>, values: Partial<Record<K, string>>): TotalRow[] {
  return order.flatMap((key) => {
    const amount = values[key];
    return amount == null ? [] : [{ key, label: labels[key], amount }];
  });
}

/** Totals by claim type and by payer, in vocabulary order, skipping absent keys. */
export function totalsRows(totals: CostsDto['totals']): { byClaimType: TotalRow[]; byPayer: TotalRow[] } {
  return {
    byClaimType: rowsOf(COST_CLAIM_TYPES, COST_CLAIM_TYPE_LABELS, totals.byClaimType),
    byPayer: rowsOf(COST_PAYERS, PAYER_LABELS, totals.byPayer),
  };
}
