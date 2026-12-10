import { describe, expect, it } from 'vitest';
import { classify409, OPEN_VOUCHER_UNSIGNED_QUEUE_MESSAGE } from './conflict409';
import { OPEN_VOUCHER_UNSIGNED_CODE, openVoucherUnsignedMessage } from '@/lib/vehicleVouchers/retired';
import type { QueuedItem } from './queue';

const item = (over: Partial<QueuedItem> = {}): QueuedItem =>
  ({ id: 'i1', url: '/api/mobile/voucher-forms', method: 'POST', body: {}, kind: 'voucher-draft', createdAt: 0, conflictOn409: true, ...over }) as QueuedItem;

describe('OPEN_VOUCHER_UNSIGNED (a Close refused while the car’s Open is unsigned)', () => {
  it('the server wording is exact', () => {
    expect(OPEN_VOUCHER_UNSIGNED_CODE).toBe('OPEN_VOUCHER_UNSIGNED');
    expect(openVoucherUnsignedMessage('VF-000123', 'SPC9289U')).toBe(
      "Open voucher VF-000123 for SPC9289U isn't signed yet. Ask the office to void it if it was abandoned.",
    );
  });

  it('is final: set aside with the server’s own reason, never retried', () => {
    const error = openVoucherUnsignedMessage('VF-000123', 'SPC9289U');
    expect(classify409(item(), { code: OPEN_VOUCHER_UNSIGNED_CODE, error })).toEqual({ action: 'set-aside', message: error });
  });

  it('falls back to a fixed line when the server sent no reason', () => {
    expect(classify409(item(), { code: OPEN_VOUCHER_UNSIGNED_CODE })).toEqual({
      action: 'set-aside', message: OPEN_VOUCHER_UNSIGNED_QUEUE_MESSAGE,
    });
  });

  it('an item that does not opt into conflicts is dropped as before — still not retried', () => {
    expect(classify409(item({ conflictOn409: false }), { code: OPEN_VOUCHER_UNSIGNED_CODE })).toEqual({ action: 'drop' });
  });
});
