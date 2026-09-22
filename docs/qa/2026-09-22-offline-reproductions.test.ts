/** @vitest-environment jsdom */
/**
 * Audit evidence, 2026-09-22: these assertions document desired ownership and conflict-retention behavior.
 *
 * Real submitOrQueue/queue/token-storage code; fake IndexedDB and fetch only.
 * No database, network, service worker, or production data is accessed.
 */
import 'fake-indexeddb/auto';
import { act, renderHook, waitFor } from '@testing-library/react';
import { checkInQueueId, startQueueId } from '@/lib/offline/jobStart';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMobileToken, getMobileToken, setMobileToken } from '@/lib/mobile/client';
import { getStableClientId, stableClientIdKey } from '@/lib/offline/clientId';
import { legacyQueuedCount, clearQueue, enqueue, flushQueue, listQueued, resetBackoff, retryQueued, removeQueued } from '@/lib/offline/queue';
import { submitOrQueue } from '@/lib/offline/submitOrQueue';
import { installLocalStorageStub } from '@/lib/offline/testing/localStorageStub';

vi.mock('@/lib/offline/backgroundSync', () => ({
  requestBackgroundSync: vi.fn().mockResolvedValue(undefined),
}));

function token(owner: string) { return `e30.${btoa(JSON.stringify({ sub: owner, type: 'mobile' }))}.signature`; }

function setOnline(value: boolean) {
  Object.defineProperty(navigator, 'onLine', { value, configurable: true });
}

beforeEach(async () => {
  installLocalStorageStub();
  setMobileToken(token('A'));
  await clearQueue();
  resetBackoff();
  setOnline(false);
  setMobileToken(token('A'));
});

afterEach(async () => {
  await clearQueue();
  clearMobileToken();
  setOnline(true);
  vi.restoreAllMocks();
});

describe('Offline ownership and rejected-report regressions', () => {
  it("keeps A's claim private until A logs back in", async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { id: 'claim-created-as-B' } }), {
        status: 200,
      }),
    );
    const originalBody = {
      clientClaimId: 'claim-captured-by-A',
      category: 'PARKING',
      amount: 12,
      description: 'Expense captured during A\'s shift',
    };

    setMobileToken(token('A'));
    expect(await submitOrQueue({
      id: originalBody.clientClaimId,
      url: '/api/mobile/customer-claims',
      kind: 'customer-claim',
      body: originalBody,
    })).toEqual({ status: 'queued' });
    expect(fetchMock).not.toHaveBeenCalled();

    // MobileAuthProvider.logout clears the token and query cache, retaining
    // the offline queue. applySession then installs the next user's token.
    clearMobileToken();
    expect(await listQueued()).toHaveLength(0);
    setMobileToken(token('B'));
    setOnline(true);

    const result = await flushQueue(getMobileToken);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0, failed: 0 });
    expect(await listQueued()).toEqual([]);
    setMobileToken(token('A'));
    expect(await listQueued()).toHaveLength(1);
    expect(await flushQueue(getMobileToken)).toEqual({ sent: 1, failed: 0 });
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('Authorization')).toBe(`Bearer ${token('A')}`);

  });

  it('retains a JOB_COMPLETED refusal and its stable ID for reconciliation', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({
        success: false,
        error: 'This job is already completed. Ask the CCE to reopen it before making any changes.',
        code: 'JOB_COMPLETED',
      }), { status: 409 }),
    );
    const scope = 'detailing:job-completed-while-offline';
    const clientReportId = getStableClientId(scope);

    // Matches the mobile detailing page's call: scope present, but no
    // conflictOn409 flag. This report has never been accepted by the server.
    expect(await submitOrQueue({
      id: clientReportId,
      url: '/api/mobile/detailing-reports',
      kind: 'detailing-report',
      scope,
      body: {
        clientReportId,
        detailingJobId: 'job-completed-while-offline',
        remarks: 'Fresh offline report containing work not yet received',
        vehicleExpenses: [{ type: 'Car Park', amount: 12, billableToCustomer: true, ccrClaim: true }],
      },
    })).toEqual({ status: 'queued' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(stableClientIdKey(scope))).not.toBeNull();

    setOnline(true);
    const result = await flushQueue(getMobileToken);

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(result).toEqual({ sent: 0, failed: 1 });
    expect(await listQueued()).toEqual([expect.objectContaining({ failed: true, lastStatus: 409 })]);
    expect(window.localStorage.getItem(stableClientIdKey(scope))).not.toBeNull();
  });
});

