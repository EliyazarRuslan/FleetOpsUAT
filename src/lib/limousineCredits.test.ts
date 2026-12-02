import { describe, expect, it } from 'vitest';
import { LIMOUSINE_CREDIT_TAG, waiveBaseFare, type FareResult } from './limousineRates';
import { creditsRemaining, masterCreditState, masterCreditsSchema } from './limousineAccountRates';

describe('masterCreditState', () => {
  const job = { refunded: false, completed: false, outsourced: false, cancelled: false };
  it('holds the credit until the job is completed or outsourced', () => {
    expect(masterCreditState(job)).toBe('HELD');
    expect(masterCreditState({ ...job, completed: true })).toBe('USED');
    expect(masterCreditState({ ...job, outsourced: true })).toBe('USED');
  });
  it('lets a cancelled job refund the credit or use it', () => {
    expect(masterCreditState({ ...job, cancelled: true })).toBe('USED');
    expect(masterCreditState({ ...job, cancelled: true, refunded: true })).toBe('REFUNDED');
    expect(masterCreditState({ ...job, cancelled: true, refunded: true, completed: true, outsourced: true })).toBe('REFUNDED');
  });
});

describe('waiveBaseFare', () => {
  const fare: FareResult = {
    ok: true,
    lines: [
      { chargeType: 'BASE_FARE', description: 'Transfer — standard', cents: 8000 },
      { chargeType: 'EXTRA_STOP', description: '1 extra stop × S$20.00', cents: 2000 },
      { chargeType: 'MIDNIGHT_SURCHARGE', description: 'Pickup at 2330hrs', cents: 1500 },
    ],
    totalCents: 11500,
  };

  it('zeroes only the base fare and marks it as paid by a Limousine credit', () => {
    const waived = waiveBaseFare(fare);
    expect(waived).toEqual({
      ok: true,
      lines: [
        { chargeType: 'BASE_FARE', description: `Transfer — standard${LIMOUSINE_CREDIT_TAG}`, cents: 0 },
        fare.ok && fare.lines[1],
        fare.ok && fare.lines[2],
      ],
      totalCents: 3500,
    });
  });

  it('is idempotent and passes errors through', () => {
    expect(waiveBaseFare(waiveBaseFare(fare))).toEqual(waiveBaseFare(fare));
    expect(waiveBaseFare({ ok: false, error: 'No rate' })).toEqual({ ok: false, error: 'No rate' });
  });
});

describe('Limousine Credits', () => {
  it('counts what is left after used and held credits, never below zero', () => {
    expect(creditsRemaining({ credits: 5, creditsUsed: 2 })).toBe(3);
    expect(creditsRemaining({ credits: 5, creditsUsed: 1, creditsReserved: 2 })).toBe(2);
    expect(creditsRemaining({ credits: 1, creditsUsed: 3 })).toBe(0);
    expect(creditsRemaining({ credits: null, creditsUsed: 0 })).toBe(0);
    expect(creditsRemaining(null)).toBe(0);
  });

  it('accepts whole, non-negative numbers or null', () => {
    expect(masterCreditsSchema.safeParse(10).success).toBe(true);
    expect(masterCreditsSchema.safeParse(null).success).toBe(true);
    expect(masterCreditsSchema.safeParse(1.5).success).toBe(false);
    expect(masterCreditsSchema.safeParse(-1).success).toBe(false);
  });
});
