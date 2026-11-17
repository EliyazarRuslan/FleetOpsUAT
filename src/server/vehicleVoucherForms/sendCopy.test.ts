import { afterEach, describe, expect, it, vi } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { composeVoucherEmail, recordKindFor, recordReplyTo } from './sendCopy';

const form = (over: Partial<{ voucherNo: string; vehicleNumber: string | null; signatures: { slotKey: string }[] }> = {}) => ({
  voucherNo: 'VF-000042', vehicleNumber: 'SNB4821K', signatures: [], ...over,
}) as never;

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
