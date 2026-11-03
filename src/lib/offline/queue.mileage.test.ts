// A queued recovery Save/Submit refused with 400 MILEAGE_BELOW_SERVICE:
// kept, flagged as needing the CCR, never replayed in a loop.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearQueue, enqueue, flushQueue, listQueued, resetBackoff, retryQueued } from './queue';

vi.mock('@/lib/mobile/sessionOwner', () => ({ currentOwnerId: () => 'test-owner', ownerFromToken: () => 'test-owner' }));

const getToken = () => 'tok';

const NOTICE = 'Current mileage 1,200 km is below the last service reading (45,000 km). Correct it and resubmit.';

function report(km: number) {
  return {
    id: 'crid-1',
    url: '/api/mobile/detailing-reports',
    method: 'POST',
    body: { clientReportId: 'crid-1', detailingJobId: 'job-1', currentMileage: km },
    kind: 'detailing-report',
    createdAt: Date.now(),
    conflictOn409: true,
    scope: 'detailing:job-1',
  };
}

function mileage400(): Response {
  return new Response(
    JSON.stringify({
      success: false,
      error: 'Current mileage cannot be less than the last servicing mileage (45,000 km)',
      code: 'MILEAGE_BELOW_SERVICE',
      floorKm: 45000,
      currentMileage: 1200,
    }),
    { status: 400 },
  );
}

beforeEach(async () => {
  await clearQueue();
  resetBackoff();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('flushQueue — 400 MILEAGE_BELOW_SERVICE', () => {
  it('keeps the item, sets it aside on the FIRST refusal with the notice, and never replays it again on its own', async () => {
    await enqueue(report(1200));
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => mileage400());
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(await flushQueue(getToken)).toEqual({ sent: 0, failed: 1 });
    const [item] = await listQueued();
    expect(item.id).toBe('crid-1');
    expect(item.body).toEqual(report(1200).body); // queued values kept for the form to restore
    expect(item.failed).toBe(true);
    expect(item.needsAttention).toEqual({ code: 'MILEAGE_BELOW_SERVICE', currentKm: 1200, floorKm: 45000 });
    expect(item.lastStatus).toBe(400);
    expect(item.lastError).toBe(NOTICE);

    // Later auto-flush passes skip it — no loop.
    await flushQueue(getToken);
    await flushQueue(getToken);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(await listQueued()).toHaveLength(1);
  });

  it('a corrected resubmit under the same id replaces the flagged copy and drains', async () => {
    await enqueue(report(1200));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async () => mileage400());
    await flushQueue(getToken);

    await enqueue(report(50000)); // the CCR corrected it, still offline
    const [fresh] = await listQueued();
    expect(fresh.failed).toBeUndefined();
    expect(fresh.needsAttention).toBeUndefined();

    fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ success: true, data: { id: 'rep-1' } }), { status: 200 }));
    expect(await flushQueue(getToken)).toEqual({ sent: 1, failed: 0 });
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).currentMileage).toBe(50000);
    expect(await listQueued()).toEqual([]);
  });

  it('Retry now clears the flag (the floor may have been fixed on the fleet master); a repeat refusal flags it again', async () => {
    await enqueue(report(1200));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => mileage400());
    await flushQueue(getToken);

    expect(await retryQueued('crid-1')).toBe('reset');
    const [reset] = await listQueued();
    expect(reset.failed).toBeUndefined();
    expect(reset.needsAttention).toBeUndefined();

    await flushQueue(getToken);
    const [again] = await listQueued();
    expect(again.failed).toBe(true);
    expect(again.needsAttention?.floorKm).toBe(45000);
  });

  it('a 400 without the mileage code keeps the usual bounded retries', async () => {
    await enqueue(report(1200));
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ success: false, error: 'bad' }), { status: 400 }));
    await flushQueue(getToken);
    const [item] = await listQueued();
    expect(item.failed).toBeUndefined();
    expect(item.retries).toBe(1);
    expect(item.needsAttention).toBeUndefined();
  });
});
