// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import RecoveriesPage from './page';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><RecoveriesPage /></QueryClientProvider>);
}

const openCase = (id: string, plate: string, customerName: string) => ({
  id, vehicleId: id, status: 'OPEN', severity: 'MEDIUM', urgency: 'NON_URGENT', summary: 'Flat battery', location: null,
  towRequired: false, workshopName: null, recoveryTeam: null, towVendor: null, onsiteVendor: null, recoveryStatus: null,
  appointmentAt: null, customerName, customerPhone: null, incidentType: 'BREAKDOWN', claimType: null, assignedTo: null,
  assignedCce: null, reportedAt: '2026-10-09T08:00:00Z', resolvedAt: null, minutesSinceReport: 30,
  vehicle: { vehicleNumber: plate, model: 'Hiace', cceOwner: null }, reportedByUser: null, assignedToUser: null, holderName: null,
});

it('shows a retryable load error instead of falsely claiming All clear', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok: false, status: 503 }).mockResolvedValue({ ok: true, json: async () => ({ success: true, data: [] }) }));
  renderPage();
  expect((await screen.findByRole('alert')).textContent).toContain('Could not refresh recovery cases');
  expect(screen.queryByText('All clear')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('All clear')).toBeTruthy();
});

it('filters open cases by search and names the shared category once', async () => {
  const data = [openCase('a', 'SBA1111A', 'Acme'), openCase('b', 'SKX2222B', 'Globex')];
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, data }) }));
  renderPage();
  expect(screen.getByRole('button', { name: 'New recovery' })).toBeTruthy();
  const table = await screen.findByRole('region', { name: 'Open recovery cases' });
  expect(within(table).queryByRole('columnheader', { name: 'Category' })).toBeNull();
  expect(screen.getByText('All cases shown: Breakdown · Non urgent')).toBeTruthy();
  fireEvent.change(screen.getByRole('textbox', { name: 'Search recovery cases' }), { target: { value: 'globex' } });
  expect(within(table).queryAllByText('SBA1111A')).toHaveLength(0);
  expect(within(table).getAllByText('SKX2222B').length).toBeGreaterThan(0);
});
