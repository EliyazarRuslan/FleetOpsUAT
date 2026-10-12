import { describe, expect, it } from 'vitest';
import { EMPTY_VOUCHER, voucherPayload } from './issueVoucherForm';

describe('voucherPayload', () => {
  it('sends only the type when nothing else is filled', () => {
    expect(voucherPayload(EMPTY_VOUCHER)).toEqual({ type: 'RECOVERY' });
  });

  it('trims text, parses a non-negative amount and ends validity at SG midnight', () => {
    expect(voucherPayload({ ...EMPTY_VOUCHER, type: 'EXCHANGE', customerCode: ' C1 ', amount: '50.5', validUntil: '2026-10-31', notes: ' hi ' })).toEqual({
      type: 'EXCHANGE',
      customerCode: 'C1',
      amount: 50.5,
      validUntil: new Date('2026-10-31T23:59:59+08:00').toISOString(),
      notes: 'hi',
    });
  });

  it('drops a negative or non-numeric amount', () => {
    expect(voucherPayload({ ...EMPTY_VOUCHER, amount: '-1' })).toEqual({ type: 'RECOVERY' });
    expect(voucherPayload({ ...EMPTY_VOUCHER, amount: 'abc' })).toEqual({ type: 'RECOVERY' });
  });
});
