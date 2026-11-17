import { describe, expect, it } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { stageFieldGate } from './stageGate';

const t = getVoucherTemplate('rental-lt-passenger');
const DETAILS = { 'details.hirer': 'Tan', 'details.makeModel': 'Hiace', 'details.vehicleRegNo': 'SNB1' };

describe('stageFieldGate', () => {
  it('holds the signature on blank details first and points at the Details card', () => {
    expect(stageFieldGate(t, 'open', {})).toMatchObject({
      ready: false,
      reason: '3 answers still needed in Details: Hirer, Make / model, Vehicle reg no.',
      targetId: 'voucher-section-details',
    });
  });
  it('then holds it with the stage gate text and points at the stage', () => {
    expect(stageFieldGate(t, 'open', DETAILS)).toMatchObject({
      ready: false,
      reason: '38 answers still needed in Open rental: Date out, Time out, Remote / key set…',
      targetId: 'voucher-section-open',
    });
  });
  it('ignores details already locked by an earlier signature', () => {
    expect(stageFieldGate(t, 'close', {}, new Set(['details', 'open']))).toMatchObject({ targetId: 'voucher-section-close' });
  });
  it('is undefined for a stage with nothing blank or unknown', () => {
    expect(stageFieldGate(t, 'nope', {})).toBeUndefined();
  });
});
