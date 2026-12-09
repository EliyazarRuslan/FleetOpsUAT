import { describe, expect, it } from 'vitest';
import type { NewJobFare } from './newJob';
import { costInputsOf, newJobCharges, pickedSubconCost, savedAccountId, subconCostOf, subconQuotesOf, type NewJobChargesInput, type QueryResult } from './newJobPricing';

const ACCOUNT = '123e4567-e89b-12d3-a456-426614174000';
const fare = (over: Partial<NewJobFare> = {}) => ({
  serviceType: 'TRANSFER', pickupDate: '2026-03-01', pickupTime: '09:00', pickups: [], dropoffs: [], vehicleType: 'Sedan', accountId: ACCOUNT, ...over,
}) as unknown as NewJobFare;

const idle = <T,>(data?: T): QueryResult<T> => ({ data, isError: false, error: null });
const failed = <T,>(message: string): QueryResult<T> => ({ isError: true, error: new Error(message) });

const chargesInput = (over: Partial<NewJobChargesInput> = {}): NewJobChargesInput => ({
  ...costInputsOf(fare(), null, false), fare: fare(), claimCredit: false, creditsLeft: 0,
  master: idle(), rates: idle(), general: idle(), additional: idle(), ...over,
});

describe('savedAccountId', () => {
  it('passes only a saved account id', () => {
    expect(savedAccountId(ACCOUNT)).toBe(ACCOUNT);
    expect(savedAccountId('ACME')).toBeUndefined();
    expect(savedAccountId(null)).toBeUndefined();
  });
});

describe('costInputsOf', () => {
  it('works out what the price needs', () => {
    expect(costInputsOf(null, null, true)).toMatchObject({ rateSet: 'standard', accountId: undefined, malaysia: false, hasItems: false, comparing: false, needsAdditional: false });
    const disposal = fare({ serviceType: 'DISPOSAL', malaysiaDestination: 'KUALA_LUMPUR', peakEvent: true, items: { boosterSeats: 1, babySeats: 0, outsideCity: false } } as unknown as Partial<NewJobFare>);
    expect(costInputsOf(disposal, null, false)).toMatchObject({ rateSet: 'peak', accountId: ACCOUNT, malaysia: true, hasItems: true, needsAdditional: true });
    expect(costInputsOf(fare(), 'sub-1', false).needsAdditional).toBe(true);
    expect(costInputsOf(fare(), null, true).comparing).toBe(true);
    expect(costInputsOf(fare({ vehicleType: ' ' }), null, true).comparing).toBe(false);
  });
});

describe('newJobCharges', () => {
  it('has nothing to price without a job', () => {
    expect(newJobCharges(chargesInput({ fare: null }))).toBeNull();
  });

  it('asks for a Vehicle Type', () => {
    expect(newJobCharges(chargesInput({ fare: fare({ vehicleType: '' }) }))).toEqual({ ok: false, error: 'Set a Vehicle Type to price the job.' });
  });

  it('reports the first sheet that failed', () => {
    expect(newJobCharges(chargesInput({ rates: failed('rates down'), additional: failed('extras down') }))).toEqual({ ok: false, error: 'rates down' });
  });

  it('waits for the sheets it needs', () => {
    expect(newJobCharges(chargesInput())).toBeNull();
    expect(newJobCharges(chargesInput({ rates: idle({ data: [] }) }))).toBeNull(); // Master contract still loading
  });

  it('says when the matrix has no row for the vehicle type', () => {
    const result = newJobCharges(chargesInput({ rates: idle({ data: [] }), master: idle({ data: null }) }));
    expect(result).toEqual({ ok: false, error: 'No row for “Sedan” in the Rates matrix.' });
  });
});

describe('subcon costs', () => {
  const subcon = { id: 'sub-1', name: 'Sub One' };

  it('reports a failed sheet, else waits for both sheets', () => {
    expect(subconCostOf(fare(), subcon, failed('sheet down'), idle())).toEqual({ ok: false, error: 'sheet down' });
    expect(subconCostOf(fare(), subcon, idle(), failed('extras down'))).toEqual({ ok: false, error: 'extras down' });
    expect(subconCostOf(fare(), subcon, undefined, idle({ data: [] }))).toBeNull();
  });

  it('prices the picked subcon only when one is picked', () => {
    expect(pickedSubconCost(fare(), null, idle(), idle())).toBeNull();
    expect(pickedSubconCost(null, 'sub-1', idle(), idle())).toBeNull();
    expect(pickedSubconCost(fare(), 'sub-1', failed('sheet down'), idle())).toEqual({ ok: false, error: 'sheet down' });
    expect(pickedSubconCost(fare(), 'sub-1', idle(), idle())).toBeNull();
  });

  it('quotes every subcon while comparing', () => {
    expect(subconQuotesOf(fare(), false, [subcon], [], idle())).toBeNull();
    expect(subconQuotesOf(fare(), true, undefined, [], idle())).toBeNull();
    expect(subconQuotesOf(fare(), true, [subcon], [failed('down')], idle())).toEqual([{ subcon, cost: { ok: false, error: 'down' } }]);
  });
});
