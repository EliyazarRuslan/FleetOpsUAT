/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DayReceiptAmendmentRows } from './DayReceiptAmendmentRows';
import type { LedgerLine } from './types';

afterEach(cleanup);

const line: Extract<LedgerLine, { kind: 'JOB' }> = {
  kind: 'JOB', id: '101', category: 'DETAILING', jobRef: 'CRSVC00310', vehicleNumber: 'SMR9039G', startTime: '14:32',
  otStart: null, otEnd: null, numDetails: 2, majorClaimAmount: 0, detailAmount: 4, tripAllowance: 4, amount: 4, deductions: [],
  visitSeq: 1, remarks: 'customer waited', detailReason: '3 sub jobs done',
  amendments: [{ fromDetails: 1, toDetails: 2, by: 'Yusni', at: '2026-10-05T06:37:00.000Z', reason: 'customer added a second car', via: 'MOBILE' }],
  pendingDelta: { id: 9, detailsDelta: 1, amountDelta: 2, reason: 'customer added a second car', approvalStatus: 'PENDING' },
};

const inTable = (ui: React.ReactNode) => render(<table><tbody>{ui}</tbody></table>);

describe('DayReceiptAmendmentRows', () => {
  it('shows the chain, the remarks and the pending delta with approve/reject for deciders', () => {
    const onDecide = vi.fn();
    inTable(<DayReceiptAmendmentRows line={line} canDecide onDecide={onDecide} deciding={false} />);
    expect(screen.getByText(/amended 1 → 2/i)).toBeInTheDocument();
    expect(screen.getAllByText(/customer added a second car/).length).toBeGreaterThan(0);
    expect(screen.getByText(/remarks: customer waited/i)).toBeInTheDocument();
    expect(screen.getByText(/details: “3 sub jobs done”/)).toBeInTheDocument();
    expect(screen.getByText(/\+1 detail · SGD 2\.00/)).toBeInTheDocument();
    expect(screen.getByText(/· 14:37/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /approve delta/i }));
    expect(onDecide).toHaveBeenCalledWith(9, 'approve');
    fireEvent.click(screen.getByRole('button', { name: /actions for the \+1 detail top-up/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /reject delta/i }));
    expect(onDecide).toHaveBeenCalledWith(9, 'reject');
  });

  it('hides the decision buttons without rights', () => {
    inTable(<DayReceiptAmendmentRows line={line} canDecide={false} onDecide={() => {}} deciding={false} />);
    expect(screen.queryByRole('button', { name: /approve delta/i })).toBeNull();
  });

  it('hides the decision buttons once the delta is decided', () => {
    const decided = { ...line, pendingDelta: { ...line.pendingDelta!, approvalStatus: 'REJECTED' as const } };
    inTable(<DayReceiptAmendmentRows line={decided} canDecide onDecide={() => {}} deciding={false} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(/^rejected$/i)).toBeInTheDocument();
  });

  it('puts the detail reason before the remarks, and only when present', () => {
    inTable(<DayReceiptAmendmentRows line={{ ...line, amendments: undefined, pendingDelta: null }} canDecide onDecide={() => {}} deciding={false} />);
    const rows = screen.getAllByRole('row');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(/details: “3 sub jobs done”/);
    expect(rows[1]).toHaveTextContent(/remarks: customer waited/);
    cleanup();
    inTable(<DayReceiptAmendmentRows line={{ ...line, detailReason: null }} canDecide onDecide={() => {}} deciding={false} />);
    expect(screen.queryByText(/details:/)).toBeNull();
  });

  it('renders nothing for a plain line', () => {
    const { container } = inTable(<DayReceiptAmendmentRows line={{ ...line, remarks: null, detailReason: null, amendments: undefined, pendingDelta: null }} canDecide onDecide={() => {}} deciding={false} />);
    expect(container.querySelectorAll('tr')).toHaveLength(0);
  });
});
