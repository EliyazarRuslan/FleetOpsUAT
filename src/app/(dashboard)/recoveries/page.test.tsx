// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
  expect(screen.getByRole('button', { name: '+ New breakdown' })).toBeTruthy();
  const table = await screen.findByRole('region', { name: 'Open recovery cases' });
  expect(within(table).queryByRole('columnheader', { name: 'Category' })).toBeNull();
  expect(screen.getByText('All cases shown: Breakdown · Non urgent')).toBeTruthy();
  fireEvent.change(screen.getByRole('textbox', { name: 'Search recovery cases' }), { target: { value: 'globex' } });
  await waitFor(() => expect(within(table).queryAllByText('SBA1111A')).toHaveLength(0));
  expect(within(table).getAllByText('SKX2222B').length).toBeGreaterThan(0);
});

function stubCases(data: unknown[], meta?: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, data, meta }) });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

it('pages the closed history so the count matches the rows (33 closed → 20 + 13)', async () => {
  const closed = Array.from({ length: 33 }, (_, i) => ({
    ...openCase(`r${i}`, `SR${String(i).padStart(4, '0')}A`, 'Acme'), status: i < 3 ? 'CANCELLED' : 'RESOLVED',
    resolvedAt: new Date(Date.UTC(2026, 9, 1, 0, 33 - i)).toISOString(),
  }));
  stubCases(closed);
  renderPage();
  const toggle = await screen.findByRole('button', { name: /Show 33 closed cases/ });
  expect(toggle.textContent).toContain('30 resolved · 3 cancelled');
  fireEvent.click(toggle);
  const section = screen.getByRole('region', { name: 'Closed cases' });
  expect(within(section).getAllByRole('listitem')).toHaveLength(20);
  expect(within(section).getByText('1–20 of 33 closed cases')).toBeTruthy();
  fireEvent.click(within(section).getByRole('button', { name: 'Next page' }));
  expect(within(section).getAllByRole('listitem')).toHaveLength(13);
});

it('keeps a case open when only its planner job completed or was cancelled', async () => {
  // A case and its planner job are independent: the CCR may still be on the way.
  const done = { ...openCase('d', 'SPB2038D', 'Acme'), holderName: 'Ali', sourceJob: { id: 'j', status: 'COMPLETED' } };
  const cancelled = { ...openCase('c', 'SPC3049C', 'Acme'), sourceJob: { id: 'k', status: 'CANCELLED' } };
  stubCases([done, cancelled]);
  renderPage();
  const table = await screen.findByRole('region', { name: 'Open recovery cases' });
  expect(within(table).getByRole('button', { name: 'Close case for SPB2038D' })).toBeTruthy();
  expect(within(table).getByRole('button', { name: 'Close case for SPC3049C' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /closed case/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /Close case record/ })).toBeNull();
});

it('offers every status in the filter, including Cancelled', async () => {
  stubCases([openCase('a', 'SBA1111A', 'Acme')]);
  renderPage();
  fireEvent.click(await screen.findByRole('combobox', { name: 'Status' }));
  const labels = screen.getAllByRole('option').map((o) => o.textContent?.trim());
  expect(labels).toEqual(['All statuses', 'Unclaimed', 'Dispatched', 'On site', 'Recovered', 'Resolved', 'Cancelled']);
});

it('resolves a case through the in-app dialog and sends the reason', async () => {
  const fetchMock = stubCases([openCase('a', 'SBA1111A', 'Acme')]);
  const confirmSpy = vi.spyOn(window, 'confirm');
  renderPage();
  const table = await screen.findByRole('region', { name: 'Open recovery cases' });
  fireEvent.click(within(table).getByRole('button', { name: 'Close case for SBA1111A' }));
  const dialog = await screen.findByRole('dialog');
  const confirm = within(dialog).getByRole('button', { name: 'Close case' });
  expect((confirm as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Reason for closing' }), { target: { value: 'Fixed on site' } });
  fireEvent.click(confirm);
  await vi.waitFor(() => expect(fetchMock.mock.calls.some(([url, init]) => url === '/api/breakdowns/a' && init?.method === 'PATCH')).toBe(true));
  const [, init] = fetchMock.mock.calls.find(([url]) => url === '/api/breakdowns/a')!;
  expect(JSON.parse(init.body)).toEqual({ status: 'RESOLVED', reason: 'Fixed on site' });
  expect(confirmSpy).not.toHaveBeenCalled();
});

it('opens the case detail in a drawer outside the table scroller, with its actions', async () => {
  stubCases([openCase('a', 'SBA1111A', 'Acme')]);
  renderPage();
  const table = await screen.findByRole('region', { name: 'Open recovery cases' });
  fireEvent.click(within(table).getByRole('button', { name: 'Open details for SBA1111A' }));
  const drawer = await screen.findByRole('dialog', { name: 'Recovery case SBA1111A' });
  expect(table.contains(drawer)).toBe(false);
  expect(within(drawer).getByRole('button', { name: 'Close case for SBA1111A' })).toBeTruthy();
  // Exchange voucher sits behind the header's "⋮" menu.
  fireEvent.click(within(drawer).getByRole('button', { name: 'More actions for SBA1111A' }));
  expect(screen.getByRole('menuitem', { name: 'Exchange voucher' })).toBeTruthy();
  expect(within(drawer).getAllByText('Unclaimed').length).toBeGreaterThan(0);
});

it('links the closed history to Recovery Completed and labels closing dates', async () => {
  stubCases([{ ...openCase('z', 'SZZ0001A', 'Acme'), status: 'RESOLVED', resolvedAt: '2026-10-02T02:00:00Z' }]);
  renderPage();
  const link = await screen.findByRole('link', { name: /Recovery Completed/ });
  expect(link.getAttribute('href')).toBe('/recovery-completed');
  fireEvent.click(screen.getByRole('button', { name: /Show 1 closed case/ }));
  expect(screen.getByText(/^Closed /)).toBeTruthy();
});
