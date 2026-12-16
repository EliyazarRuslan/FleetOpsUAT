// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const nav = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => '/workshop',
  useRouter: () => ({ replace: (url: string) => { nav.search = url.split('?')[1] ?? ''; } }),
}));
vi.mock('@/hooks/useModulePermissions', () => ({ useModulePermissions: () => ({ canDo: () => true }) }));
vi.mock('./_components/QuotationPanel', () => ({ default: () => null }));
vi.mock('./_components/JobQuotations', () => ({ default: () => <p>Quotations body</p> }));
vi.mock('./_components/CheckInForm', () => ({ default: () => null }));
vi.mock('@/components/fleet/WorkshopHistoryPanel', () => ({ default: () => null }));
vi.mock('./_components/WorkshopSummary', () => ({ default: () => <p>Summary</p> }));

import WorkshopPage from './page';

const job = (id: string, plate: string, workshopName: string, checkedInAt: string, status = 'ONGOING') => ({
  id, vehicleId: id, workshopName, workOrderNumber: null, repairType: 'SERVICING', status, mileageIn: null,
  quotationAmount: null, quotationStatus: null, estimatedReadyAt: null, nextWorkshopJob: null, checkedInAt,
  completedAt: null, notes: null, daysInWorkshop: 0, vehicle: { vehicleNumber: plate, model: 'Corolla', vehicleType: null, cceOwner: 'ALICE' }, createdBy: null,
});

const JOBS = [
  { ...job('1', 'SNA1A', 'Zeta Motors', '2026-10-10T00:00:00Z'), quotationAmount: 1234.5 },
  job('2', 'SNB2B', 'Alpha Works', '2026-09-01T00:00:00Z', 'PENDING'),
  job('3', 'SNC3C', 'Zeta Motors', '2026-08-01T00:00:00Z'),
];

beforeEach(() => {
  nav.search = '';
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: JOBS, meta: { total: 3, page: 1, limit: 200 } }))));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><WorkshopPage /></QueryClientProvider>);
}

it('loads every job and lists the longest stay first', async () => {
  renderPage();
  await waitFor(() => expect(screen.getByText('3 active jobs')).toBeTruthy());
  const plates = screen.getAllByTitle(/^Open job details for/).map((b) => b.getAttribute('title'));
  expect(plates.slice(0, 3)).toEqual(['Open job details for SNC3C', 'Open job details for SNB2B', 'Open job details for SNA1A']);
  const listCall = vi.mocked(fetch).mock.calls.map(([u]) => String(u)).find((u) => u.startsWith('/api/workshop?'));
  expect(listCall).toContain('limit=200');
});

it('shows the same SGD quote on the desktop table and narrow-screen card', async () => {
  renderPage();
  expect(await screen.findAllByText('SGD 1,234.50')).toHaveLength(2);
});

it('opens the job detail drawer from the plate', async () => {
  renderPage();
  await waitFor(() => expect(screen.getByText('3 active jobs')).toBeTruthy());
  fireEvent.click(screen.getAllByTitle('Open job details for SNB2B')[0]);
  const drawer = await screen.findByRole('dialog', { name: 'Workshop job SNB2B' });
  expect(within(drawer).getByText('Alpha Works')).toBeTruthy();
  expect(within(drawer).getByText('Quotations body')).toBeTruthy();
});
