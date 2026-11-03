// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/components/ui/Toast', () => ({ toast: toastMock }));
vi.mock('@/hooks/useUrlState', () => ({
  useUrlString: () => {
    const [v, setV] = useState('');
    return [v, (next: string | null) => setV(next ?? '')] as const;
  },
}));

import VendorNotSetQueue from './VendorNotSetQueue';
import { withoutJob } from './vendorNotSet';

const JOBS = [
  { workshopJobId: 'wj1', vehicleNumber: 'SGP1234A', workshopName: 'abc motor', checkedInAt: '2026-10-19T01:00:00.000Z' },
  { workshopJobId: 'wj2', vehicleNumber: 'SGP9Z', workshopName: null, checkedInAt: null },
];
const VENDORS = [{ id: 'vnd_1', name: 'ABC Motor Pte Ltd' }];

function stubFetch() {
  const assigned = new Set<string>();
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const m = /^\/api\/workshop\/(\w+)\/vendor$/.exec(url);
    if (m && init?.method === 'PATCH') assigned.add(m[1]);
    const data = url === '/api/workshop/vendor-not-set'
      ? JOBS.filter((j) => !assigned.has(j.workshopJobId))
      : url.startsWith('/api/vendors') ? VENDORS : { kind: 'RELEASED' };
    return { ok: true, json: async () => ({ success: true, data }) };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderQueue(canAssign = true) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><VendorNotSetQueue canAssign={canAssign} /></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('withoutJob', () => {
  it('returns a new array without the job', () => {
    const next = withoutJob(JOBS, 'wj1');
    expect(next.map((j) => j.workshopJobId)).toEqual(['wj2']);
    expect(JOBS).toHaveLength(2);
    expect(withoutJob(undefined, 'x')).toEqual([]);
  });
});

describe('VendorNotSetQueue', () => {
  it('hidden while the queue is empty', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ success: true, data: [] }) })));
    const { container } = renderQueue();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('chip shows the count; assigning removes the row and toasts', async () => {
    const fetchMock = stubFetch();
    renderQueue();
    const chip = await screen.findByRole('button', { name: 'Vendor not set (2)' });
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(chip);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(await screen.findByText('SGP1234A')).toBeTruthy();
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => u === '/api/vendors?type=WORKSHOP')).toBe(true));

    const send = screen.getAllByRole('button', { name: 'Send' })[0] as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.click(screen.getByRole('combobox', { name: 'Vendor for SGP1234A' }));
    fireEvent.click(await screen.findByRole('option', { name: 'ABC Motor Pte Ltd' }));
    expect(send.disabled).toBe(false);
    fireEvent.click(send);

    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Sent to ABC Motor Pte Ltd'));
    const patch = fetchMock.mock.calls.find(([u]) => u === '/api/workshop/wj1/vendor')!;
    expect(patch[1]).toMatchObject({ method: 'PATCH', body: JSON.stringify({ vendorId: 'vnd_1' }) });
    await waitFor(() => expect(screen.queryByText('SGP1234A')).toBeNull());
    expect(screen.getByRole('button', { name: 'Vendor not set (1)' })).toBeTruthy();
  });

  it('without permission the picker and Send are disabled', async () => {
    stubFetch();
    renderQueue(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Vendor not set (2)' }));
    await screen.findByText('SGP1234A');
    for (const b of screen.getAllByRole('button', { name: 'Send' })) expect((b as HTMLButtonElement).disabled).toBe(true);
  });
});
