import { afterEach, describe, expect, it, vi } from 'vitest';
import { PREOPEN_TEMPLATE } from '@/lib/vehicleVouchers/preopenTemplate';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { findTemplate, mapRow, parseSentTo, parseSignatures, type VoucherRow } from './voucherRows';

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

describe('parseSignatures — sign-time hash (M1)', () => {
  it('keeps a well-formed sha256 and drops a malformed one', () => {
    const good = 'b'.repeat(64);
    const raw = JSON.stringify([
      { slotKey: 'a', name: 'A', url: '/uploads/a.png', signedAt: 'x', sha256: good },
      { slotKey: 'b', name: 'B', url: '/uploads/b.png', signedAt: 'x', sha256: 'nope' },
    ]);
    const [a, b] = parseSignatures(raw);
    expect(a.sha256).toBe(good);
    expect(b).not.toHaveProperty('sha256');
  });
});

describe('findTemplate — damage billing fields', () => {
  afterEach(() => vi.unstubAllEnvs());
  const closeKeys = (t: ReturnType<typeof findTemplate>) => t!.sections.find((s) => s.key === 'close')!.fields.map((f) => f.key);

  it('flag off: the registry template itself (no warning-lights question)', () => {
    expect(findTemplate('ccr-st-rental-passenger')).toBe(getVoucherTemplate('ccr-st-rental-passenger'));
  });

  it('flag on: the rental Close leg carries the warning-lights question; unknown ids are still null', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    expect(closeKeys(findTemplate('ccr-st-rental-passenger')).at(-1)).toBe('warningLights');
    expect(findTemplate('nope')).toBeNull();
  });
});

describe('findTemplate — pre-open template (gated accessor)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('resolves the pre-open id regardless of the pre-open flag (existing records keep rendering)', () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    expect(findTemplate('pre-open-check')).toBe(PREOPEN_TEMPLATE);
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    expect(findTemplate('pre-open-check')).toBe(PREOPEN_TEMPLATE);
  });

  it('damage billing on: the pre-open (CHECKLIST) is untouched; rentals still get warning lights', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    expect(findTemplate('pre-open-check')).toBe(PREOPEN_TEMPLATE);
    const close = findTemplate('ccr-st-rental-passenger')!.sections.find((s) => s.key === 'close')!;
    expect(close.fields.map((f) => f.key)).toContain('warningLights');
  });
});
