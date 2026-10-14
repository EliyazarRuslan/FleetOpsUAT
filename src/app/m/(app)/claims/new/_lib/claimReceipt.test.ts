import { describe, expect, it } from 'vitest';
import { deriveReceiptView } from '@/lib/mobile/receipt';
import { claimReceipt } from './claimReceipt';

const live = { items: [], seen: new Set<string>(), now: 1 };

describe('claimReceipt', () => {
  it('sent claim: Submitted, approval separate, amount shown', () => {
    const r = claimReceipt({ clientClaimId: 'c1', categoryLabel: 'Parking', amountSgd: 12.5, queued: false, tally: { urls: ['/u'], queued: 0, rejected: [] }, picked: 1, submittedAt: 1 });
    const view = deriveReceiptView(r, live);
    expect(r.title).toBe('Parking claim');
    expect(view.headline.label).toBe('Submitted');
    expect(view.lines.find((l) => l.key === 'claim')?.value).toMatch(/12\.50 · Approval is separate/);
  });

  it('queued claim: saved on this phone; photos matched on the client claim id', () => {
    const r = claimReceipt({ clientClaimId: 'c1', categoryLabel: 'ERP', amountSgd: 3, queued: true, tally: null, picked: 0, submittedAt: 1 });
    expect(deriveReceiptView(r, live).headline.label).toBe('Saved on this phone — waiting to send');
    expect(r.evidenceMatch).toEqual([{ field: 'clientClaimId', value: 'c1' }]);
  });
});
