import { describe, expect, it } from 'vitest';
import {
  billedCalculation, cancellationState, chargesSaveBody, editorLines, filledLines, matchesCalculation, newDraft, plainLines, recalculatedLines,
} from './chargeDrafts';
import type { FareResult } from '@/lib/limousineRates';

const calc: FareResult = { ok: true, totalCents: 10000, lines: [{ chargeType: 'BASE_FARE', description: 'Transfer', cents: 10000 }] };

describe('cancellationState', () => {
  it('reads the saved values until edited', () => {
    const s = cancellationState({ cancellation: 50, credit: { refunded: true } }, undefined, undefined);
    expect(s).toMatchObject({ cancellation: 50, refund: true, savedRefund: true, creditWaivesFare: false, cancellationChanged: false, refundChanged: false });
  });
  it('waives the fare while an unrefunded credit covers it', () => {
    expect(cancellationState({ cancellation: null, credit: { refunded: false } }, undefined, undefined).creditWaivesFare).toBe(true);
    expect(cancellationState({ cancellation: null, credit: null }, undefined, undefined).creditWaivesFare).toBe(false);
  });
  it('tracks edits against the saved values; un-cancelling drops the refund', () => {
    const s = cancellationState({ cancellation: 100, credit: { refunded: true } }, null, true);
    expect(s).toMatchObject({ cancellation: null, refund: false, cancellationChanged: true, refundChanged: true });
  });
});

describe('editorLines', () => {
  it('shows the calculation, unsaved, when nothing is saved or edited', () => {
    const v = editorLines(null, [], calc);
    expect(v.showingCalculated).toBe(true);
    expect(v.lines.map((l) => [l.chargeType, l.amount])).toEqual([['BASE_FARE', '100.00']]);
  });
  it('shows the saved lines and flags them stale when the calculation differs', () => {
    const v = editorLines(null, [{ chargeType: 'BASE_FARE', description: '', amount: '80' }], calc);
    expect(v.showingCalculated).toBe(false);
    expect(v.stale).toBe(true);
    expect(v.lines[0].amount).toBe('80');
  });
  it('one empty line when there is neither', () => {
    expect(editorLines(null, undefined, null).lines).toHaveLength(1);
  });
  it('an edit wins', () => {
    const draft = [newDraft('OTHER')];
    expect(editorLines(draft, [], calc)).toMatchObject({ lines: draft, showingCalculated: false, stale: false });
  });
});

describe('line helpers', () => {
  it('matchesCalculation ignores hand-added lines', () => {
    expect(matchesCalculation([{ chargeType: 'BASE_FARE', description: '', amount: '100' }, { chargeType: 'PARKING', description: '', amount: '5' }], calc.ok ? calc.lines : [])).toBe(true);
  });
  it('recalculate replaces calculated lines and keeps filled manual ones', () => {
    const manual = { ...newDraft('PARKING'), amount: '5' };
    const out = recalculatedLines(calc.ok ? calc.lines : [], [{ ...newDraft('BASE_FARE'), amount: '1' }, manual, newDraft('OTHER')]);
    expect(out.map((l) => l.chargeType)).toEqual(['BASE_FARE', 'PARKING']);
  });
  it('filled + plain lines drop blanks and editor keys', () => {
    const lines = [{ ...newDraft('OTHER'), description: 'x' }, newDraft('OTHER')];
    expect(plainLines(filledLines(lines))).toEqual([{ chargeType: 'OTHER', description: 'x', amount: '' }]);
  });
  it('save body trims, and sends refundCredit only for a cancelled job with a credit', () => {
    const filled = [{ chargeType: 'OTHER' as const, description: ' a ', amount: ' 5 ' }];
    expect(chargesSaveBody(filled, { cancellation: 50, refund: true }, true)).toEqual({ lines: [{ chargeType: 'OTHER', description: 'a', amount: '5' }], cancellation: 50, refundCredit: true });
    expect(chargesSaveBody(filled, { cancellation: null, refund: false }, true)).not.toHaveProperty('refundCredit');
  });
  it('billedCalculation waives the base fare for a credited Limousine job only', () => {
    const waived = billedCalculation(calc, true, false);
    expect(waived?.ok && waived.lines[0].cents).toBe(0);
    expect(billedCalculation(calc, true, true)).toBe(calc);
  });
});
