// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, it, expect, vi } from 'vitest';

vi.mock('@/components/ui/Toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import DuplicateJobDialog from './DuplicateJobDialog';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function renderDialog(onClose = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <DuplicateJobDialog target={{ jobId: 'job-1', lane: 'OPEN_RENTAL', vehicleNumber: 'SLX7639T' }} date="2026-09-30" onClose={onClose} />
    </QueryClientProvider>,
  );
  return { onClose };
}

describe('DuplicateJobDialog', () => {
  it('offers only the other rental lanes, defaulting to the first', () => {
    renderDialog();
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.textContent)).toEqual([
      expect.stringContaining('Close Rental'),
      expect.stringContaining('Safekeeping'),
    ]);
    expect(radios[0].getAttribute('aria-checked')).toBe('true');
  });

  it('posts the duplicate into the chosen lane and closes', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ success: true }) }));
    vi.stubGlobal('fetch', fetchMock);
    const { onClose } = renderDialog();
    fireEvent.click(screen.getByRole('radio', { name: /Safekeeping/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate into Safekeeping' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/detailing');
    expect(JSON.parse(String(init.body))).toEqual({ date: '2026-09-30', timeSlot: 'SAFEKEEPING', duplicateOf: 'job-1' });
  });

  it('stays open when the server refuses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({ success: false, error: 'already there' }) })));
    const { onClose } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate into Close Rental' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Duplicate into Close Rental' })).toBeTruthy());
    expect(onClose).not.toHaveBeenCalled();
  });
});
