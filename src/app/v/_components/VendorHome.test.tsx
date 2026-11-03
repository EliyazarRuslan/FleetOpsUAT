/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import VendorHome from './VendorHome';
import { ANON, renderWithVendorClient, stubVendorFetch, type Route } from './testUtils';

const { router, search } = vi.hoisted(() => ({ router: { replace: vi.fn() }, search: { value: '' } }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(search.value),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  router.replace.mockReset();
  search.value = '';
});

const ME: Route = { status: 200, body: { success: true, data: { displayName: 'Ali', username: 'ali@shop.sg', mustChangePassword: false, vendorName: 'Ali Motors' } } };
const KPIS: Route = { status: 200, body: { success: true, data: { awaitingQuote: 3, pendingApproval: 2, authorised: 1, avgApprovalHours: 4.24 } } };

function job(id: string, quotationStatus: string | null, statusLabel: string) {
  return {
    workshopJobId: id, vehicleNumber: `SGA${id}X`, vehicleModel: 'Toyota Corolla', jobRef: null, jobStatus: 'OPEN',
    quotationId: 1, quotationStatus, statusLabel, releasedAt: '2026-10-19T02:30:00.000Z', updatedAt: '2026-10-19T02:30:00.000Z',
  };
}
const list = (rows: unknown[], total = rows.length): Route => ({ status: 200, body: { success: true, data: rows, meta: { total } } });

describe('vendor home', () => {
  it('shows KPIs, tab counts and the ACTION bucket by default with a Write quote CTA', async () => {
    const fetchFn = stubVendorFetch({
      'GET /api/vendor/auth/me': ME,
      'GET /api/vendor/kpis': KPIS,
      'GET /api/vendor/jobs?bucket=ACTION&page=1': list([job('1', 'AWAITING_VENDOR', 'Quote needed')]),
    });
    renderWithVendorClient(<VendorHome />);
    expect(screen.getByTestId('kpi-skeleton')).toBeInTheDocument();
    expect(await screen.findByText('4.2 h')).toBeInTheDocument();

    const tabs = screen.getByRole('navigation', { name: 'Job buckets' });
    const action = within(tabs).getByRole('link', { name: /Quote needed/ });
    expect(action).toHaveAttribute('aria-current', 'page');
    expect(action).toHaveTextContent('3');
    expect(within(tabs).getByRole('link', { name: /History/ })).toHaveAttribute('href', '/v?bucket=HISTORY');
    expect(within(tabs).getByRole('link', { name: /History/ })).toHaveTextContent(/^History$/);

    const cta = await screen.findByRole('link', { name: 'Write quote — SGA1X' });
    expect(cta).toHaveAttribute('href', '/v/jobs/1');
    expect(fetchFn).toHaveBeenCalledWith('/api/vendor/jobs?bucket=ACTION&page=1', expect.anything());
  });

  it.each([
    ['PENDING', 'PENDING', 'View'],
    ['AUTHORISED', 'APPROVED', 'Open job'],
    ['HISTORY', 'APPROVED', 'View'],
  ])('reads ?bucket=%s from the URL and offers %s → %s', async (bucket, status, cta) => {
    search.value = `bucket=${bucket}&page=2`;
    stubVendorFetch({
      'GET /api/vendor/auth/me': ME,
      'GET /api/vendor/kpis': KPIS,
      [`GET /api/vendor/jobs?bucket=${bucket}&page=2`]: list([job('7', status, 'x')], 120),
    });
    renderWithVendorClient(<VendorHome />);
    expect(await screen.findByRole('link', { name: `${cta} — SGA7X` })).toBeInTheDocument();
    expect(screen.getByText('51–100 of 120')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '← Prev' })).toHaveAttribute('href', `/v?bucket=${bucket}`);
    expect(screen.getByRole('link', { name: 'Next →' })).toHaveAttribute('href', `/v?bucket=${bucket}&page=3`);
  });

  it('shows the bucket empty state', async () => {
    search.value = 'bucket=AUTHORISED';
    stubVendorFetch({ 'GET /api/vendor/auth/me': ME, 'GET /api/vendor/kpis': KPIS, 'GET /api/vendor/jobs?bucket=AUTHORISED&page=1': list([]) });
    renderWithVendorClient(<VendorHome />);
    expect(await screen.findByText(/No authorised work at the moment/)).toBeInTheDocument();
  });

  it('sends anonymous visitors to sign in and pending changes to the password page', async () => {
    stubVendorFetch({ 'GET /api/vendor/auth/me': ANON });
    renderWithVendorClient(<VendorHome />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v/login'));
    cleanup();
    stubVendorFetch({ 'GET /api/vendor/auth/me': { status: 200, body: { success: true, data: { displayName: 'A', username: 'a@b.sg', mustChangePassword: true, vendorName: null } } } });
    renderWithVendorClient(<VendorHome />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v/password'));
  });
});
