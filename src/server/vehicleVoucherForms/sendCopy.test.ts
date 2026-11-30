import { afterEach, describe, expect, it, vi } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { composeVoucherEmail, recordKindFor, recordReplyTo } from './sendCopy';

type FormOver = Partial<{ voucherNo: string; vehicleNumber: string | null; signatures: { slotKey: string }[]; status: string }>;
const form = (over: FormOver = {}) => ({
  voucherNo: 'VF-000042', vehicleNumber: 'SNB4821K', signatures: [], status: 'SIGNED', ...over,
}) as never;
const draft = (over: FormOver = {}) => form({ status: 'DRAFT', ...over });

describe('recordKindFor', () => {
  const rental = getVoucherTemplate('rental-st-commercial');
  it('rental: handover until the close leg is signed, then return', () => {
    expect(recordKindFor(rental, form({ signatures: [{ slotKey: 'open-hirer' }] }))).toBe('handover');
    expect(recordKindFor(rental, form({ signatures: [{ slotKey: 'open-hirer' }, { slotKey: 'close-hirer' }] }))).toBe('return');
  });
  it('exchange forms are an exchange record', () => {
    expect(recordKindFor(getVoucherTemplate('exchange-passenger'), form())).toBe('exchange');
    expect(recordKindFor(getVoucherTemplate('exchange-commercial'), form({ signatures: [{ slotKey: 'cust-in-customer' }] }))).toBe('exchange');
  });
});

describe('composeVoucherEmail', () => {
  it('builds the subject from kind + plate', () => {
    const m = composeVoucherEmail(form(), getVoucherTemplate('exchange-commercial'));
    expect(m.subject).toBe('Goldbell vehicle exchange record — SNB4821K');
    expect(m.text).toContain('VF-000042');
  });

  it('calls a service breakdown form a service breakdown record', () => {
    const t = getVoucherTemplate('service-breakdown');
    expect(recordKindFor(t, form())).toBe('service breakdown');
    expect(composeVoucherEmail(form(), t).subject).toBe('Goldbell vehicle service breakdown record — SNB4821K');
  });

  it('strips CR/LF from the subject (header injection)', () => {
    const m = composeVoucherEmail(form({ vehicleNumber: 'SNB1\r\nBcc: evil@x.com' }), getVoucherTemplate('exchange-commercial'));
    expect(m.subject).not.toMatch(/[\r\n]/);
    expect(m.subject).toBe('Goldbell vehicle exchange record — SNB1 Bcc: evil@x.com');
  });

  it('escapes the note in HTML and keeps it plain in text', () => {
    const m = composeVoucherEmail(form(), getVoucherTemplate('exchange-commercial'), '<script>x</script>\nline 2\u0007');
    expect(m.html).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(m.html).not.toContain('<script>');
    expect(m.text).toContain('<script>x</script>\nline 2');
    expect(m.text).not.toContain('\u0007');
  });

  it('falls back to the voucher number with no plate', () => {
    expect(composeVoucherEmail(form({ vehicleNumber: null }), getVoucherTemplate('rental-lt-passenger')).subject)
      .toBe('Goldbell vehicle handover record — VF-000042');
  });
});

describe('recordReplyTo', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('uses a single valid address, else nothing', () => {
    vi.stubEnv('VEHICLE_RECORD_REPLY_TO', 'ops@goldbell.com.sg');
    expect(recordReplyTo()).toBe('ops@goldbell.com.sg');
    vi.stubEnv('VEHICLE_RECORD_REPLY_TO', 'a@b.com, c@d.com');
    expect(recordReplyTo()).toBeUndefined();
    vi.stubEnv('VEHICLE_RECORD_REPLY_TO', '');
    expect(recordReplyTo()).toBeUndefined();
  });
});

describe('composeVoucherEmail — interim copy (a stage still to sign)', () => {
  const rental = getVoucherTemplate('rental-st-passenger');
  const exchange = getVoucherTemplate('exchange-passenger');

  it('a fully signed voucher keeps today\'s wording byte-for-byte', () => {
    const m = composeVoucherEmail(form({ signatures: [{ slotKey: 'open-hirer' }, { slotKey: 'close-hirer' }] }), rental, 'Thanks');
    expect(m.subject).toBe('Goldbell vehicle return record — SNB4821K');
    expect(m.text).toBe([
      'Dear Customer,', '', 'Please find attached the vehicle return record VF-000042 for SNB4821K.', '', 'Thanks', '',
      'Regards,', 'Goldbell Car Rental',
    ].join('\n'));
    expect(m.html).toBe([
      '<p>Dear Customer,</p>',
      '<p>Please find attached the vehicle return record <strong>VF-000042</strong> for SNB4821K.</p>',
      '<p style="white-space:pre-line">Thanks</p>',
      '<p>Regards,<br>Goldbell Car Rental</p>',
    ].join('\n'));
  });

  it('says which stage is signed and that the voucher is still in progress', () => {
    const m = composeVoucherEmail(draft({ signatures: [{ slotKey: 'open-hirer' }] }), rental);
    expect(m.subject).toBe('Goldbell vehicle handover record — SNB4821K — Open rental signed (voucher in progress)');
    expect(m.text).toBe([
      'Dear Customer,', '',
      'Please find attached the vehicle handover record VF-000042 for SNB4821K, as signed so far: Open rental.',
      'This voucher is still in progress and is not complete yet.', '',
      'Regards,', 'Goldbell Car Rental',
    ].join('\n'));
    expect(m.html).toContain('as signed so far: Open rental.</p>');
    expect(m.html).toContain('<p>This voucher is still in progress and is not complete yet.</p>');
  });

  it('a SIGNED voucher always gets the final wording', () => {
    const signed = { voucherNo: 'VF-000042', vehicleNumber: 'SNB4821K', signatures: [{ slotKey: 'open-hirer' }], status: 'SIGNED' } as never;
    expect(composeVoucherEmail(signed, rental).subject).toBe('Goldbell vehicle handover record — SNB4821K');
  });

  it('a DRAFT is always an interim copy — even with every stage signed (its final PDF is not issued yet)', () => {
    const m = composeVoucherEmail(draft({ signatures: [{ slotKey: 'open-hirer' }, { slotKey: 'close-hirer' }] }), rental);
    expect(m.subject).toBe('Goldbell vehicle return record — SNB4821K — Open rental and Close rental signed (voucher in progress)');
    expect(m.text).toContain('not complete yet');
  });

  it('names several signed stages in template order', () => {
    const m = composeVoucherEmail(draft({ signatures: [{ slotKey: 'repl-out-customer' }, { slotKey: 'cust-in-customer' }] }), exchange);
    expect(m.subject).toBe(
      'Goldbell vehicle exchange record — SNB4821K — Form 1 · Customer vehicle · Check-in and Form 2 · Replacement vehicle · Check-out signed (voucher in progress)',
    );
  });

  it('keeps the subject one line and within 200 characters', () => {
    const m = composeVoucherEmail(draft({ vehicleNumber: 'SNB1\r\nBcc: x@y.z', signatures: [{ slotKey: 'cust-in-customer' }, { slotKey: 'cust-out-customer' }, { slotKey: 'repl-out-customer' }] }), exchange);
    expect(m.subject).not.toMatch(/[\r\n]/);
    expect(m.subject.length).toBeLessThanOrEqual(200);
    // Too long to name every stage: it counts them, and never loses "in progress".
    expect(m.subject).toBe('Goldbell vehicle exchange record — SNB1 Bcc: x@y.z — 3 stages signed (voucher in progress)');
  });
});
