import { describe, it, expect } from 'vitest';
import { splitExpenseClaims, type FiledExpenseRow } from './expenseClaimSplit';

const r = (o: Partial<FiledExpenseRow>): FiledExpenseRow => ({
  type: 'Petrol', amount: 30.99, billableToCustomer: false, ccrClaim: true, photoUrls: [], ...o,
});

describe('splitExpenseClaims', () => {
  it('buckets CCR-claim rows by role, unspecified → user', () => {
    const out = splitExpenseClaims([
      r({ forVehicle: 'USER', vehicleNumber: 'SNN8731G' }),
      r({ type: 'ERP', amount: 4 }),
      r({ forVehicle: 'REPLACEMENT', vehicleNumber: 'SMC3685J', type: 'Car Park', amount: 2 }),
      r({ ccrClaim: false, amount: 999 }),
    ]);
    expect(out.veh).toEqual({ declared: true, amount: 34.99, remarks: 'SNN8731G · Petrol $30.99 · ERP $4.00' });
    expect(out.rpl).toEqual({ declared: true, amount: 2, remarks: 'SMC3685J · Car Park $2.00' });
  });
  it('is undeclared with nulls when nothing is claimed', () => {
    expect(splitExpenseClaims([r({ ccrClaim: false })]).veh).toEqual({ declared: false, amount: null, remarks: null });
    expect(splitExpenseClaims(undefined).rpl.declared).toBe(false);
  });
});
