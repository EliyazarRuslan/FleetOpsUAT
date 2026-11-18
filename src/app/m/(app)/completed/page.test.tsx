/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import type { ComponentProps, ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecoveryListItem } from '@/components/mobile/RecoveryRow';
import type { AssignmentCard, DetailingCard } from '@/lib/mobile/types';

const m = vi.hoisted(() => ({
  search: '',
  push: vi.fn(),
  replace: vi.fn(),
  get: vi.fn(),
  logout: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: m.push, replace: m.replace }),
  useSearchParams: () => new URLSearchParams(m.search),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: ComponentProps<'a'> & { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/mobile/auth-context', () => ({ useMobileAuth: () => ({ logout: m.logout, user: null }) }));
vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a) },
}));
vi.mock('@/lib/offline/useOfflineQueue', () => ({
  useOfflineQueue: () => ({ items: [], online: true, pending: 0, failed: 0, storageError: false }),
}));

import CompletedPage from './page';

const JOBS_URL = '/api/mobile/assignments?completed=1';
const RECOVERY_URL = '/api/mobile/recoveries?completed=1';

const job = (id: string, over: Partial<DetailingCard> = {}): AssignmentCard =>
  ({
    type: 'DETAILING',
    category: 'DETAILING',
    id,
    dispatchId: `D-${id}`,
    timeSlot: 'AM',
    detailNo: null,
    jobRef: null,
    vehicleNumber: `PLATE-${id}`,
    vehicleModel: 'Hilux',
    addressOfDetail: '1 Main Rd',
    purposeOfDetail: 'Servicing',
    detailDate: '2026-10-13',
    startTime: null,
    dispatchedAt: '2026-10-13',
    completedAt: '2026-10-13T04:00:00.000Z',
    visitStarted: false,
    workshopPairs: [],
    ...over,
  }) as AssignmentCard;

const recovery = (over: Partial<RecoveryListItem> = {}): RecoveryListItem => ({
  id: 'r1',
  vehicleNumber: 'SGL1',
  vehiclePlate: 'SGL1234A',
  vehicleModel: 'Hilux',
  summary: 'Engine will not start',
  location: '10 Tuas Avenue 2',
  severity: 'HIGH',
  urgency: 'NORMAL',
  status: 'RESOLVED',
  towRequired: false,
  reportedAt: '2026-10-13T04:00:00.000Z',
  detailId: 'CRSR0001',
  customerName: 'ACME Pte Ltd',
  ...over,
});

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={qc}>
      <CompletedPage />
    </QueryClientProvider>,
  );
  return { ...view, qc };
}

const fetchedUrls = () => m.get.mock.calls.map((c) => c[0] as string);

beforeEach(() => {
  m.search = '';
  m.get.mockImplementation(async (url: string) => {
    if (url === JOBS_URL) return [job('a'), job('b')];
    if (url === RECOVERY_URL) return [recovery()];
    return [];
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Completed jobs screen', () => {
  it('opens on the Jobs segment with the completed feed, filter bar and per-day groups', async () => {
    const { qc } = renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Completed jobs' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Jobs' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('PLATE-a')).toBeInTheDocument();
    expect(screen.getByText('PLATE-b')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search completed jobs' })).toBeInTheDocument();
    expect(screen.getByLabelText('Filter by day')).toBeInTheDocument();
    expect(fetchedUrls()).toEqual([JOBS_URL]);
    // Offline persistence depends on this exact key.
    expect(qc.getQueryData(['mobile-assignments', 'completed'])).toHaveLength(2);
  });

  it('the search narrows the list and reports "n of m"', async () => {
    renderPage();
    await screen.findByText('PLATE-a');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search completed jobs' }), { target: { value: 'plate-b' } });
    expect(screen.queryByText('PLATE-a')).toBeNull();
    expect(screen.getByText('1 of 2 completed jobs')).toBeInTheDocument();
  });

  it('?tab=recovery opens the completed recoveries instead', async () => {
    m.search = 'tab=recovery';
    const { qc } = renderPage();
    expect(screen.getByRole('tab', { name: 'Recovery' })).toHaveAttribute('aria-selected', 'true');
    const open = await screen.findByRole('button', { name: 'SGL1234A, open recovery' });
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Accept job' })).toBeNull();
    expect(fetchedUrls()).toEqual([RECOVERY_URL]);
    expect(qc.getQueryData(['mobile-recoveries', 'completed'])).toHaveLength(1);
    fireEvent.click(open);
    expect(m.push).toHaveBeenCalledWith('/m/recoveries/detail?id=r1');
  });

  it('switching segment puts the choice in the URL', async () => {
    renderPage();
    await screen.findByText('PLATE-a');
    fireEvent.click(within(screen.getByRole('tablist')).getByRole('tab', { name: 'Recovery' }));
    expect(m.replace).toHaveBeenCalledWith('/m/completed?tab=recovery');
  });

  it('an empty Jobs history says so and links back to active jobs', async () => {
    m.get.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('No finished visits yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to active jobs' })).toHaveAttribute('href', '/m/assignments');
  });

  it('an empty Recovery history uses the 60-day copy', async () => {
    m.search = 'tab=recovery';
    m.get.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('No completed recoveries')).toBeInTheDocument();
  });

  it('Refresh re-reads the open segment', async () => {
    renderPage();
    await screen.findByText('PLATE-a');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh completed jobs' }));
    await screen.findByText('PLATE-a');
    expect(fetchedUrls()).toEqual([JOBS_URL, JOBS_URL]);
  });
});
