// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { DayReceiptFailureRow } from './DayReceiptFailureRow';
import { FailureChips } from './DayReceiptRows';
import type { LedgerLine } from './types';

afterEach(cleanup);

type JobLine = Extract<LedgerLine, { kind: 'JOB' }>;
const LINE: JobLine = {
  kind: 'JOB', id: 'drfail_1', category: 'DETAILING', jobRef: 'CRSVC00261', vehicleNumber: 'SMN9370U',
  startTime: null, otStart: null, otEnd: null, numDetails: 1, majorClaimAmount: 0, detailAmount: 2,
  tripAllowance: 2, amount: 2, deductions: [],
  failure: { at: '2026-09-24T06:05:00.000Z', by: 'Ravi Kumar (CCR)', reason: 'Customer cancelled at pickup', reviewedAt: null, reviewedBy: null },
};
const inTable = (ui: React.ReactNode) => render(<table><tbody>{ui}</tbody></table>);

describe('DayReceiptFailureRow', () => {
  it('shows who failed it, when and why, and lets the CCE keep the pay', () => {
    const onReview = vi.fn();
    inTable(<DayReceiptFailureRow line={LINE} canEdit reviewing={false} onReview={onReview} />);
    expect(screen.getByText('Failed 14:05')).toBeTruthy();
    expect(screen.getByText(/by Ravi Kumar \(CCR\)/)).toBeTruthy();
    expect(screen.getByText('“Customer cancelled at pickup”')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Keep the failed visit pay/ }));
    expect(onReview).toHaveBeenCalledWith(LINE);
  });

  it('hides OK without edit rights', () => {
    inTable(<DayReceiptFailureRow line={LINE} canEdit={false} reviewing={false} onReview={vi.fn()} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('treats a deduction as the review and hides OK', () => {
    const deducted = { ...LINE, deductions: [{ id: 1, date: '2026-09-24', targetKind: 'JOB' as const, targetRef: 'drfail_1', amount: 2, remarks: 'Not justified', byName: 'Alice', at: '2026-09-25T01:00:00Z' }] };
    inTable(<DayReceiptFailureRow line={deducted} canEdit reviewing={false} onReview={vi.fn()} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Reviewed — deducted below')).toBeTruthy();
  });

  it('renders nothing for a normal job line', () => {
    const { container } = inTable(<DayReceiptFailureRow line={{ ...LINE, failure: undefined }} canEdit reviewing={false} onReview={vi.fn()} />);
    expect(container.querySelector('tr')).toBeNull();
  });
});

describe('FailureChips', () => {
  it('flags FAILED + Review until reviewed', () => {
    render(<FailureChips line={LINE} />);
    expect(screen.getByText('Failed')).toBeTruthy();
    expect(screen.getByText('Review')).toBeTruthy();
  });
  it('shows Reviewed once the CCE tapped OK', () => {
    render(<FailureChips line={{ ...LINE, failure: { ...LINE.failure!, reviewedAt: '2026-09-25T01:00:00Z', reviewedBy: 'Alice' } }} />);
    expect(screen.getByText('Reviewed')).toBeTruthy();
  });
});
