// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ChauffeurJobsTab from './ChauffeurJobsTabs';
import type { ChauffeurJob } from '@/lib/chauffeurJobs';

const JOB: ChauffeurJob = {
  id: 'j1', jobCode: 'C26112601', accountId: 'a1', accountName: 'Acme', customerName: '', customerPhone: '', jobDate: '2026-12-02', startTime: '09:00', endTime: '17:00',
  jobType: 'OUTSOURCE', driverName: '', subconId: 's1', subconName: 'Top Limo', location: '', enteringMalaysia: false, notes: '', status: 'PENDING', createdAt: '2026-11-26T00:00:00Z',
};
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const chauffeur = (day: string) => ({ CHAUFFEUR_DAY: day, CHAUFFEUR_NIGHT: '60.00', CHAUFFEUR_WEEKEND_PH: '70.00' });
    const data = init?.method === 'PUT' ? JOB
      : url === '/api/limousine/subcons' ? [{ id: 's1', name: 'Top Limo' }, { id: 's2', name: 'Redline Coaches' }]
      : url === '/api/limousine/general-rates' ? { chauffeur: chauffeur('50.00'), malaysia: {} }
      : url === '/api/limousine/subcons/s1' ? { id: 's1', name: 'Top Limo', rates: { chauffeur: chauffeur('35.00') } }
      : url === '/api/limousine/subcons/s2' ? { id: 's2', name: 'Redline Coaches', rates: { chauffeur: chauffeur('40.00') } }
      : url === '/api/chauffeur-jobs' ? [JOB]
      : [];
    return new Response(JSON.stringify({ success: true, data }));
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

describe('Chauffeur jobs — In-House / Farm-Out', () => {
  it('a new job picks In-House (Driver) or Farm-Out (Sub-Con)', () => {
    wrap(<ChauffeurJobsTab view="new" />);
    const inHouse = screen.getByRole('radio', { name: 'In-House' });
    expect(inHouse.getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('combobox', { name: 'Sub-Con' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Farm-Out' }));
    expect(screen.getByRole('combobox', { name: 'Sub-Con' })).toBeTruthy();
  });

  it('editing a Farm-Out job keeps its subcon and sends it, without a driver', async () => {
    const onDone = vi.fn();
    wrap(<ChauffeurJobsTab view="edit" editing={{ ...JOB, driverName: 'Ali' }} editingAccount={{ id: 'a1' } as never} onDone={onDone} />);
    expect((screen.getByRole('combobox', { name: 'Sub-Con' }) as HTMLInputElement).value).toBe('Top Limo');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    const put = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')!;
    expect(JSON.parse((put[1] as RequestInit).body as string)).toMatchObject({ jobType: 'OUTSOURCE', subconId: 's1', driverName: '' });
  });

  it('Farm-Out compares every subcon chauffeur cost against the Goldbell charge, highest margin first', async () => {
    wrap(<ChauffeurJobsTab view="edit" editing={JOB} editingAccount={{ id: 'a1' } as never} onDone={() => undefined} />);
    // Wed 2 Dec, 0900–1700: 8 hrs at the 0700 – 2259 rate — Goldbell S$50/hr = S$400.
    const table = (await screen.findByRole('heading', { name: 'Compare subcons' })).closest('section')!.querySelector('table')!;
    await within(table).findByText('SGD 280.00');
    const rows = within(table).getAllByRole('row').slice(1).map((r) => r.textContent);
    expect(rows[0]).toContain('Top Limo');
    expect(rows[0]).toContain('SGD 120.00');
    expect(rows[0]).toContain('30.0%');
    expect(rows[1]).toContain('Redline Coaches');
    expect(rows[1]).toContain('SGD 80.00');
    expect(within(table).getByRole('button', { name: 'Top Limo selected' })).toBeTruthy();

    fireEvent.click(within(table).getByRole('button', { name: 'Select Redline Coaches' }));
    expect((screen.getByRole('combobox', { name: 'Sub-Con' }) as HTMLInputElement).value).toBe('Redline Coaches');
    const costs = screen.getByRole('heading', { name: 'Costs' }).closest('section')!;
    expect(costs.textContent).toContain('SGD 320.00');
  });

  it('lists a Farm-Out job as Farm-Out Assigned', async () => {
    // Before the job ends (2 Dec 2026, 1700 SGT) — later it reads Completed.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T00:00:00Z'));
    wrap(<ChauffeurJobsTab view="existing" onEdit={() => undefined} />);
    // StatusBadge renders the shared sentence-case label.
    expect(await screen.findByText('Farm-out assigned')).toBeTruthy();
  });
});
