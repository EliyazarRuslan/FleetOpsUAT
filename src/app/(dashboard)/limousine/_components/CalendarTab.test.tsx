// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CalendarTab from './CalendarTab';
import type { CalendarJob } from '../_lib/jobCalendar';

const limo = (over: Partial<CalendarJob>): CalendarJob => ({
  id: 'l1', kind: 'limousine', jobCode: '7P0AAH', company: 'ACME', accountId: 'acc-1', companyName: 'Acme Holdings Pte Ltd', status: 'ASSIGNED', farmOut: false, editable: true, driver: 'Ali', vehicle: 'SNZ1071K',
  startDate: '2026-11-25', startTime: '09:00', endDate: '2026-11-25', endTime: '12:00', ...over,
});

const chauffeur = {
  id: 'c1', jobCode: 'CH0001', accountId: 'acc-9', accountName: 'Beta Pte Ltd', customerName: '', customerPhone: '',
  jobDate: '2026-11-25', startTime: '22:00', endTime: '02:00', driverName: '', location: '', enteringMalaysia: false, notes: '', status: 'PENDING', createdAt: '',
};

const ACCOUNTS = [
  { id: 'acc-1', accountCode: 'ACME', companyName: 'Acme Holdings Pte Ltd' },
  { id: 'acc-9', accountCode: 'BETA', companyName: 'Beta Pte Ltd' },
  { id: 'acc-7', accountCode: 'GLOBEX', companyName: 'Globex Travel' },
];

const onOpenLimousine = vi.fn();
const onOpenChauffeur = vi.fn();

