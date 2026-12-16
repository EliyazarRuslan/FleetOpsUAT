// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ReportDashboardBody from './ReportDashboardBody';
import ReportDashboardPage from '../[key]/page';

afterEach(cleanup);

const sheet = { name: 'Trips', columns: [{ key: 'driver', label: 'Driver' }], rows: [{ driver: 'Lee' }] };
const viz = { charts: [], kpis: [{ label: 'Total trips', sheet: 'Trips', agg: 'count' as const }] };
const payload = {
  key: 'trips', label: 'Trip history', description: 'Trips by driver.', group: 'manager' as const,
  from: '2026-01-01', to: '2026-01-31', viz, sheets: [sheet],
};
const base = {
  payload: null, viz, kpis: [], tableSheet: null, hasAnyRows: false, isLoading: false,
  isError: false, error: null, refetch: vi.fn(),
};

vi.mock('next/navigation', () => ({
  useParams: () => ({ key: 'trips' }), useRouter: () => ({}), useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/hooks/useModulePermissions', () => ({
  useModulePermissions: () => ({ canDo: () => true, canView: true, loaded: true }),
}));
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: payload, ...base }) }));

it('replaces the report with a single retryable alert on failure', async () => {
  render(<ReportDashboardBody {...base} isError error={new Error('Unavailable')} />);
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.queryByText('Nothing in this date range')).toBeNull();
  expect(screen.getByRole('alert').textContent).toContain('Unavailable');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(base.refetch).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy());
});

it('marks the loading region busy without a premature empty result', () => {
  const { container } = render(<ReportDashboardBody {...base} isLoading />);
  expect(container.firstElementChild?.getAttribute('aria-busy')).toBe('true');
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.queryByText('Nothing in this date range')).toBeNull();
});

it('shows a successful empty result without an alert', () => {
  render(<ReportDashboardBody {...base} payload={{ ...payload, sheets: [] }} />);
  expect(screen.getByText('Nothing in this date range')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('keeps the last report available on a refresh error', () => {
  render(<ReportDashboardBody {...base} payload={payload} hasAnyRows isError tableSheet={sheet} />);
  expect(screen.getByRole('alert').textContent).toContain("Couldn't refresh");
  fireEvent.click(screen.getByRole('button', { name: 'Show rows' }));
  expect(screen.getByRole('table').textContent).toContain('Lee');
});

it('places KPIs between the header and range controls, then the report content', () => {
  const { container } = render(<ReportDashboardPage />);
  const nodes = [screen.getByText('Trip history'), screen.getByText('Total trips'), screen.getByLabelText('From'), screen.getByText('Rows: Trips')];
  for (const [index, node] of nodes.slice(1).entries()) {
    expect(nodes[index].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
  expect(container.firstElementChild?.classList.contains('space-y-4')).toBe(true);
});
