/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import type { ComponentProps, ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: ComponentProps<'a'> & { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/mobile/auth-context', () => ({
  useMobileAuth: () => ({ logout: vi.fn(), user: { fullName: 'Tan Ah Kow', email: 'tan@example.com' } }),
}));
vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a) },
}));
vi.mock('@/lib/offline/useOfflineQueue', () => ({
  useOfflineQueue: () => ({ items: [], online: true, pending: 0, failed: 0, storageError: false }),
}));

import AssignmentsPage from './page';

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AssignmentsPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  m.get.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Jobs screen — active work only', () => {
  it('has no Active / Completed tabs and never fetches the completed feed', async () => {
    renderPage();
    expect(await screen.findByText("You're up to date — no jobs assigned right now")).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Completed' })).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
    // The header bell polls its own feed; the job list fetches only the active queue.
    expect(m.get.mock.calls.map((c) => c[0]).filter((p) => p !== '/api/mobile/notifications')).toEqual(['/api/mobile/assignments']);
  });

  it('finished visits are a link to the Completed jobs screen', async () => {
    renderPage();
    const link = await screen.findByRole('link', { name: 'See finished visits' });
    expect(link).toHaveAttribute('href', '/m/completed?tab=jobs');
  });
});
