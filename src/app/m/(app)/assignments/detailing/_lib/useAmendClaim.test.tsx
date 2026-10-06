// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/offline/submitOrQueue', () => ({ submitOrQueue: vi.fn() }));
vi.mock('@/lib/mobile/flash', () => ({ setFlash: vi.fn() }));

import { submitOrQueue, type SubmitOutcome } from '@/lib/offline/submitOrQueue';
import { setFlash } from '@/lib/mobile/flash';
import { useAmendClaim } from './useAmendClaim';

const report = {
  id: 'rep-1', visitSeq: 2, numberOfDetail: 1, majorJobClaim: null,
  totalTripAllowance: 2, amendable: true, claimStatus: 'PENDING' as const,
};
const patch = { numberOfDetail: 2, changeReason: 'customer added a second car' };

describe('useAmendClaim', () => {
  // Braces matter: a returned mock would be run by vitest as a cleanup hook.
  beforeEach(() => { vi.mocked(submitOrQueue).mockReset(); });

  it('opens with a cleared error and refuses to close mid-submit', async () => {
    let resolve!: (v: SubmitOutcome<unknown>) => void;
    vi.mocked(submitOrQueue).mockReturnValue(new Promise((r) => { resolve = r; }));
    const { result } = renderHook(() => useAmendClaim({ assignmentId: 'J1', report, locked: true, reviewMode: false, onAmended: vi.fn() }));
    act(() => result.current.openSheet());
    expect(result.current).toMatchObject({ open: true, error: null });
    let pending!: Promise<void>;
    act(() => { pending = result.current.submit(patch); });
    expect(result.current.submitting).toBe(true);
    act(() => result.current.close());
    expect(result.current.open).toBe(true);
    await act(async () => { resolve({ status: 'sent', data: { reportId: 'rep-1', current: { numberOfDetail: 2 } } }); await pending; });
    expect(result.current).toMatchObject({ open: false, submitting: false });
  });

  it('posts to the amend endpoint with a uuid clientReportId, flashes and hands off', async () => {
    vi.mocked(submitOrQueue).mockResolvedValue({ status: 'sent', data: { reportId: 'rep-1', current: { numberOfDetail: 2 } } });
    const onAmended = vi.fn();
    const { result } = renderHook(() => useAmendClaim({ assignmentId: 'J1', report, locked: true, reviewMode: false, onAmended }));
    await act(() => result.current.submit(patch));
    const input = vi.mocked(submitOrQueue).mock.calls[0][0];
    expect(input).toMatchObject({
      url: '/api/mobile/detailing-reports/rep-1/amend',
      kind: 'detailing-report-amend',
      conflictOn409: true,
      scope: 'detailing:J1',
      body: { numberOfDetail: 2, changeReason: patch.changeReason },
    });
    const clientReportId = (input.body as { clientReportId: string }).clientReportId;
    expect(clientReportId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(input.id).toBe(`amend:rep-1:${clientReportId}`);
    expect(setFlash).toHaveBeenCalledWith(expect.stringContaining('1 → 2'), 'info');
    expect(onAmended).toHaveBeenCalledTimes(1);
  });

  it('treats a queued write as done (syncs later)', async () => {
    vi.mocked(submitOrQueue).mockResolvedValue({ status: 'queued' });
    const onAmended = vi.fn();
    const { result } = renderHook(() => useAmendClaim({ assignmentId: 'J1', report, locked: true, reviewMode: false, onAmended }));
    await act(() => result.current.submit(patch));
    expect(setFlash).toHaveBeenCalledWith(expect.stringContaining('sync'), 'info');
    expect(onAmended).toHaveBeenCalledTimes(1);
  });

  it('surfaces a 409 conflict inline and keeps the sheet open', async () => {
    vi.mocked(submitOrQueue).mockResolvedValue({ status: 'conflict' });
    const onAmended = vi.fn();
    const { result } = renderHook(() => useAmendClaim({ assignmentId: 'J1', report, locked: true, reviewMode: false, onAmended }));
    act(() => result.current.openSheet());
    await act(() => result.current.submit(patch));
    expect(result.current).toMatchObject({ open: true, submitting: false });
    expect(result.current.error).toMatch(/already amended/);
    expect(onAmended).not.toHaveBeenCalled();
  });

  it('shows a generic message for an unexpected failure', async () => {
    vi.mocked(submitOrQueue).mockImplementation(async () => { throw new Error('boom'); });
    const { result } = renderHook(() => useAmendClaim({ assignmentId: 'J1', report, locked: true, reviewMode: false, onAmended: vi.fn() }));
    await act(() => result.current.submit(patch));
    expect(result.current.error).toBe('Amendment failed. Please try again.');
  });

  it('exposes the report only on a locked, non-review form when amendable', () => {
    const on = renderHook(() => useAmendClaim({ assignmentId: 'J1', report, locked: true, reviewMode: false, onAmended: vi.fn() }));
    expect(on.result.current.report).toBe(report);
    const off = renderHook(() => useAmendClaim({ assignmentId: 'J1', report, locked: false, reviewMode: false, onAmended: vi.fn() }));
    expect(off.result.current.report).toBeNull();
    const review = renderHook(() => useAmendClaim({ assignmentId: 'J1', report, locked: true, reviewMode: true, onAmended: vi.fn() }));
    expect(review.result.current.report).toBeNull();
    const cached = renderHook(() => useAmendClaim({ assignmentId: 'J1', report: undefined, locked: true, reviewMode: false, onAmended: vi.fn() }));
    expect(cached.result.current.report).toBeNull();
    const failed = renderHook(() => useAmendClaim({ assignmentId: 'J1', report: { ...report, amendable: false }, locked: true, reviewMode: false, onAmended: vi.fn() }));
    expect(failed.result.current.report).toBeNull();
  });

  it('does not submit when gated off, even with a report', async () => {
    const { result } = renderHook(() => useAmendClaim({ assignmentId: 'J1', report, locked: false, reviewMode: false, onAmended: vi.fn() }));
    await act(() => result.current.submit(patch));
    expect(submitOrQueue).not.toHaveBeenCalled();
  });

  it('is a no-op without a report', async () => {
    const { result } = renderHook(() => useAmendClaim({ assignmentId: 'J1', report: null, locked: true, reviewMode: false, onAmended: vi.fn() }));
    await act(() => result.current.submit(patch));
    expect(submitOrQueue).not.toHaveBeenCalled();
  });
});
