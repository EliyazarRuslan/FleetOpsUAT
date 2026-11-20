/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import type { ComponentProps, ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: ComponentProps<'a'> & { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a) },
}));
vi.mock('@/lib/offline/useOfflineQueue', () => ({
  useOfflineQueue: () => ({ items: [], online: true, pending: 0, failed: 0, storageError: false }),
}));

import JobsSummary from './JobsSummary';

function renderSummary(seed?: (qc: QueryClient) => void) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  seed?.(qc);
  return render(
    <QueryClientProvider client={qc}>
      <JobsSummary />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('JobsSummary', () => {
  it('the finished-visits cell links to Completed jobs → Jobs', () => {
    m.get.mockResolvedValue([]);
    renderSummary();
    const summary = screen.getByRole('navigation', { name: 'Your work summary' });
    expect(within(summary).getByRole('link', { name: 'Finished visits' })).toHaveAttribute(
      'href',
      '/m/completed?tab=jobs',
    );
  });

  it('shows the finished-today count from cached history and keeps the link', () => {
    m.get.mockResolvedValue([]);
    renderSummary((qc) =>
      qc.setQueryData(
        ['mobile-assignments', 'completed'],
        [{ type: 'DETAILING', id: 'a', completedAt: new Date().toISOString() }],
      ),
    );
    const link = screen.getByRole('link', { name: /finished today/ });
    expect(link).toHaveTextContent('1');
    expect(link).toHaveAttribute('href', '/m/completed?tab=jobs');
  });

  it('the active count is a plain figure, not a control', async () => {
    m.get.mockResolvedValue([]);
    renderSummary();
    expect(await screen.findByText('active jobs')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    // History is still read from cache only — never fetched from this summary.
    expect(m.get.mock.calls.map((c) => c[0])).toEqual(['/api/mobile/assignments']);
  });
});
