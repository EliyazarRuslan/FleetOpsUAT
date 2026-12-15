import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ sql: { NVarChar: () => 'NVarChar' } }));

import { duplicateDate, isDuplicateTarget, loadDuplicateSource } from './duplicateJob';

describe('isDuplicateTarget', () => {
  it('allows another rental lane only', () => {
    expect(isDuplicateTarget('CLOSE_RENTAL', 'OPEN_RENTAL')).toBe(true);
    expect(isDuplicateTarget('SAFEKEEPING', 'OPEN_RENTAL')).toBe(true);
    expect(isDuplicateTarget('OPEN_RENTAL', 'OPEN_RENTAL')).toBe(false);
    expect(isDuplicateTarget('0930', 'OPEN_RENTAL')).toBe(false);
    expect(isDuplicateTarget('RETURNS', 'OPEN_RENTAL')).toBe(false);
  });
});

describe('duplicateDate', () => {
  it('never lands in the past', () => {
    expect(duplicateDate('2026-09-20', '2026-09-30')).toBe('2026-09-30');
    expect(duplicateDate('2026-10-02', '2026-09-30')).toBe('2026-10-02');
    expect(duplicateDate('', '2026-09-30')).toBe('2026-09-30');
  });
});

describe('loadDuplicateSource', () => {
  const pool = (row: Record<string, unknown> | undefined) => ({
    request: () => ({ input() { return this; }, query: async () => ({ recordset: row ? [row] : [] }) }),
  }) as unknown as Parameters<typeof loadDuplicateSource>[0];

  it('copies only the customer / vehicle facts and resolves the source lane', async () => {
    const src = await loadDuplicateSource(pool({
      vehicle_number: 'SLX7639T', vehicle_model: 'HIACE', agreement_no: 'N', agreement_source: 'MANUAL', username: 'Tan', contact_number: '9123',
      company: 'SHEN JIE', address: '1 Road', job_scope: 'Close Rental', job_type: 'Rental', job_pic: 'Alice',
      user_email: '', remarks: null, time_slot: 'RETURNS', replacement_vehicle: 'GBJ5048D',
      detail_id: 'CRSVC00261', job_date_iso: '2026-09-30',
    }), 'job-1', true);
    expect(src).toEqual({
      fields: {
        vehicleNumber: 'SLX7639T', vehicleModel: 'HIACE', agreementNo: 'N', agreementSource: 'MANUAL', username: 'Tan', contactNumber: '9123',
        company: 'SHEN JIE', address: '1 Road', jobScope: 'Close Rental', jobType: 'Rental', jobPic: 'Alice',
      },
      jobDate: '2026-09-30',
      lane: 'CLOSE_RENTAL',
      ref: 'CRSVC00261',
    });
  });

  it('is null for an unknown job', async () => {
    expect(await loadDuplicateSource(pool(undefined), 'nope', false)).toBeNull();
  });
});
