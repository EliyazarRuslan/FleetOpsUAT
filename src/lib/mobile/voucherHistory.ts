import type { VoucherDto } from './types';

/** "3 Oct 2026" in Singapore time. */
export function shortDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
}

/** The voucher's history, oldest first: Issued → Sent → Redeemed, only steps that happened. */
export function voucherHistory(v: Pick<VoucherDto, 'issuedAt' | 'sentAt' | 'redeemedAt'>): string[] {
  const steps: [string, string | null | undefined][] = [
    ['Issued', v.issuedAt],
    ['Sent to customer', v.sentAt],
    ['Redeemed', v.redeemedAt],
  ];
  return steps.flatMap(([label, at]) => {
    const date = shortDate(at);
    return date ? [`${label} ${date}`] : [];
  });
}

