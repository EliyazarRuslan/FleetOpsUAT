/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithVendorClient, stubVendorFetch, type Route } from '../../../_components/testUtils';
import JobView from './JobView';

const { router } = vi.hoisted(() => ({ router: { replace: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  router.replace.mockReset();
});

const ME: Route = { status: 200, body: { success: true, data: { displayName: 'Ali', username: 'ali@shop.sg', mustChangePassword: false, vendorName: 'Ali Motors' } } };

const DETAIL = {
  workshopJobId: 'wj1', vehicleNumber: 'SGA1234X', vehicleModel: 'Toyota Corolla', jobRef: 'J-0042', jobStatus: 'OPEN',
  ccrScope: 'Front bumper respray', ccrRemarks: 'Customer reports scratch [redacted]',
  photos: [0, 1, 2].map((index) => ({ index, url: `/api/vendor/jobs/wj1/photos/${index}` })),
  approvedSubtotal: 0,
  quotations: [{
    id: 9, ref: 'Q-0009', kind: 'ORIGINAL', status: 'REJECTED', statusLabel: 'Rejected — please revise', revision: 1,
    subtotal: 450, taxAmount: 40.5, totalAmount: 490.5, rejectionReason: 'Labour too high', submittedAt: null,
    authorisedAt: null, estimatedReadyAt: null,
    lines: [{ itemType: 'labor', description: 'Respray bumper', quantity: 1, unitPrice: 450, totalPrice: 450 }],
  }],
  timeline: [
    { at: '2026-10-19T01:00:00.000Z', kind: 'RELEASED', actor: null, note: null, revision: null },
    { at: '2026-10-19T02:00:00.000Z', kind: 'SUBMITTED', actor: 'Ali', note: null, revision: 1 },
    { at: '2026-10-19T03:00:00.000Z', kind: 'REJECTED', actor: 'Ben Lim', note: 'Labour too high', revision: 1 },
  ],
};

function renderJob(detail: Route) {
  stubVendorFetch({ 'GET /api/vendor/auth/me': ME, 'GET /api/vendor/jobs/wj1': detail });
  return renderWithVendorClient(<JobView id="wj1" />);
}

describe('vendor job page', () => {
  it('shows a skeleton, then the vehicle, CCR notes, quotation totals and timeline', async () => {
    renderJob({ status: 200, body: { success: true, data: DETAIL } });
    expect(screen.getByText('Loading job')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'SGA1234X' })).toBeInTheDocument();
    expect(screen.getByText('Front bumper respray')).toBeInTheDocument();
    expect(screen.getByText('J-0042')).toBeInTheDocument();
    expect(screen.getByText('$490.50')).toBeInTheDocument();
    expect(document.querySelector('[data-slot="quote-editor"]')).not.toBeNull();

    const timeline = screen.getByRole('heading', { name: 'Timeline' }).closest('section') as HTMLElement;
    const items = within(timeline).getAllByRole('listitem');
    expect(items.map((li) => li.querySelector('p')?.textContent)).toEqual([
      'Released to you', 'Quote submitted (r1)', 'Needs changes (current)',
    ]);
    expect(items[2]).toHaveAttribute('aria-current', 'step');
    expect(within(items[2]).getByText(/Ben Lim/)).toBeInTheDocument();
    expect(within(items[2]).getByText('Labour too high')).toBeInTheDocument();
  });

  it('renders the same friendly view for a 404', async () => {
    renderJob({ status: 404, body: { success: false, error: 'Job not found' } });
    expect(await screen.findByRole('heading', { name: "This job isn't available" })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Back to your jobs/ })).toHaveAttribute('href', '/v');
  });

  it('lazy-loads sized thumbnails and steps through photos with the keyboard', async () => {
    renderJob({ status: 200, body: { success: true, data: DETAIL } });
    const thumb = await screen.findByRole('button', { name: 'Open photo 2 of 3' });
    const img = within(thumb).getByRole('img');
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img).toHaveAttribute('width', '160');

    fireEvent.click(thumb);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByAltText('Vehicle condition, 2 of 3')).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowRight' });
    expect(within(dialog).getByAltText('Vehicle condition, 3 of 3')).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowRight' });
    expect(within(dialog).getByAltText('Vehicle condition, 1 of 3')).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowLeft' });
    expect(within(dialog).getByAltText('Vehicle condition, 3 of 3')).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
