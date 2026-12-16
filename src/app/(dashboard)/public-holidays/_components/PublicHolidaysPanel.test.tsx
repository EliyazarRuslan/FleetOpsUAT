// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import PublicHolidaysPanel from './PublicHolidaysPanel';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('retries a failed public holidays load and shows only the year empty state on success', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ success: false, error: 'Fixture service unavailable' }))
    .mockResolvedValueOnce(Response.json({ success: true, data: [] }));
  vi.stubGlobal('fetch', fetch);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container } = render(
    <QueryClientProvider client={client}><PublicHolidaysPanel canEdit={false} /></QueryClientProvider>,
  );
  expect.soft(screen.queryByRole('status')?.getAttribute('aria-busy')).toBe('true');
  await screen.findByText('Could not load public holidays');
  expect(container.querySelector('th')).toBeNull();
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.queryByText(/^No public holidays/)).toBeNull();
  expect.soft(screen.queryByRole('alert')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await screen.findByText(`No public holidays in ${new Date().getFullYear()}`);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenLastCalledWith('/api/public-holidays');
});
