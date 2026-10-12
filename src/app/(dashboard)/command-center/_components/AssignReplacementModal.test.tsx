// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import AssignReplacementModal from './AssignReplacementModal';

vi.mock('@/components/ui/Toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(cleanup);

const json = (data: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(data) } as Response);

const onCoverPool = [{
  id: 'p9', vehicle: 'SGZ9Z', makeModel: 'Hiace', colour: null, status: 'Replacement',
  allocation: null, location: null, ord: null, carParkLocation: null,
}];

function mockFetch(calls: string[]) {
  return vi.fn((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push(`${init?.method ?? 'GET'} ${url}${init?.body ? ' ' + init.body : ''}`);
    if (url.includes('/cover?')) return json({ success: true, data: { requested: 'SGB2B', root: 'SGB2B', activeCover: null } });
    if (url.endsWith('/api/fleet/replacements') && !init?.method) return json({ success: true, data: onCoverPool });
    if (url.includes('/chains?covers=')) {
      return json({ success: true, data: { chains: {}, loads: {
        SGZ9Z: { coveringVehicle: 'SGZ9Z', roots: [{ eventId: 1, rootVehicle: 'SGA1A', assignedAt: null, days: 3 }] },
      } } });
    }
    if (url.includes('tab=')) return json({ success: true, data: [] });
    if (url.includes('/api/fleet/replacements') && init?.method === 'PATCH') return json({ success: true, data: {} });
    return json({ success: true, data: [] });
  });
}

function renderModal() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AssignReplacementModal sourceVehicleNumber="SGB2B" onClose={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe('AssignReplacementModal — on cover tab', () => {
  const calls: string[] = [];
  beforeEach(() => {
    calls.length = 0;
    vi.stubGlobal('fetch', mockFetch(calls));
  });

  it('offers vehicles already on cover and defaults to extend', async () => {
    renderModal();
    fireEvent.click(await screen.findByRole('tab', { name: /on cover/i }));
    expect(await screen.findByText('SGZ9Z')).toBeTruthy();
    expect(await screen.findByText(/covers SGA1A/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    expect(await screen.findByText(/SGZ9Z currently covers SGA1A/)).toBeTruthy();
    expect((screen.getByLabelText(/also cover SGB2B/i) as HTMLInputElement).checked).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /confirm/i }));
    await waitFor(() =>
      expect(calls.some((c) => c.startsWith('PATCH /api/fleet/replacements') && c.includes('"coverMode":"extend"'))).toBe(true),
    );
  });

  it('move reveals the released-status select and sends swap', async () => {
    renderModal();
    fireEvent.click(await screen.findByRole('tab', { name: /on cover/i }));
    await screen.findByText(/covers SGA1A/i);
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    fireEvent.click(await screen.findByLabelText(/move to SGB2B/i));
    fireEvent.click(screen.getByRole('combobox', { name: /SGA1A goes to/i }));
    fireEvent.click(screen.getByRole('option', { name: 'Available' }));
    fireEvent.click(screen.getByRole('button', { name: /confirm/i }));
    await waitFor(() =>
      expect(calls.some((c) => c.includes('"coverMode":"swap"') && c.includes('"releasedStatus":"Available"'))).toBe(true),
    );
  });
});
