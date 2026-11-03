import { describe, expect, it } from 'vitest';
import { voucherHistory } from './voucherHistory';

describe('voucherHistory — issued / sent / redeemed labels', () => {
  it('lists only the steps that happened, oldest first', () => {
    expect(voucherHistory({ issuedAt: '2026-10-03T02:00:00Z', sentAt: null, redeemedAt: null })).toEqual(['Issued 3 Oct 2026']);
    expect(
      voucherHistory({ issuedAt: '2026-10-03T02:00:00Z', sentAt: '2026-10-04T02:00:00Z', redeemedAt: '2026-10-05T02:00:00Z' }),
    ).toEqual(['Issued 3 Oct 2026', 'Sent to customer 4 Oct 2026', 'Redeemed 5 Oct 2026']);
  });
  it('skips invalid dates', () => {
    expect(voucherHistory({ issuedAt: 'bad', sentAt: undefined, redeemedAt: undefined })).toEqual([]);
  });
});