const write = (id: string) => ({ id, url: '/api/mobile/customer-claims', method: 'POST' as const, kind: 'claim', body: { clientClaimId: id }, createdAt: Date.now() });

describe('owner partition edge cases', () => {
  it("changes stable IDs by owner but restores A's original ID on re-login", () => {
    const first = getStableClientId('claim:new');
    setMobileToken(token('B'));
    expect(getStableClientId('claim:new')).not.toBe(first);
    setMobileToken(token('A'));
    expect(getStableClientId('claim:new')).toBe(first);
  });

  it("does not overwrite, retry, clear or remove A's record from B", async () => {
    await enqueue({ ...write('collision'), failed: true, lastStatus: 401 });
    setMobileToken(token('B'));
    await expect(enqueue(write('collision'))).rejects.toThrow(/owner/);
    expect(await retryQueued('collision')).toBe('missing');
    expect(await removeQueued('collision')).toBe(false);
    await clearQueue();
    setMobileToken(token('A'));
    expect(await listQueued()).toEqual([expect.objectContaining({ id: 'collision', failed: true })]);
  });

  it('keeps ownerless legacy items quarantined even after clear and retry', async () => {
    await enqueue({ ...write('legacy'), ownerId: null });
    expect(await legacyQueuedCount()).toBe(1);
    expect(await listQueued()).toEqual([]);
    expect(await retryQueued('legacy')).toBe('missing');
    await clearQueue();
    await expect(enqueue(write('legacy'))).rejects.toThrow(/unknown owner/);
  });

  it("finishes A's in-flight acknowledgement without sending another item as B", async () => {
    await enqueue(write('inflight-a'));
    await enqueue(write('remaining-a'));
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      setMobileToken(token('B'));
      return new Response('{}', { status: 200 });
    });
    expect(await flushQueue(getMobileToken)).toEqual({ sent: 1, failed: 0 });
    expect(fetch).toHaveBeenCalledOnce();
    expect(await listQueued()).toEqual([]);
    setMobileToken(token('A'));
    expect(await listQueued()).toEqual([expect.objectContaining({ id: 'remaining-a' })]);
  });

  it("removes A's cached queue snapshot immediately when the session changes", async () => {
    await enqueue(write('private-a'));
    const hook = renderHook(() => useOfflineQueue());
    await waitFor(() => expect(hook.result.current.items).toHaveLength(1));
    act(() => setMobileToken(token('B')));
    expect(hook.result.current.items).toEqual([]);
    hook.unmount();
  });
});


it('queues a failed live send for its original owner after a session switch', async () => {
  setOnline(true);
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    setMobileToken(token('B'));
    throw new TypeError('offline');
  });
  expect(await submitOrQueue(write('late-failure'))).toEqual({ status: 'queued' });
  expect(await listQueued()).toEqual([]);
  setMobileToken(token('A'));
  expect(await listQueued()).toEqual([expect.objectContaining({ id: 'late-failure', ownerId: 'A' })]);
});


it('partitions deterministic check-in and start IDs by the mobile owner', () => {
  const a = [checkInQueueId('shared-job'), startQueueId('shared-job', 'visit')];
  setMobileToken(token('B'));
  expect(checkInQueueId('shared-job')).not.toBe(a[0]);
  expect(startQueueId('shared-job', 'visit')).not.toBe(a[1]);
  setMobileToken(token('A'));
  expect([checkInQueueId('shared-job'), startQueueId('shared-job', 'visit')]).toEqual(a);
});
