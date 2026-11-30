// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ClaimReport, ClaimSubmission } from '@/lib/claims/claimCardTypes';
import ClaimSubmissionRow from './ClaimSubmissionRow';

afterEach(cleanup);

const report: ClaimReport = {
  id: 'r2', visitSeq: 1, numberOfDetail: 3, majorJobClaim: null, totalTripAllowance: 6, remarks: 'customer waited',
  detailReason: '3 sub jobs done', amendments: [], expenses: [],
};
const submission: ClaimSubmission = {
  id: 7, submittedBy: 'Yusni', numDetails: 3, majorClaimTier: null, majorClaimAmount: null, tripAllowanceTotal: 6,
  overtimeStart: null, overtimeEnd: null, overtimeHours: null, overtimeReason: null, approvalStatus: 'PENDING',
  approvedByName: null, rejectionReason: null, submittedAt: '2026-10-05T06:32:00.000Z', source: 'MOBILE',
  amendmentCount: 0, reports: [report], deltas: [],
};

describe('ClaimSubmissionRow', () => {
  it('shows the detail-count reason under the visit line', () => {
    const onAmend = vi.fn();
    render(<ClaimSubmissionRow s={submission} canAmend onAmend={onAmend} />);
    expect(screen.getByText(/Visit 1 · 3 details/)).toBeInTheDocument();
    expect(screen.getByText('“3 sub jobs done”')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /amend claim for visit 1/i }));
    expect(onAmend).toHaveBeenCalledWith(report);
  });

  it('omits the reason line when the report carries none', () => {
    render(<ClaimSubmissionRow s={{ ...submission, reports: [{ ...report, detailReason: null }] }} canAmend={false} onAmend={() => {}} />);
    expect(screen.queryByText('“3 sub jobs done”')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  // Field bug 2026-11-30: the CCR's petrol expense was filed but the Command
  // Center showed only the claim and allowance.
  it("lists the visit's vehicle expenses with plate, flags and receipt", () => {
    const expenses = [{
      type: 'Petrol', amount: 50, billableToCustomer: true, ccrClaim: true,
      forVehicle: 'REPLACEMENT' as const, vehicleNumber: 'SMD6240J', photoUrls: ['/uploads/r.jpg'],
    }];
    render(<ClaimSubmissionRow s={{ ...submission, reports: [{ ...report, expenses }] }} canAmend={false} onAmend={() => {}} />);
    const list = screen.getByRole('list', { name: 'Vehicle expenses' });
    expect(list).toHaveTextContent('Petrol');
    expect(list).toHaveTextContent('SMD6240J (replacement)');
    expect(list).toHaveTextContent('Billable yes');
    expect(list).toHaveTextContent('CCR claim yes');
    expect(screen.getByRole('link', { name: 'Receipt' })).toHaveAttribute('href', '/uploads/r.jpg');
  });
});
