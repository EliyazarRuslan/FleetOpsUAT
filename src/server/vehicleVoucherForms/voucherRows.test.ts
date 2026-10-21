import { describe, expect, it } from 'vitest';
import { mapRow, parseSentTo, type VoucherRow } from './voucherRows';

const row: VoucherRow = {
  id: 42, voucher_type: 'ccr-st-rental-passenger', status: 'SIGNED', job_id: null, vehicle_number: 'SNB4821K', company: null,
  form_data: '{}', signatures: '[]', pdf_url: null, created_by_mobile_user: 'u1', created_by_name: 'Ahmad',
  created_at: '2026-10-21T01:00:00Z', updated_at: null, signed_at: null,
};

describe('customer copy stamp on the voucher DTO', () => {
  it('maps sent_at / sent_to when the columns exist', () => {
    const form = mapRow({ ...row, sent_at: '2026-10-21T06:05:00Z', sent_to: 'a@x.sg, b@y.sg' });
    expect(form.sentAt).toBe('2026-10-21T06:05:00.000Z');
    expect(form.sentTo).toEqual(['a@x.sg', 'b@y.sg']);
  });

  it('is empty before the migration or before any send', () => {
    expect(mapRow(row)).toMatchObject({ sentAt: null, sentTo: [] });
    expect(parseSentTo(null)).toEqual([]);
    expect(parseSentTo('a@x.sg,,b@y.sg,c@z.sg,d@w.sg')).toEqual(['a@x.sg', 'b@y.sg', 'c@z.sg']);
  });
});
