import { describe, expect, it } from 'vitest';
import { startedByLine } from './voucherList';

describe('startedByLine — who started a voucher the CCR picked up from a job', () => {
  it('names the other CCR', () => {
    expect(startedByLine({ createdByName: 'Ahmad Tan' }, 'Bala')).toBe('Started by Ahmad Tan');
  });

  it('says nothing on the CCR’s own voucher, however the name is spaced or cased', () => {
    expect(startedByLine({ createdByName: 'Bala' }, 'Bala')).toBeNull();
    expect(startedByLine({ createdByName: ' bala ' }, 'Bala')).toBeNull();
  });

  it('says nothing when either name is unknown', () => {
    expect(startedByLine({ createdByName: null }, 'Bala')).toBeNull();
    expect(startedByLine({ createdByName: 'Ahmad' }, '')).toBeNull();
  });
});
