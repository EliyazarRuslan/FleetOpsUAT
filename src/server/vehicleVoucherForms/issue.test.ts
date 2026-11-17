import { describe, expect, it } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import type { VoucherSignature } from '@/lib/vehicleVouchers/types';
import { issueFileName, looksLikeCompletePdf, pendingStageKeys, signedStageKeys } from './issue';
import { VOUCHER_PDF_URL } from './sendCopy';

const sig = (slotKey: string, signedAt = '2026-11-17T09:00:00', sha256?: string): VoucherSignature => ({
  slotKey, name: 'Tan', url: `/uploads/sig/${slotKey}.png`, signedAt, ...(sha256 ? { sha256 } : {}),
});

describe('issueFileName', () => {
  it('names the file from the signatures, deterministically', () => {
    const a = issueFileName(7, [sig('open-hirer', '2026-11-17T09:00:00', 'aa')]);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/);
    expect(issueFileName(7, [sig('open-hirer', '2026-11-17T09:00:00', 'aa')])).toBe(a);
    expect(issueFileName(8, [sig('open-hirer', '2026-11-17T09:00:00', 'aa')])).not.toBe(a);
    expect(issueFileName(7, [sig('open-hirer', '2026-11-17T09:00:00', 'aa'), sig('close-hirer', '2026-11-18T09:00:00', 'bb')])).not.toBe(a);
    // order of the array does not matter
    const two = [sig('close-hirer', '2026-11-18T09:00:00', 'bb'), sig('open-hirer', '2026-11-17T09:00:00', 'aa')];
    expect(issueFileName(7, two)).toBe(issueFileName(7, [...two].reverse()));
  });

  it('changes with the signing time, the image hash, or the url when there is no hash', () => {
    const a = issueFileName(7, [sig('open-hirer', '2026-11-17T09:00:00', 'aa')]);
    expect(issueFileName(7, [sig('open-hirer', '2026-11-17T09:00:01', 'aa')])).not.toBe(a);
    expect(issueFileName(7, [sig('open-hirer', '2026-11-17T09:00:00', 'ab')])).not.toBe(a);
    const unhashed = sig('open-hirer');
    expect(issueFileName(7, [unhashed])).not.toBe(issueFileName(7, [{ ...unhashed, url: '/uploads/sig/other.png' }]));
    // The printed name is not part of the identity — only what was signed, when.
    expect(issueFileName(7, [{ ...unhashed, name: 'Lim' }])).toBe(issueFileName(7, [unhashed]));
  });

  it('builds a url the pdf and send routes accept', () => {
    expect(`/uploads/voucher-forms/7/${issueFileName(7, [sig('open-hirer')])}`).toMatch(VOUCHER_PDF_URL);
  });
});

describe('signed / pending stages', () => {
  it('lists signed and pending stages in template order', () => {
    const t = getVoucherTemplate('exchange-passenger');
    expect(signedStageKeys(t, [sig('repl-out-customer')])).toEqual(['repl-out']);
    expect(pendingStageKeys(t, [sig('repl-out-customer')])).toEqual(['cust-in', 'cust-out', 'repl-in']);
    expect(pendingStageKeys(t, [])).toEqual(['cust-in', 'cust-out', 'repl-out', 'repl-in']);
  });

  it('rental: open signed leaves close pending; both signed leaves nothing', () => {
    const t = getVoucherTemplate('rental-st-passenger');
    expect(signedStageKeys(t, [sig('open-hirer')])).toEqual(['open']);
    expect(pendingStageKeys(t, [sig('open-hirer')])).toEqual(['close']);
    expect(pendingStageKeys(t, [sig('open-hirer'), sig('close-hirer')])).toEqual([]);
    expect(signedStageKeys(t, [sig('close-hirer'), sig('open-hirer')])).toEqual(['open', 'close']);
  });
});

describe('looksLikeCompletePdf — may an already-stored file be reused?', () => {
  const pdf = (body: string) => Buffer.from(body);

  it('a file that starts with %PDF- and ends with %%EOF is complete', () => {
    expect(looksLikeCompletePdf(pdf('%PDF-1.7\nbody\n%%EOF\n'))).toBe(true);
    expect(looksLikeCompletePdf(pdf('%PDF-1.4\nbody\n%%EOF'))).toBe(true);
  });

  it('a file cut short, not a PDF, or empty is not', () => {
    expect(looksLikeCompletePdf(pdf('%PDF-1.7\nbody, then the write stopped'))).toBe(false);
    expect(looksLikeCompletePdf(pdf('<html>not found</html>%%EOF'))).toBe(false);
    expect(looksLikeCompletePdf(Buffer.alloc(0))).toBe(false);
  });

  it('%%EOF only counts in the last 1 KB (an earlier revision’s marker is not the end)', () => {
    expect(looksLikeCompletePdf(pdf(`%PDF-1.7\n%%EOF\n${'x'.repeat(2048)}`))).toBe(false);
    expect(looksLikeCompletePdf(pdf(`%PDF-1.7\n${'x'.repeat(2048)}\n%%EOF\n`))).toBe(true);
  });
});