function renderTab(jobs: CalendarJob[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CalendarTab limousineJobs={jobs} loading={false} error={false} accounts={ACCOUNTS} onOpenLimousine={onOpenLimousine} onOpenChauffeur={onOpenChauffeur} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  onOpenLimousine.mockReset();
  onOpenChauffeur.mockReset();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-25T02:00:00Z')); // 10:00 in Singapore
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: [chauffeur] }), { status: 200 })));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('CalendarTab', () => {
  it('monthly view lists Job IDs on their day, Limousine and Chauffeur', async () => {
    renderTab([limo({}), limo({ id: 'l2', jobCode: '7P0AAI', startDate: '2026-11-03', endDate: '2026-11-03' })]);
    expect(screen.getByRole('heading', { name: 'November 2026' })).toBeTruthy();
    const day = await screen.findByRole('gridcell', { name: /Wednesday, 25 November: 2 jobs/ });
    expect(within(day).getByText('CH0001').closest('li')!.className).toContain('bg-[var(--color-limousine-chauffeur)]');
    expect(within(day).getByText('7P0AAH').closest('li')!.className).not.toContain('chauffeur');
    expect(within(day).getByText('7P0AAH')).toBeTruthy();
    expect(within(screen.getByRole('gridcell', { name: /3 November: 1 job$/ })).getByText('7P0AAI')).toBeTruthy();
    // The chauffeur job runs past midnight — it shows on the 26th too.
    expect(within(screen.getByRole('gridcell', { name: /26 November/ })).getByText('CH0001')).toBeTruthy();
    // Today (25th) is boxed in red; other days are not.
    expect(day.getAttribute('aria-current')).toBe('date');
    expect(day.className).toContain('ring-[var(--color-danger)]');
    expect(screen.getByRole('gridcell', { name: /26 November/ }).getAttribute('aria-current')).toBeNull();
  });

  it('shows Limousine and Chauffeur jobs together and moves between months', async () => {
    renderTab([limo({})]);
    await screen.findAllByText('CH0001');
    // Limousine and Chauffeur jobs show together — there is no job-type switch.
    expect(screen.queryByRole('radiogroup', { name: 'Jobs shown' })).toBeNull();
    expect(screen.getAllByText('CH0001').length).toBeGreaterThan(0);
    expect(screen.getAllByText('7P0AAH').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByRole('heading', { name: 'November 2026' })).toBeTruthy();
  });

  it('weekly view draws each job to scale on its day’s 24-hour timeline', async () => {
    renderTab([limo({})]);
    await screen.findAllByText('CH0001');
    fireEvent.click(screen.getByRole('radio', { name: 'Weekly' }));
    expect(screen.getByRole('heading', { name: '23-11-2026 – 29-11-2026' })).toBeTruthy();

    const wed = screen.getByRole('list', { name: 'Timeline for Wednesday, 25 November' });
    const bars = within(wed).getAllByRole('listitem');
    const limoBar = bars.find((b) => b.textContent?.includes('#7P0AAH'))!;
    expect(limoBar.style.left).toBe('37.5%'); // 09:00 of 24h
    expect(limoBar.style.width).toBe('12.5%'); // 3 hours
    const lateBar = bars.find((b) => b.textContent?.includes('#CH0001'))!;
    expect(lateBar.style.left).toBe(`${(1320 / 1440) * 100}%`);
    expect(lateBar.textContent).toContain('BETA');

    // Today (Wed 25th) is the one row with the red border.
    const todayRows = document.querySelectorAll('[aria-current="date"]');
    expect(todayRows).toHaveLength(1);
    expect(todayRows[0].contains(wed)).toBe(true);
    expect(todayRows[0].className).toContain('ring-[var(--color-danger)]');

    const thu = screen.getByRole('list', { name: 'Timeline for Thursday, 26 November' });
    const carry = within(thu).getByRole('listitem');
    expect(carry.style.left).toBe('0%');
    expect(carry.textContent).toContain('00:00');
  });

  it('filters by company, driver and status — no "No driver assigned" option', async () => {
    renderTab([limo({}), limo({ id: 'l2', jobCode: '7P0AAI', driver: 'Ben Tan', vehicle: 'PD2757B', company: 'GLOBEX', accountId: 'acc-7', companyName: 'Globex Travel', status: 'COMPLETED' })]);
    await screen.findAllByText('CH0001');
    const options = (label: string) => {
      fireEvent.click(screen.getByLabelText(label));
      const list = screen.getAllByRole('option').map((o) => o.textContent);
      fireEvent.click(screen.getAllByRole('option')[0]);
      return list;
    };
    const pick = (label: string, name: string) => {
      fireEvent.click(screen.getByLabelText(label));
      fireEvent.click(screen.getByRole('option', { name }));
    };
    expect(options('Driver')).toEqual(['All drivers', 'Ali', 'Ben Tan']);
    expect(options('Vehicle')).toEqual(['All vehicles', 'PD2757B', 'SNZ1071K']);
    expect(options('Status')).toEqual(['All statuses', 'Unassigned', 'Assigned', 'Farm-Out Assigned', 'Completed']);

    pick('Vehicle', 'SNZ1071K');
    expect(screen.getByText('7P0AAH')).toBeTruthy();
    expect(screen.queryByText('7P0AAI')).toBeNull();
    expect(screen.queryByText('CH0001')).toBeNull(); // Chauffeur jobs carry no vehicle
    pick('Vehicle', 'All vehicles');

    pick('Driver', 'Ben Tan');
    expect(screen.getByText('7P0AAI')).toBeTruthy();
    expect(screen.queryByText('7P0AAH')).toBeNull();
    expect(screen.queryByText('CH0001')).toBeNull();
    pick('Driver', 'All drivers');

    // Company is a search: 2+ characters suggest accounts (code + company name); picking one filters to it.
    const company = screen.getByRole('combobox', { name: 'Company' });
    fireEvent.change(company, { target: { value: 'b' } });
    expect(screen.queryByRole('listbox', { name: 'Company suggestions' })).toBeNull();
    fireEvent.change(company, { target: { value: 'bet' } });
    const suggestions = within(screen.getByRole('listbox', { name: 'Company suggestions' })).getAllByRole('option');
    expect(suggestions.map((o) => o.textContent)).toEqual(['BETABeta Pte Ltd']);
    fireEvent.mouseDown(suggestions[0]);
    expect((company as HTMLInputElement).value).toBe('BETA');
    expect(screen.queryByRole('listbox', { name: 'Company suggestions' })).toBeNull();
    expect(screen.getAllByText('CH0001').length).toBeGreaterThan(0);
    expect(screen.queryByText('7P0AAH')).toBeNull();

    // Typed text filters too (code or company name), without picking.
    fireEvent.change(company, { target: { value: 'globex tra' } });
    expect(screen.getByText('7P0AAI')).toBeTruthy();
    expect(screen.queryByText('CH0001')).toBeNull();
    fireEvent.change(company, { target: { value: 'nothing' } });
    expect(screen.getByText('No matching accounts.')).toBeTruthy();
    fireEvent.change(company, { target: { value: '' } });

    pick('Status', 'Completed');
    expect(screen.getByText('7P0AAI')).toBeTruthy();
    expect(screen.queryByText('7P0AAH')).toBeNull();
    expect(screen.queryByText('CH0001')).toBeNull();
  });

  it('Completed is light blue for Limousine and Chauffeur jobs alike', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: [{ ...chauffeur, status: 'COMPLETED' }] }), { status: 200 })));
    renderTab([limo({ status: 'COMPLETED' })]);
    const day = await screen.findByRole('gridcell', { name: /Wednesday, 25 November/ });
    for (const code of ['7P0AAH', 'CH0001']) {
      expect(within(day).getByText(code).closest('li')!.className).toContain('bg-[var(--color-limousine-completed)]');
    }
  });

  it('a month day fits up to 32 Job IDs before "+N more"', async () => {
    const many = Array.from({ length: 34 }, (_, i) => limo({ id: `m${i}`, jobCode: `7P0B${String(i).padStart(2, '0')}`, startDate: '2026-11-18', endDate: '2026-11-18' }));
    renderTab(many);
    const day = await screen.findByRole('gridcell', { name: /18 November: 34 jobs/ });
    expect(within(day).getAllByRole('listitem')).toHaveLength(32);
    expect(within(day).getByRole('button', { name: '+2 more' })).toBeTruthy();
  });

  it('clicking a job (month chip or week bar) opens it in Edit Details', async () => {
    renderTab([limo({}), limo({ id: 'l2', jobCode: '7P0AAI', editable: false })]);
    const day = await screen.findByRole('gridcell', { name: /Wednesday, 25 November/ });

    fireEvent.click(within(day).getByRole('button', { name: /^Edit #7P0AAH/ }));
    expect(onOpenLimousine).toHaveBeenCalledWith('l1');
    fireEvent.click(within(day).getByRole('button', { name: /^Edit #CH0001/ }));
    expect(onOpenChauffeur).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1', jobCode: 'CH0001' }));

    // A job that can't be edited (e.g. a cancelled booking) isn't clickable.
    const locked = within(day).getByRole('button', { name: /#7P0AAI/ }) as HTMLButtonElement;
    expect(locked.disabled).toBe(true);

    fireEvent.click(screen.getByRole('radio', { name: 'Weekly' }));
    const wed = screen.getByRole('list', { name: 'Timeline for Wednesday, 25 November' });
    fireEvent.click(within(wed).getByRole('button', { name: /^Edit #7P0AAH/ }));
    expect(onOpenLimousine).toHaveBeenCalledTimes(2);
  });

  it('clicking a day in the month opens that week', async () => {
    renderTab([limo({ startDate: '2026-11-10', endDate: '2026-11-10' })]);
    fireEvent.click(within(await screen.findByRole('gridcell', { name: /10 November/ })).getByRole('button', { name: '10' }));
    expect(screen.getByRole('heading', { name: '09-11-2026 – 15-11-2026' })).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Timeline for Tuesday, 10 November' })).getByText('#7P0AAH')).toBeTruthy();
  });
});
