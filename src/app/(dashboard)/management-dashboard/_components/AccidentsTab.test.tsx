// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const m = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('../_lib/useDashQuery', () => ({ useDashQuery: m.query }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('tab=accidents&month=2026-10'),
  useRouter: () => ({ replace: vi.fn() }),
}));
vi.mock('@/hooks/useModulePermissions', () => ({ useModulePermissions: () => ({ canView: true, canDo: () => false }) }));
// recharts needs layout; the chart is covered by its own props here.
vi.mock('./AccidentMonthChart', () => ({ default: ({ ariaLabel }: { ariaLabel: string }) => <figure aria-label={ariaLabel} /> }));

import AccidentsTab from './AccidentsTab';
import ManagementDashboardPage from '../page';

afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

const STATE = { tab: 'accidents' as const, month: '2026-10', grain: 'day' as const, cat: 'all' as const, tv: false };
const PAYLOAD = {
  window: { from: '2026-10-01', to: '2026-10-31', grain: 'day', cat: 'all', month: '2026-10' },
  kpis: { incidents: 3, major: 1, open: 2, avgDowntimeDays: 6.5, totalCost: 1234.5 },
  byMonth: [{ month: '2026-10', label: 'Oct 26', incidents: 3, major: 1, minor: 2, unrated: 0 }],
  drivers: [{ driver: 'Tan Ah Kow', incidents: 2, major: 1, vehicles: 'SBA1A', lastIncident: '2026-10-02' }],
  hotspots: [],
  costByMonth: [{ month: '2026-10', label: 'Oct 26', total: 1234.5, OD: 1234.5, TP: 0, CASH: 0, PRIVATE: 0, WINDSCREEN: 0 }],
};

describe('AccidentsTab', () => {
  it('KPI strip, charts with text alternatives, ranked drivers, empty hotspots', () => {
    m.query.mockReturnValue({ data: PAYLOAD, error: null, isPending: false, refetch: vi.fn() });
    render(<AccidentsTab state={STATE} />);
    expect(screen.getByText('6.5')).toBeTruthy();
    expect(screen.getByText('SGD 1,234.50')).toBeTruthy();
    expect(screen.getByLabelText('Incidents by month: Oct 26 3')).toBeTruthy();
    expect(screen.getByLabelText('Accident cost by month: Oct 26 SGD 1,234.50')).toBeTruthy();
    expect(screen.getByText('Tan Ah Kow')).toBeTruthy();
    expect(screen.getByText('No signed statement with a location yet')).toBeTruthy();
  });

  it('skeleton while loading, retryable error', () => {
    m.query.mockReturnValue({ data: undefined, error: null, isPending: true, refetch: vi.fn() });
    const { unmount } = render(<AccidentsTab state={STATE} />);
    expect(screen.getByText('Loading accidents')).toBeTruthy();
    unmount();
    m.query.mockReturnValue({ data: undefined, error: new Error('boom'), isPending: false, refetch: vi.fn() });
    render(<AccidentsTab state={STATE} />);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});

describe('Management Dashboard — Accidents tab gate', () => {
  it('flag off: no Accidents tab, even when the URL asks for it', () => {
    vi.stubEnv('NEXT_PUBLIC_ACCIDENT_SAS_ENABLED', '');
    m.query.mockReturnValue({ data: undefined, error: null, isPending: true, refetch: vi.fn() });
    render(<ManagementDashboardPage />);
    expect(screen.queryByRole('tab', { name: 'Accidents' })).toBeNull();
    expect(m.query).not.toHaveBeenCalledWith('accidents', expect.anything(), expect.anything());
  });

  it('flag on: the tab is offered', () => {
    vi.stubEnv('NEXT_PUBLIC_ACCIDENT_SAS_ENABLED', 'true');
    m.query.mockReturnValue({ data: undefined, error: null, isPending: true, refetch: vi.fn() });
    render(<ManagementDashboardPage />);
    expect(screen.getByRole('tab', { name: 'Accidents' })).toBeTruthy();
  });
});
