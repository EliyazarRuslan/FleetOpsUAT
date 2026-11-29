import { describe, expect, it } from 'vitest';
import { draftPdfIsBehind, isInterimPdfFor, issueFileName, issuedPdfUrlFor, VOUCHER_PDF_URL } from './pdfUrl';

const A = { slotKey: 'open-hirer', name: 'Tan', url: '/uploads/a.png', signedAt: '2026-11-17T09:00:00.000Z' };
const B = { slotKey: 'close-hirer', name: 'Tan', url: '/uploads/b.png', signedAt: '2026-11-18T09:00:00.000Z' };
const KEY_1 = 'a'.repeat(64);
const KEY_2 = 'b'.repeat(64);
const url = (name: string) => `/uploads/voucher-forms/7/${name}`;

describe('issueFileName — photo-aware interim names', () => {
  it('stays uuid-shaped, so the stored-url guard still accepts it', () => {
    expect(VOUCHER_PDF_URL.test(url(issueFileName(7, [A], { photoKey: KEY_1 })))).toBe(true);
  });

  it('a different photo set gives an interim PDF a new name; the final name ignores photos', () => {
    expect(issueFileName(7, [A], { photoKey: KEY_1 })).not.toBe(issueFileName(7, [A], { photoKey: KEY_2 }));
    expect(issueFileName(7, [A, B], { final: true, photoKey: KEY_1 })).toBe(issueFileName(7, [A, B], { final: true }));
  });
});

describe('isInterimPdfFor / draftPdfIsBehind — signatures only', () => {
  const draft = (pdfUrl: string, signatures = [A]) => ({ id: 7, status: 'DRAFT' as const, pdfUrl, signatures });

  it('any photo set issued for these signatures counts, as does a name from before photo keys', () => {
    expect(isInterimPdfFor(7, [A], url(issueFileName(7, [A], { photoKey: KEY_1 })))).toBe(true);
    expect(isInterimPdfFor(7, [A], issuedPdfUrlFor(7, [A]))).toBe(true);
    expect(draftPdfIsBehind(draft(url(issueFileName(7, [A], { photoKey: KEY_2 }))))).toBe(false);
  });

  it('a newer signature is still behind, whatever the photos', () => {
    expect(draftPdfIsBehind(draft(url(issueFileName(7, [A], { photoKey: KEY_1 })), [A, B]))).toBe(true);
  });

  it("another voucher's file or a non-issued url never matches", () => {
    expect(isInterimPdfFor(8, [A], url(issueFileName(7, [A], { photoKey: KEY_1 })))).toBe(false);
    expect(isInterimPdfFor(7, [A], '/uploads/voucher-forms/7/../x.pdf')).toBe(false);
    expect(isInterimPdfFor(7, [A], null)).toBe(false);
  });
});
