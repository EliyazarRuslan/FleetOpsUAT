/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import ClaimsTable from './ClaimsTable';
import type { ClaimListRow } from './types';

afterEach(cleanup);

const row = (over: Partial<ClaimListRow> = {}): ClaimListRow => ({
  id: 1, jobId: 'J1', submittedAt: '2026-10-01T00:00:00.000Z', approvalStatus: 'PENDING',
  tripAllowanceTotal: 4, numDetails: 2, majorClaimTier: null, ccrEmail: 'c@gb.com', token: null,
  source: 'MOBILE', vehicleNumber: 'SMR1', company: 'Acme', jobDate: '2026-10-01', detailId: 'CRSVC1',
  jobPic: null, runnerName: 'Ali', photoCount: 0, vehExpenseAmount: null, rplExpenseAmount: null,
  amendmentCount: 0, ...over,
});

describe('ClaimsTable', () => {
  it('shows the detail count with an amended badge when the claim was amended', () => {
    render(<ClaimsTable rows={[row({ amendmentCount: 2 })]} loading={false} onReview={() => {}} />);
    expect(screen.getAllByText(/amended ×2/i).length).toBeGreaterThan(0);
  });

  it('shows no amended badge on an untouched claim', () => {
    render(<ClaimsTable rows={[row()]} loading={false} onReview={() => {}} />);
    expect(screen.queryByText(/amended/i)).toBeNull();
  });
});
