// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MonthToDateReport from './MonthToDateReport';
import type { MonthToDate } from '@/lib/limousineMonthToDate';

const DATA: MonthToDate = {
  month: '2026-11', from: '2026-11-01', to: '2026-11-26', workingDays: 19, targetHours: 167.2, totalJobs: 244,
  jobMix: [
    { key: 'IN_HOUSE', label: 'Inhouse', jobs: 181, percent: 74.18 },
    { key: 'OUTSOURCE', label: 'Outsource', jobs: 63, percent: 25.82 },
  ],
  drivers: [{ name: 'Eugene Ng', hours: 189.6, percent: 113.4 }, { name: 'Faiz', hours: 0, percent: 0 }],
  cars: [{ plate: 'PD2757B', label: '13-Seater (PD2757B)', short: 12, medium: 0, long: 2, workshop: 0, totalDays: 14, percent: 73.68 }],
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-26T04:00:00Z'));
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: DATA }), { status: 200 })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('MonthToDateReport', () => {
  it('shows the job mix, driver and car tables with the 44-hour basis', async () => {
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MonthToDateReport /></QueryClientProvider>);
    const mix = await screen.findByRole('table', { name: 'Outsource / Inhouse' });
    expect(within(mix).getByRole('row', { name: /Inhouse 181 74.18%/ })).toBeTruthy();
    expect(within(mix).getByRole('row', { name: /Grand Total 244 100.00%/ })).toBeTruthy();
    expect(within(screen.getByRole('table', { name: 'Driver (GBCR)' })).getByRole('row', { name: /Eugene Ng 189.6 113.40%/ })).toBeTruthy();
    expect(within(screen.getByRole('table', { name: 'Car usage' })).getByRole('row', { name: /13-Seater \(PD2757B\) 73.68% 12 0 2 14/ })).toBeTruthy();
    expect(screen.getByTestId('lj-mtd-basis').textContent).toContain('19 working days');
    expect(screen.getByTestId('lj-mtd-basis').textContent).toContain('Target 167.2 hrs (44 hrs a week)');
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe('/api/limousine/analytics/month-to-date?month=2026-11');
  });
});
