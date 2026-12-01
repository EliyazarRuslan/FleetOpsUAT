/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const m = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn(), push: vi.fn() }));
vi.mock('@/lib/mobile/client', () => ({
  mobileApi: { get: m.get, post: m.post, put: m.put, del: m.del },
  MobileApiError: class extends Error {},
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: m.push }) }));

import NotificationBell from './NotificationBell';

const FEED = {
  unread: 2,
  ready: true,
  push: { configured: false, publicKey: null },
  items: [
    { id: 7, kind: 'JOB_ASSIGNED', title: 'New job · SMQ2659T', body: 'Toyota Camry · Wed 2 Dec, 09:00', url: '/m/assignments/detailing?id=j7', createdAt: new Date().toISOString(), readAt: null },
    { id: 6, kind: 'JOB_ASSIGNED', title: 'New job · SMY2261P', body: null, url: '/m/assignments/detailing?id=j6', createdAt: new Date().toISOString(), readAt: null },
  ],
};

function renderBell() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><NotificationBell /></QueryClientProvider>);
}

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  m.get.mockResolvedValue(FEED);
  m.post.mockResolvedValue({});
});

describe('NotificationBell', () => {
  it('shows the unread count on the bell', async () => {
    renderBell();
    expect(await screen.findByRole('button', { name: 'Notifications, 2 new' })).toBeInTheDocument();
  });

  it('opens the sheet with the alerts; tapping one marks it read and opens its job', async () => {
    renderBell();
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 2 new' }));
    // Server without push keys: the list still works, with a plain note.
    expect(screen.getByText(/Phone alerts are not switched on for this server yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /SMQ2659T/ }));
    await waitFor(() => expect(m.post).toHaveBeenCalledWith('/api/mobile/notifications/read', { ids: [7] }));
    expect(m.push).toHaveBeenCalledWith('/m/assignments/detailing?id=j7');
  });

  it('Mark all read clears every alert', async () => {
    renderBell();
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 2 new' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark all read' }));
    await waitFor(() => expect(m.post).toHaveBeenCalledWith('/api/mobile/notifications/read', {}));
  });

  it('empty bell explains what will appear', async () => {
    m.get.mockResolvedValue({ ...FEED, unread: 0, items: [] });
    renderBell();
    await waitFor(() => expect(m.get).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(screen.getByText('No alerts yet')).toBeInTheDocument();
  });
});
