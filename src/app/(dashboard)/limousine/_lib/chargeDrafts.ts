/** Edit Charges editor state — the lines as edited, cancellation and credit refund. Pure. */
import {
  CHARGE_TYPE_LABEL, CHARGE_TYPES, lineCents, type CancellationPercent, type ChargeLine, type ChargeType,
} from '@/lib/limousineCharges';
import { CALCULATED_CHARGE_TYPES, centsToAmount, waiveBaseFare, type FareLine, type FareResult } from '@/lib/limousineRates';

export interface ChargeDraft extends ChargeLine { key: string }

const CHARGE_TYPE_OPTIONS = CHARGE_TYPES.map((t) => ({ value: t, label: CHARGE_TYPE_LABEL[t] }));
/** A hand-added line may only take a type the calculation doesn't own (Additional
 *  hours, Waiting time, Parking, ERP/Toll, Other) — so Recalculate, which replaces
 *  the calculated types, never overwrites a manual entry. A calculated type is
 *  offered only on a line that already has it. */
export const chargeTypeOptionsFor = (current: ChargeType) =>
  CHARGE_TYPE_OPTIONS.filter((o) => !CALCULATED_CHARGE_TYPES.includes(o.value) || o.value === current);

export const newDraft = (chargeType: ChargeType = 'BASE_FARE'): ChargeDraft => ({
  key: `charge-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, chargeType, description: '', amount: '',
});

// A Discount line is calculated as negative cents but stored as a positive amount.
export const toDrafts = (lines: FareLine[]): ChargeDraft[] =>
  lines.map((l) => ({ ...newDraft(l.chargeType), description: l.description, amount: centsToAmount(Math.abs(l.cents)) }));

/** The saved base-fare / extra-location / midnight lines equal the calculation's
 *  (same types, same amounts, same order); hand-added lines are ignored. */
export function matchesCalculation(saved: ChargeLine[], calculated: FareLine[]): boolean {
  const ownSaved = saved.filter((l) => CALCULATED_CHARGE_TYPES.includes(l.chargeType));
  return ownSaved.length === calculated.length
    && ownSaved.every((l, i) => l.chargeType === calculated[i].chargeType && lineCents(l) === calculated[i].cents);
}

/** Blank lines (no amount, no description) are dropped on save. */
export const filledLines = <T extends ChargeLine>(lines: readonly T[]): T[] => lines.filter((l) => l.amount.trim() || l.description.trim());

/** The plain lines (no editor keys) — what the Farm-Out margin follows. */
export const plainLines = (lines: readonly ChargeLine[]): ChargeLine[] =>
  lines.map(({ chargeType, description, amount }) => ({ chargeType, description, amount }));

/** Cancellation and Limousine credit, as edited over the saved values. */
export interface CancellationState {
  cancellation: CancellationPercent | null;
  savedCancellation: CancellationPercent | null;
  savedRefund: boolean;
  refund: boolean;
  /** A Transfer that claimed a Limousine credit has its base fare waived — unless the credit was refunded. */
  creditWaivesFare: boolean;
  cancellationChanged: boolean;
  refundChanged: boolean;
}

export function cancellationState(saved: { cancellation: CancellationPercent | null; credit: { refunded: boolean } | null },
  cancelDraft: CancellationPercent | null | undefined, refundDraft: boolean | undefined): CancellationState {
  const { credit } = saved;
  const savedCancellation = saved.cancellation;
  const cancellation = cancelDraft === undefined ? savedCancellation : cancelDraft;
  const savedRefund = savedCancellation !== null && Boolean(credit?.refunded);
  const refund = cancellation !== null && (refundDraft ?? savedRefund);
  return {
    cancellation, savedCancellation, savedRefund, refund,
    creditWaivesFare: Boolean(credit) && !refund,
    cancellationChanged: cancelDraft !== undefined && cancelDraft !== savedCancellation,
    refundChanged: Boolean(credit) && refund !== savedRefund,
  };
}

/** The calculation as billed: the base fare waived while a Limousine credit covers it (not for Chauffeur jobs). */
export const billedCalculation = (priced: FareResult | null, creditWaivesFare: boolean, chauffeur: boolean): FareResult | null =>
  priced && creditWaivesFare && !chauffeur ? waiveBaseFare(priced) : priced;

export interface EditorLines {
  lines: ChargeDraft[];
  /** No edits and nothing saved: the calculated fare is shown, unsaved. */
  showingCalculated: boolean;
  /** Saved charges priced differently from today's calculation. */
  stale: boolean;
}

/** Until edited: the saved lines; with none saved yet, the calculated fare
 *  (unsaved — Save charges stores it); failing that, one empty line. */
export function editorLines(draft: ChargeDraft[] | null, saved: ChargeLine[] | undefined, calc: FareResult | null): EditorLines {
  const hasSaved = Boolean(saved?.length);
  const showingCalculated = !draft && !hasSaved && calc?.ok === true;
  const fromServer = (): ChargeDraft[] => {
    if (saved?.length) return saved.map((l) => ({ ...newDraft(), ...l }));
    return calc?.ok ? toDrafts(calc.lines) : [newDraft()];
  };
  // Saved charges priced differently from today's calculation (job edited since,
  // or saved under an older rule, e.g. Disposal hours from times only).
  const stale = Boolean(!draft && saved?.length && calc?.ok && !matchesCalculation(saved, calc.lines));
  return { lines: draft ?? fromServer(), showingCalculated, stale };
}

/** Re-price from the matrix: replaces the calculated lines, keeps hand-added ones. */
export function recalculatedLines(calcLines: FareLine[], lines: readonly ChargeDraft[]): ChargeDraft[] {
  return [...toDrafts(calcLines), ...filledLines(lines.filter((l) => !CALCULATED_CHARGE_TYPES.includes(l.chargeType)))];
}

/** PUT body for Save charges. */
export function chargesSaveBody(filled: readonly ChargeLine[], state: Pick<CancellationState, 'cancellation' | 'refund'>, hasCredit: boolean) {
  return {
    lines: filled.map(({ chargeType, description, amount }) => ({ chargeType, description: description.trim(), amount: amount.trim() })),
    cancellation: state.cancellation,
    ...(hasCredit && state.cancellation !== null ? { refundCredit: state.refund } : {}),
  };
}
