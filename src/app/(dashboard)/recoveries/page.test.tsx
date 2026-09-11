// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import RecoveriesPage from './page';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it('shows a retryable load error instead of falsely claiming All clear', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok: false, status: 503 }).mockResolvedValue({ ok: true, json: async () => ({ success: true, data: [] }) }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><RecoveriesPage /></QueryClientProvider>);
  expect((await screen.findByRole('alert')).textContent).toContain('Could not refresh recovery cases');
  expect(screen.queryByText('All clear')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('All clear')).toBeTruthy();
});
