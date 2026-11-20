import { describe, expect, it, vi } from 'vitest';
import { planRepeatCharges } from './repeatPricing';
import { emptyAccountMasterRateValues } from '@/lib/limousineAccountRates';
import { emptyRateValues } from '@/lib/limousineRates';
import { noAdditionalItems } from '@/lib/limousineTrip';
import type { LimousineFare } from '@/lib/limousinePricing';

const ACCOUNT = '11111111-2222-4333-8444-555555555555';
const SOURCE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const VEHICLE = 'S-Class';
/** Two contract periods for the account: Dec 2026 at S$80, Feb 2027 onwards (open) at S$70. General S$100. */
const PERIODS = [
  { id: 'feb', effectiveFrom: '2027-02-01', effectiveTo: null, updatedAt: '' },
  { id: 'dec', effectiveFrom: '2026-12-01', effectiveTo: '2026-12-31', updatedAt: '' },
];
const PRICE: Record<string, string> = { dec: '80.00', feb: '70.00' };

const ok = (data: unknown) => ({ ok: true, status: 200, body: { success: true, data } });

function api(sourceLines: { chargeType: string; description: string; amount: string }[], opts: { periodsStatus?: number } = {}) {
  return vi.fn(async (url: string) => {
    const u = new URL(url, 'http://test');
    if (u.pathname === `/api/limousine/accounts/${ACCOUNT}/master-rates`) {
      if (opts.periodsStatus) return { ok: false, status: opts.periodsStatus, body: { success: false, error: 'Master Contracts are not set up yet' } };
      const date = u.searchParams.get('date');
      if (!date) return ok(PERIODS);
      const p = PERIODS.find((x) => x.effectiveFrom <= date && (!x.effectiveTo || x.effectiveTo >= date));
      return ok(p ? { ...emptyAccountMasterRateValues(), ...p, standard: [{ vehicleType: VEHICLE, values: { ...emptyRateValues(), transferRate: PRICE[p.id] } }] } : null);
    }
    if (u.pathname === '/api/limousine/rates') return ok([{ vehicleType: VEHICLE, values: { ...emptyRateValues(), transferRate: '100.00' } }]);
    if (u.pathname === `/api/bookings/${SOURCE_ID}/charges`) return ok({ lines: sourceLines, cancellation: null });
    throw new Error(`Unexpected ${url}`);
  });
}

const fare = (over: Partial<LimousineFare> = {}): LimousineFare & { accountId: string } => ({
  serviceType: 'TRANSFER', accountId: ACCOUNT, vehicleType: VEHICLE, pickupDate: '2026-12-15', pickupTime: '09:00',
  dropoffDate: null, dropoffTime: null, items: noAdditionalItems, peakEvent: false,
  pickups: [{ locationType: 'NON_AIRPORT', detail: 'Hotel A' }], dropoffs: [{ locationType: 'NON_AIRPORT', detail: 'Office B' }],
  ...over,
});
const parking = { chargeType: 'PARKING', description: 'Car park', amount: '5.00' };
const waiting = { chargeType: 'WAITING_TIME', description: '30 min', amount: '15.00' };

const plan = (dates: string[], sourceStart: string, sourceLines: typeof parking[], f = fare({ pickupDate: sourceStart }), opts = {}) => {
  const getJson = api(sourceLines, opts);
  return { getJson, result: planRepeatCharges({ sourceId: SOURCE_ID, fare: f, sourceStart, sourceEnd: sourceStart, dates }, getJson) };
};

describe('planRepeatCharges — Master contract windows', () => {
  it('copies in the same period as the source are left as exact copies', async () => {
    const { result } = plan(['2026-12-01', '2026-12-20', '2026-12-31'], '2026-12-15', [{ chargeType: 'BASE_FARE', description: 'Transfer — standard', amount: '80.00' }, parking]);
    expect(await result).toEqual({ charges: {}, failed: [] });
  });

  it('source inside the window, copies outside — general rate, custom lines carried forward', async () => {
    const { result } = plan(['2026-11-30', '2026-12-20', '2027-01-15'], '2026-12-15', [{ chargeType: 'BASE_FARE', description: 'Transfer — standard', amount: '80.00' }, parking, waiting]);
    const { charges, failed } = await result;
    expect(failed).toEqual([]);
    expect(Object.keys(charges).sort()).toEqual(['2026-11-30', '2027-01-15']);
    for (const d of ['2026-11-30', '2027-01-15']) {
      expect(charges[d]).toEqual([
        { chargeType: 'BASE_FARE', description: 'Transfer — standard', amount: '100.00' },
        parking, waiting,
      ]);
    }
  });

  it('source outside, copies into each period — that period’s rate (latest open-ended one too)', async () => {
    const { result } = plan(['2026-12-31', '2027-01-31', '2027-02-01', '2028-06-01'], '2027-01-10', [{ chargeType: 'BASE_FARE', description: 'Transfer — standard', amount: '100.00' }, parking]);
    const { charges } = await result;
    expect(Object.keys(charges).sort()).toEqual(['2026-12-31', '2027-02-01', '2028-06-01']);
    expect(charges['2026-12-31'][0].amount).toBe('80.00');
    expect(charges['2027-02-01'][0].amount).toBe('70.00');
    expect(charges['2028-06-01'][0].amount).toBe('70.00');
    expect(charges['2027-02-01'][1]).toEqual(parking);
  });

  it('a hand-overridden base fare is replaced by the new period’s price; the discount follows the contract rule', async () => {
    // Outside any contract with a 10% discount → into December: contract rates are final, no discount.
    const f = fare({ pickupDate: '2027-01-10', items: { ...noAdditionalItems, discountPercent: 10 } });
    const { result } = plan(['2026-12-10'], '2027-01-10', [{ chargeType: 'BASE_FARE', description: 'Agreed', amount: '95.00' }, { chargeType: 'DISCOUNT', description: '10%', amount: '9.50' }], f);
    expect((await result).charges['2026-12-10']).toEqual([{ chargeType: 'BASE_FARE', description: 'Transfer — standard', amount: '80.00' }]);
  });

  it('reports a copy it can’t price (e.g. no vehicle type) — it keeps the original charges', async () => {
    const { result } = plan(['2027-01-05'], '2026-12-15', [parking], fare({ vehicleType: '' }));
    const { charges, failed } = await result;
    expect(charges).toEqual({});
    expect(failed).toEqual([{ date: '2027-01-05', error: expect.stringContaining('No vehicle type') }]);
  });

  it('does nothing without a linked account, or when Master contracts aren’t set up (503)', async () => {
    const noAccount = plan(['2027-01-05'], '2026-12-15', [parking], { ...fare(), accountId: 'C12345678' });
    expect(await noAccount.result).toEqual({ charges: {}, failed: [] });
    expect(noAccount.getJson).not.toHaveBeenCalled();
    const notSetUp = plan(['2027-01-05'], '2026-12-15', [parking], fare(), { periodsStatus: 503 });
    expect(await notSetUp.result).toEqual({ charges: {}, failed: [] });
  });
});
