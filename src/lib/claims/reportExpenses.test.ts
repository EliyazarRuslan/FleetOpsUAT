import { describe, expect, it } from 'vitest';
import { parseReportExpenses } from './reportExpenses';

describe('parseReportExpenses', () => {
  it('reads the mobile-filed expense rows with their receipts', () => {
    const raw = JSON.stringify([
      {
        type: 'Petrol', amount: 50, billableToCustomer: true, ccrClaim: true,
        photoUrls: ['/uploads/breakdown-photos/unlinked/u1/r.jpg', 'javascript:alert(1)'],
        forVehicle: 'REPLACEMENT', vehicleNumber: 'SMD6240J',
      },
    ]);
    expect(parseReportExpenses(raw)).toEqual([
      {
        type: 'Petrol', amount: 50, billableToCustomer: true, ccrClaim: true,
        forVehicle: 'REPLACEMENT', vehicleNumber: 'SMD6240J',
        photoUrls: ['/uploads/breakdown-photos/unlinked/u1/r.jpg'],
      },
    ]);
  });

  it('drops rows without a type or a number, and never throws on bad JSON', () => {
    expect(parseReportExpenses(JSON.stringify([{ type: '', amount: 5 }, { type: 'Toll', amount: 'x' }, null]))).toEqual([]);
    expect(parseReportExpenses('{not json')).toEqual([]);
    expect(parseReportExpenses(null)).toEqual([]);
    expect(parseReportExpenses(JSON.stringify({ type: 'Petrol' }))).toEqual([]);
  });
});
