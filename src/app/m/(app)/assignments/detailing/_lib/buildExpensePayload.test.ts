import { describe, it, expect } from 'vitest';
import { buildExpensePayload } from './buildExpensePayload';
import type { VehicleExpenseRow } from '../_components/types';

const row = (o: Partial<VehicleExpenseRow>): VehicleExpenseRow => ({
  type: 'Petrol', amount: '30.99', billable: 'YES', ccrClaim: 'NO', photoUrls: [], forVehicle: '', ...o,
});
const plates = { userVehicle: 'SNN8731G', replacementVehicle: 'SMC3685J' };

describe('buildExpensePayload', () => {
  it('resolves the plate from the role', () => {
    const out = buildExpensePayload(
      [row({ forVehicle: 'USER' }), row({ forVehicle: 'REPLACEMENT', type: 'ERP', amount: '4' }), row({})],
      plates,
    );
    expect(out.map((r) => [r.forVehicle, r.vehicleNumber])).toEqual([
      ['USER', 'SNN8731G'], ['REPLACEMENT', 'SMC3685J'], [undefined, undefined],
    ]);
    expect(out[0]).toMatchObject({ type: 'Petrol', amount: 30.99, billableToCustomer: true, ccrClaim: false });
  });
  it('drops blank rows and rows without a type or a numeric amount', () => {
    expect(buildExpensePayload([row({ type: '', amount: '', billable: '', ccrClaim: '' }), row({ amount: 'x' })], plates)).toEqual([]);
  });
  it('omits the plate when the replacement plate is blank', () => {
    expect(buildExpensePayload([row({ forVehicle: 'REPLACEMENT' })], { userVehicle: 'A', replacementVehicle: '' })[0].vehicleNumber).toBeUndefined();
  });
});
