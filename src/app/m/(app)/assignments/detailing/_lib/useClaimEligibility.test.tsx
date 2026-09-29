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
const FORM = { claim12: false, claim25: true, claim32: false, claim40: false };

beforeEach(() => vi.clearAllMocks());

describe('useClaimEligibility', () => {
  it('fetches eligibility and clears a drafted tier the visit no longer allows', async () => {
    m.get.mockResolvedValue({ allowedTier: 'claim40', ordinal: 6, startedAt: null, reason: null });
    const set = vi.fn();
    const { result } = renderHook(
      () => useClaimEligibility({ assignmentId: 'job-1', loading: false, locked: false, reviewMode: false, form: FORM, set }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.allowedTier).toBe('claim40');
    expect(m.get).toHaveBeenCalledWith('/api/mobile/assignments/job-1/claim-eligibility', expect.anything());
    await waitFor(() => expect(set).toHaveBeenCalledWith('claim25', false));
  });

  it('does not fetch or clear anything on a locked form', () => {
    const set = vi.fn();
    renderHook(
      () => useClaimEligibility({ assignmentId: 'job-1', loading: false, locked: true, reviewMode: false, form: FORM, set }),
      { wrapper },
    );
    expect(m.get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });
});
