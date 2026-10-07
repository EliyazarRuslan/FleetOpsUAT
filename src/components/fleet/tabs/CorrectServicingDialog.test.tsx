// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const m = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/components/ui/Toast', () => ({ toast: m.toast }));

import { fmtSgDate } from '@/lib/sgTime';
import CorrectServicingDialog from './CorrectServicingDialog';

const vehicle = { id: 'SGB1234A', vehicleNumber: 'SGB1234A', lastServicingMileage: '119,628', lastServicingDate: '2026-08-01' };

type Reply = { status: number; body: unknown };
const jsonReply = (r: Reply) => ({ ok: r.status < 400, status: r.status, json: async () => r.body });
const ODOMETER = { status: 200, body: { success: true, data: { latestOdometerKm: 116_438, latestOdometerAt: '2026-10-07T01:00:00.000Z' } } };

/** GET (odometer hint) always answers; PATCH replies come from `patches` in order. */
function setup(patches: Reply[], onClose = vi.fn()) {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') return jsonReply(patches.shift() ?? { status: 500, body: { success: false, error: 'no reply' } });
    return jsonReply(ODOMETER);
  });
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  render(
    <QueryClientProvider client={client}>
      <CorrectServicingDialog vehicle={vehicle} isOpen onClose={onClose} />
    </QueryClientProvider>,
  );
  return { fetchMock, onClose, invalidate };
}

const mileage = () => screen.getByLabelText('Last servicing mileage') as HTMLInputElement;
const date = () => screen.getByLabelText('Last servicing date') as HTMLInputElement;
const reason = () => screen.getByLabelText('Reason for correction');
const save = () => screen.getByRole('button', { name: 'Save correction' }) as HTMLButtonElement;
const patchCalls = (f: ReturnType<typeof vi.fn>) => f.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'PATCH');

beforeEach(() => vi.clearAllMocks());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('CorrectServicingDialog', () => {
  it('prefills the current figures and shows the latest odometer as a hint', async () => {
    setup([]);
    expect(mileage().value).toBe('119628');
    expect(date().value).toBe('2026-08-01');
    await waitFor(() => expect(screen.getByText('Latest reading: 116,438 km · 07 Oct 2026')).toBeTruthy());
  });

  it('refuses to save until the reason is long enough and the date is not in the future', async () => {
    const { fetchMock } = setup([]);
    fireEvent.change(reason(), { target: { value: 'short' } });
    fireEvent.click(save());
    expect(patchCalls(fetchMock)).toHaveLength(0);
    expect(save().disabled).toBe(true);

    fireEvent.change(reason(), { target: { value: 'Workshop invoice shows the right figure.' } });
    fireEvent.change(date(), { target: { value: '2099-01-01' } });
    fireEvent.click(save());
    expect(patchCalls(fetchMock)).toHaveLength(0);
    expect(screen.getByRole('alert').textContent).toMatch(/cannot be in the future/);
  });

  it('turns the 409 into a "Confirm anyway" step that resends with the acknowledgement', async () => {
    const conflict = { status: 409, body: { success: false, error: 'Mileage is above the latest odometer reading (116,438 km). Confirm to proceed.', latestOdometerKm: 116_438 } };
    const ok = { status: 200, body: { success: true, data: { lastServicingMileage: '120000', lastServicingDate: '2026-09-20' } } };
    const { fetchMock, onClose, invalidate } = setup([conflict, ok]);

    fireEvent.change(mileage(), { target: { value: '120000' } });
    fireEvent.change(date(), { target: { value: '2026-09-20' } });
    fireEvent.change(reason(), { target: { value: 'Workshop invoice shows 120,000 km.' } });
    fireEvent.click(save());

    const confirm = await screen.findByRole('button', { name: 'Confirm anyway' });
    expect(screen.getByRole('alert').textContent).toMatch(/above the latest odometer reading \(116,438 km\)/);
    expect(JSON.parse(patchCalls(fetchMock)[0][1].body as string)).toEqual({
      lastServicingMileage: 120000, lastServicingDate: '2026-09-20', reason: 'Workshop invoice shows 120,000 km.', acknowledgeAboveOdometer: false,
    });

    fireEvent.click(confirm);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const [url, init] = patchCalls(fetchMock)[1];
    expect(url).toBe('/api/fleet/SGB1234A/servicing');
    expect(JSON.parse(init.body as string).acknowledgeAboveOdometer).toBe(true);
    // en-SG spells the month "Sept"; pin the formatter rather than the locale quirk.
    expect(m.toast).toHaveBeenCalledWith(`Last servicing corrected · 120,000 km · ${fmtSgDate('2026-09-20')}`, 'success');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['fleet-listing'] });
  });

  it('shows a server error inline and stays open', async () => {
    const { onClose } = setup([{ status: 403, body: { success: false, error: 'Insufficient permissions' } }]);
    fireEvent.change(reason(), { target: { value: 'Workshop invoice shows the right figure.' } });
    fireEvent.click(save());
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Insufficient permissions'));
    expect(onClose).not.toHaveBeenCalled();
  });
});
