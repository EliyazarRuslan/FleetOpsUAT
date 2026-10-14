// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/lib/mobile/client', () => ({ mobileApi: { get: m.get } }));

import { useClaimEligibility } from './claimEligibility';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => vi.clearAllMocks());

describe('useClaimEligibility', () => {
  it('fetches eligibility for the visit', async () => {
    m.get.mockResolvedValue({ allowedTier: 'claim40', ordinal: 6, startedAt: null, reason: null });
    const { result } = renderHook(
      () => useClaimEligibility({ assignmentId: 'job-1', loading: false, locked: false, reviewMode: false }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.allowedTier).toBe('claim40');
    expect(m.get).toHaveBeenCalledWith('/api/mobile/assignments/job-1/claim-eligibility', expect.anything());
  });

  it('does not fetch on a locked form', () => {
    renderHook(
      () => useClaimEligibility({ assignmentId: 'job-1', loading: false, locked: true, reviewMode: false }),
      { wrapper },
    );
    expect(m.get).not.toHaveBeenCalled();
  });

  it('keeps watching a locked, not-yet-started form that has an Early Job (live Traffic changes)', async () => {
    const view = { state: 'SCHEDULED', departedAt: null, cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false } as const;
    m.get.mockResolvedValue({ allowedTier: null, ordinal: 1, startedAt: null, reason: null, earlyJob: { ...view, state: 'UNTAGGED' } });
    const { result } = renderHook(
      () => useClaimEligibility({ assignmentId: 'job-1', loading: false, locked: true, reviewMode: false, fallbackEarlyJob: view }),
      { wrapper },
    );
    expect(result.current.earlyJob?.state).toBe('SCHEDULED');
    await waitFor(() => expect(result.current.earlyJob?.state).toBe('UNTAGGED'));
  });

  it('does not watch in review mode', () => {
    const view = { state: 'SCHEDULED', departedAt: null, cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false } as const;
    renderHook(
      () => useClaimEligibility({ assignmentId: 'job-1', loading: false, locked: true, reviewMode: true, fallbackEarlyJob: view }),
      { wrapper },
    );
    expect(m.get).not.toHaveBeenCalled();
  });

  it('does not wake a locked form for an untagged visit', () => {
    const view = { state: 'UNTAGGED', departedAt: null, cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false } as const;
    const { result } = renderHook(
      () => useClaimEligibility({ assignmentId: 'job-1', loading: false, locked: true, reviewMode: false, fallbackEarlyJob: view }),
      { wrapper },
    );
    expect(m.get).not.toHaveBeenCalled();
    expect(result.current.earlyJob?.state).toBe('UNTAGGED');
  });

  it('asks the server on any unstarted form, even with an untagged (stale) card', async () => {
    const view = { state: 'UNTAGGED', departedAt: null, cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false } as const;
    m.get.mockResolvedValue({ allowedTier: null, ordinal: 1, startedAt: null, reason: null, earlyJob: { ...view, state: 'SCHEDULED' } });
    const { result } = renderHook(
      () => useClaimEligibility({ assignmentId: 'job-1', loading: false, locked: true, unstarted: true, reviewMode: false, fallbackEarlyJob: view }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.earlyJob?.state).toBe('SCHEDULED'));
  });
});
