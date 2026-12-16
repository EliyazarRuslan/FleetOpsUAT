// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ClaimSubmission } from '@/lib/claims/claimCardTypes';

const m = vi.hoisted(() => ({ canDo: vi.fn() }));
vi.mock('@/hooks/useModulePermissions', () => ({
  useModulePermissions: () => ({ loaded: true, canView: true, canCreate: true, canEdit: () => true, canDo: m.canDo }),
}));
vi.mock('@/components/ui/Toast', () => ({ toast: vi.fn() }));

import ClaimAllowanceCard from './ClaimAllowanceCard';

const submission: ClaimSubmission = {
  id: 7, submittedBy: 'Yusni', numDetails: 2, majorClaimTier: null, majorClaimAmount: null, tripAllowanceTotal: 4,
  overtimeStart: null, overtimeEnd: null, overtimeHours: null, overtimeReason: null, approvalStatus: 'PENDING',
  approvedByName: null, rejectionReason: null, submittedAt: '2026-10-05T06:32:00.000Z', source: 'MOBILE',
  amendmentCount: 1,
  reports: [{
    id: 'r2', visitSeq: 1, numberOfDetail: 2, majorJobClaim: null, totalTripAllowance: 4, remarks: 'customer waited', detailReason: null,
    amendments: [{ fromDetails: 1, toDetails: 2, by: 'y@gb.com', at: '2026-10-05T06:37:00.000Z', reason: 'second car', via: 'MOBILE' }],
    expenses: [],
  }],
  deltas: [{ id: 9, detailsDelta: 1, amountDelta: 2, reason: 'second car', approvalStatus: 'PENDING' }],
};

async function open() {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, data: [submission] }) }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ClaimAllowanceCard jobId="J1" />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: /Claim and allowance/ }));
  await screen.findByText('Yusni');
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('ClaimAllowanceCard', () => {
  it('shows the amendment chip with the reason, the delta line and an Amend button when allowed', async () => {
    m.canDo.mockReturnValue(true);
    await open();
    const chip = screen.getByText('Amended ×1');
    expect(chip.getAttribute('title')).toContain('second car');
    expect(chip.getAttribute('title')).toContain('1 → 2');
    expect(screen.getByText('+1 detail')).toBeTruthy();
    expect(screen.getByText('SGD 2.00')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Amend/ })).toBeTruthy();
  });

  it('hides the Amend button without incentives:ccr-amend', async () => {
    m.canDo.mockImplementation((action: string) => action !== 'ccr-amend');
    await open();
    expect(screen.queryByRole('button', { name: /^Amend/ })).toBeNull();
    expect(m.canDo).toHaveBeenCalledWith('ccr-amend');
  });

  it('notes "Same trip — SGD 0.00" when this job is a same-trip follower', async () => {
    m.canDo.mockReturnValue(false);
    const trip = { tripId: 't', canEdit: false, members: [{ jobId: 'J1', isSelf: true, claims: [{ state: 'SAME_TRIP_ZERO' }] }] };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: url.endsWith('/same-trip') ? trip : [] }),
    })));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ClaimAllowanceCard jobId="J1" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Same trip — SGD 0.00')).toBeTruthy();
  });

  it('shows the submissions as plain rows on a flat section, keeping the card shell for other pages', async () => {
    m.canDo.mockReturnValue(false);
    await open();
    const rows = screen.getByText('Yusni').closest('.flat-rows');
    expect(rows).toBeTruthy();
    expect(rows?.classList.contains('flat-unbox')).toBe(true);
    expect(rows?.closest('section')?.classList.contains('flat-section')).toBe(true);
    // The box classes stay on the elements: the recovery-completed drawer is not flat and still needs them.
    expect(rows?.closest('section')?.classList.contains('cc-card')).toBe(true);
    expect(rows?.classList.contains('rounded-lg')).toBe(true);
  });
});
