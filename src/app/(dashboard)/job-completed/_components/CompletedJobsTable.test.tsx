// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import CompletedJobsTable from './CompletedJobsTable';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('keeps the company inside the clickable phone card out of the tab order', () => {
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(300);
  const job = {
    id: 'job', company: 'Long company name', jobDate: null, timeSlot: null, vehicleNumber: 'SBA1234A',
    vehicleModel: null, jobPic: null, jobScope: null, pickUpBy: null, detailId: null, taskStatus: null,
    runnerStatus: null, completedAt: null, submissionId: null, tripAllowanceTotal: null, claimApprovalStatus: null, source: null,
  };
  render(<CompletedJobsTable rows={[job]} loading={false} filtered={false} resetKey="all" onOpen={vi.fn()}
    canReopen={false} canApproveReopen={false} onReopen={vi.fn()} onReviewReopen={vi.fn()} />);
  const [card, desktop] = screen.getAllByText(job.company);
  expect(card.closest('[role="button"]')).toBeTruthy();
  expect(card.hasAttribute('tabindex')).toBe(false);
  expect(desktop.tabIndex).toBe(0);
});
