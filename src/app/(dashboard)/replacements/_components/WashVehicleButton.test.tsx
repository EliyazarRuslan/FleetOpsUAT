// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import WashVehicleButton from './WashVehicleButton';

vi.mock('@/components/ui/Toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function renderButton() {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, data: {} }) });
  vi.stubGlobal('fetch', fetchMock);
  render(<QueryClientProvider client={new QueryClient()}><WashVehicleButton vehicleNumber="SNT9319B" /></QueryClientProvider>);
  return fetchMock;
}

describe('WashVehicleButton', () => {
  it('is a button, not a checkbox', () => {
    renderButton();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Wash vehicle' })).toBeTruthy();
  });
  it('asks before queuing and does nothing on cancel', () => {
    const fetchMock = renderButton();
    fireEvent.click(screen.getByRole('button', { name: 'Wash vehicle' }));
    expect(screen.getByRole('heading', { name: 'Queue SNT9319B for a wash?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('creates the wash job once confirmed', async () => {
    const fetchMock = renderButton();
    fireEvent.click(screen.getByRole('button', { name: 'Wash vehicle' }));
    fireEvent.click(screen.getByRole('button', { name: 'Queue wash' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/wash-jobs', expect.objectContaining({ method: 'POST' })));
    await waitFor(() => expect(screen.getByText('Queued for wash')).toBeTruthy());
  });
});
