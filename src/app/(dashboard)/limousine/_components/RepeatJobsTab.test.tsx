// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RepeatJobsTab, { type RepeatSourceJob } from './RepeatJobsTab';
import { composeBookingNotes, formatJobCodeLine, formatPickupTimeLine, formatServiceTypeLine, formatStopLines } from '@/lib/limousineTrip';

const job = (id: string, code: string, company: string): RepeatSourceJob => ({
  id, customer_name: company, customer_code: id, start_date: '2026-11-20', end_date: '2026-11-20', status: 'PENDING', created_at: '2026-11-01T00:00:00Z',
  notes: composeBookingNotes([
    formatJobCodeLine(code), formatServiceTypeLine('TRANSFER'), formatPickupTimeLine('09:00'),
    ...formatStopLines('PICKUP', [{ locationType: 'NON_AIRPORT', detail: 'Hotel A' }]),
    ...formatStopLines('DROPOFF', [{ locationType: 'NON_AIRPORT', detail: 'Office B' }]),
  ], undefined),
});

function renderTab(jobs: RepeatSourceJob[]) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>
    <RepeatJobsTab jobs={jobs} loading={false} error={false} companyOf={(j) => j.customer_name} statusOf={() => 'UNASSIGNED'} dropoffDateOf={() => null}
      renderDetails={(j, id) => <div id={id}>Details of {j.id}</div>} fareOf={() => null} />
  </QueryClientProvider>);
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('RepeatJobsTab', () => {
  it('lists jobs, filters by Job ID, and repeats the picked job on the chosen dates', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 20, 10));
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, data: [{ jobCode: '7P0AAI', date: '2026-11-25', repriced: false }] }) });
    vi.stubGlobal('fetch', fetchMock);
    renderTab([job('a', '7P0AAH', 'ACME'), job('b', '7P0AB0', 'GLOBEX')]);

    const list = screen.getByRole('list', { name: 'Jobs to repeat' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Job ID'), { target: { value: '7P0AAH' } });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);

    // ▾ opens the full details under the row.
    fireEvent.click(screen.getByRole('button', { name: 'Show details for #7P0AAH' }));
    expect(screen.getByText('Details of a')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hide details for #7P0AAH' }));
    expect(screen.queryByText('Details of a')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Repeat job #7P0AAH' }));
    // Past dates can't be picked; future ones toggle.
    expect((screen.getByRole('button', { name: '19 Nov 2026' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '25 Nov 2026' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create 1 job' }));

    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('#7P0AAI'));
    expect(fetchMock).toHaveBeenCalledWith('/api/bookings/a/repeat', expect.objectContaining({ method: 'POST', body: JSON.stringify({ dates: ['2026-11-25'], charges: {} }) }));
  });
  it('drags across dates to select them, and drags from a selected date to deselect', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 20, 10));
    renderTab([job('a', '7P0AAH', 'ACME')]);
    fireEvent.click(screen.getByRole('button', { name: 'Repeat job #7P0AAH' }));
    const day = (d: number) => screen.getByRole('button', { name: `${d} Nov 2026` });

    fireEvent.pointerDown(day(23), { button: 0 });
    fireEvent.pointerEnter(day(24));
    fireEvent.pointerEnter(day(25));
    fireEvent.pointerUp(window);
    fireEvent.pointerEnter(day(26)); // released — no longer selecting
    expect(within(screen.getByRole('list', { name: 'Selected dates' })).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Create 3 jobs' })).toBeTruthy();

    fireEvent.pointerDown(day(24), { button: 0 });
    fireEvent.pointerEnter(day(25));
    fireEvent.pointerUp(window);
    expect(day(23).getAttribute('aria-pressed')).toBe('true');
    expect(day(24).getAttribute('aria-pressed')).toBe('false');
    expect(day(25).getAttribute('aria-pressed')).toBe('false');
  });
});
