// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RateLogTab from './RateLogTab';
import type { RateLogEntry } from '@/lib/limousineRateLog';

const ENTRIES: RateLogEntry[] = [
  { id: '2', batchId: 'b2', source: 'SUBCON', path: 'Subcon Rates - Top Limo - Normal Period - 13-Seater - Transfer', oldValue: '', newValue: 'S$80.00', changedBy: 'Ali Tan', changedAt: '2026-11-26T06:30:00Z' },
  { id: '1', batchId: 'b1', source: 'GENERAL', path: 'General Rates - Normal Period - 44-Seater - Transfer Standard', oldValue: 'S$120.00', newValue: 'S$135.00', changedBy: 'Ben Lim', changedAt: '2026-11-25T01:05:00Z' },
];
const urls: string[] = [];

function renderTab() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><RateLogTab /></QueryClientProvider>);
}

beforeEach(() => {
  urls.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    urls.push(url);
    const q = new URL(url, 'http://test').searchParams.get('q') ?? '';
    const data = q ? ENTRIES.filter((e) => e.path.includes('44-Seater')) : ENTRIES;
    return new Response(JSON.stringify({ success: true, data, more: false, items: ENTRIES.map((e) => e.path) }), { status: 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('RateLogTab', () => {
  it('retries the failed request and loads the log', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    renderTab();
    const alert = await screen.findByRole('alert');
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('table')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('lists changes newest first: when (Singapore time), who, item, before → after', async () => {
    renderTab();
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('26 Nov 2026, 14:30');
    expect(rows[0].textContent).toContain('Ali Tan');
    expect(rows[0].textContent).toContain('Not set');
    expect(rows[1].textContent).toContain('General Rates - Normal Period - 44-Seater - Transfer Standard');
    expect(rows[1].textContent).toContain('SGD 120.00');
    expect(rows[1].textContent).toContain('SGD 135.00');
  });

  it('suggests logged items as you type and searches the server with the words', async () => {
    renderTab();
    await screen.findByRole('table');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const search = screen.getByRole('combobox', { name: 'Search item changed' });
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: 'general rate 44 seater' } });

    const options = within(screen.getByRole('listbox', { name: 'Logged items' })).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['General Rates - Normal Period - 44-Seater - Transfer Standard']);
    fireEvent.mouseDown(options[0]);
    expect((search as HTMLInputElement).value).toBe('General Rates - Normal Period - 44-Seater - Transfer Standard');

    await act(async () => { vi.advanceTimersByTime(400); });
    expect(await screen.findByText(/1 change matching/)).toBeTruthy();
    expect(urls.at(-1)).toContain('q=General+Rates+-+Normal+Period+-+44-Seater+-+Transfer+Standard');
  });
});
