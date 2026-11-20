import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ submit: vi.fn(), store: new Map<string, string>() }));
vi.mock('./submitOrQueue', () => ({ submitOrQueue: m.submit }));
vi.mock('@/lib/mobile/sessionOwner', () => ({ ownerScopedKey: (k: string) => `me:${k}` }));
vi.mock('./idbStorage', () => ({
  idbStorage: {
    getItem: vi.fn(async (k: string) => m.store.get(k) ?? null),
    setItem: vi.fn(async (k: string, v: string) => void m.store.set(k, v)),
    removeItem: vi.fn(async (k: string) => void m.store.delete(k)),
  },
}));

import { conditionQueueId, loadConditionDraft, saveConditionOrQueue, type ConditionPayload } from './vehicleCondition';

const CID = '11111111-1111-4111-8111-111111111111';
const SRV = '99999999-9999-4999-8999-999999999999';
const PAYLOAD = {
  id: CID, odometerKm: 1500, energy: 'FUEL', fuelEighths: 5, batteryPct: null, remarks: '',
  gps: { status: 'DENIED' }, capturedAt: '2026-10-21T02:00:00.000Z', marks: [],
} as ConditionPayload;
const MIRROR = 'me:condition-draft:42:close';

beforeEach(() => {
  vi.clearAllMocks();
  m.store.clear();
});

describe('saveConditionOrQueue', () => {
  it('PUTs per voucher + section with the queue semantics (latest-wins id, conflictOn409, adopt once)', async () => {
    m.submit.mockResolvedValue({ status: 'sent', data: { condition: { id: CID }, compare: {} } });
    const r = await saveConditionOrQueue(42, 'close', PAYLOAD);
    expect(r).toEqual({ status: 'saved', data: { condition: { id: CID }, compare: {} } });
    expect(m.submit).toHaveBeenCalledWith({
      id: conditionQueueId(42, 'close'), url: '/api/mobile/voucher-forms/42/conditions/close', method: 'PUT',
      body: PAYLOAD, kind: 'vehicle-condition', conflictOn409: true, adoptExistingIdOnce: true,
    });
    expect(m.store.has(MIRROR)).toBe(false);
  });

  it('queued: the mirror keeps the condition payload only, for a reload before sync', async () => {
    m.submit.mockResolvedValue({ status: 'queued' });
    expect(await saveConditionOrQueue(42, 'close', PAYLOAD)).toEqual({ status: 'queued' });
    const stored = JSON.parse(m.store.get(MIRROR)!);
    expect(Object.keys(stored).sort()).toEqual(['payload', 'savedAt']);
    expect(stored.payload).toEqual(PAYLOAD);
    expect(JSON.stringify(stored)).not.toMatch(/email|agreement/i);
    expect((await loadConditionDraft(42, 'close'))?.payload).toEqual(PAYLOAD);
  });

  it('live ID_CONFLICT with existingId: adopts the server id once and saves', async () => {
    m.submit
      .mockResolvedValueOnce({ status: 'conflict', code: 'ID_CONFLICT', existingId: SRV })
      .mockResolvedValueOnce({ status: 'sent', data: { condition: { id: SRV }, compare: {} } });
    const r = await saveConditionOrQueue(42, 'close', PAYLOAD);
    expect(r.status).toBe('saved');
    expect(m.submit.mock.calls.map((c) => c[0].body.id)).toEqual([CID, SRV]);
  });

  it('SECTION_LOCKED → locked (mirror dropped); another conflict → conflict', async () => {
    m.submit.mockResolvedValueOnce({ status: 'conflict', code: 'SECTION_LOCKED' });
    expect(await saveConditionOrQueue(42, 'close', PAYLOAD)).toEqual({ status: 'locked' });
    expect(m.store.has(MIRROR)).toBe(false);
    m.submit.mockResolvedValueOnce({ status: 'conflict', code: 'NOT_DRAFT' });
    expect(await saveConditionOrQueue(42, 'close', PAYLOAD)).toEqual({ status: 'conflict', code: 'NOT_DRAFT' });
  });

  it('with adoptExistingId false an ID_CONFLICT is returned as a conflict and nothing is retried', async () => {
    m.submit.mockResolvedValueOnce({ status: 'conflict', code: 'ID_CONFLICT', existingId: SRV });
    const r = await saveConditionOrQueue(42, 'close', PAYLOAD, { adoptExistingId: false });
    expect(r).toEqual({ status: 'conflict', code: 'ID_CONFLICT' });
    expect(m.submit).toHaveBeenCalledTimes(1);
    expect(m.store.has(MIRROR)).toBe(false);
  });

  it('with adoptExistingId false the queued item carries no adoptExistingIdOnce', async () => {
    m.submit.mockResolvedValue({ status: 'queued' });
    expect(await saveConditionOrQueue(42, 'close', PAYLOAD, { adoptExistingId: false })).toEqual({ status: 'queued' });
    expect(m.submit).toHaveBeenCalledWith({
      id: conditionQueueId(42, 'close'), url: '/api/mobile/voucher-forms/42/conditions/close', method: 'PUT',
      body: PAYLOAD, kind: 'vehicle-condition', conflictOn409: true,
    });
    expect(m.store.has(MIRROR)).toBe(true);
  });

  it('loadConditionDraft tolerates garbage', async () => {
    m.store.set(MIRROR, 'not json{');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await loadConditionDraft(42, 'close')).toBeNull();
  });
});
