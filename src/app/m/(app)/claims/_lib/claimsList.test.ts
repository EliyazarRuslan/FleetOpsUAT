import { describe, expect, it } from 'vitest';
import type { CustomerClaimDto } from '@/lib/mobile/types';
import { bucketClaims, claimTabOptions } from './claimsList';

const claim = (id: string, status: string): CustomerClaimDto => ({
  id,
  claimRef: `CC-${id}`,
  category: 'ERP',
  amount: 12.5,
  status,
  createdAt: '2026-10-10T02:00:00Z',
});

describe('bucketClaims — pending / approved / rejected from the server status', () => {
  const claims = [
    claim('1', 'SUBMITTED'),
    claim('2', 'APPROVED'),
    claim('3', 'REJECTED'),
    claim('4', 'BILLED'),
    claim('5', 'SOMETHING_ELSE'),
  ];

  it('keeps submitted (and unknown) claims pending — never approved', () => {
    const b = bucketClaims(claims);
    expect(b.pending.map((c) => c.id)).toEqual(['1', '5']);
  });

  it('puts approved and billed claims under Approved, rejected under Rejected', () => {
    const b = bucketClaims(claims);
    expect(b.approved.map((c) => c.id)).toEqual(['2', '4']);
    expect(b.rejected.map((c) => c.id)).toEqual(['3']);
  });

  it('labels tabs with counts once loaded', () => {
    expect(claimTabOptions(bucketClaims(claims)).map((o) => o.label)).toEqual([
      'Pending · 2',
      'Approved · 2',
      'Rejected · 1',
    ]);
    expect(claimTabOptions(null).map((o) => o.label)).toEqual(['Pending', 'Approved', 'Rejected']);
  });

  it('never offers a Paid tab', () => {
    expect(claimTabOptions(null).some((o) => /paid/i.test(o.label))).toBe(false);
  });
});
