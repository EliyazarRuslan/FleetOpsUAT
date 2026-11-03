import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  condition: null as Record<string, unknown> | null,
  photo: null as Record<string, unknown> | null,
  schema: vi.fn(async () => true),
}));

vi.mock('@/lib/db', () => {
  const request = () => {
    const req = {
      input: () => req,
      query: async (q: string) => ({
        recordset: q.includes('FROM fc_vehicle_conditions c JOIN') ? (m.condition ? [m.condition] : []) : (m.photo ? [m.photo] : []),
      }),
    };
    return req;
  };
  return { getPool: vi.fn(async () => ({ request })), getReadPool: vi.fn(async () => ({ request })), sql: { NVarChar: () => 'nv' } };
});
vi.mock('./schema', () => ({ hasVehicleConditionSchema: m.schema }));

import { getConditionPhotoContext } from './store.photos';

beforeEach(() => {
  m.schema.mockResolvedValue(true);
  m.photo = null;
  m.condition = {
    vehicle_number: 'SNB4821K', inspector_name: 'Ahmad', locked_at: null, gps_status: 'OK',
    gps_lat: '1.300000', gps_lng: '103.800000', gps_accuracy_m: 15, voucher_status: 'DRAFT', created_by_mobile_user: 'mu-1',
  };
});

describe('getConditionPhotoContext', () => {
  it('returns plate, gps, lock state and no existing link', async () => {
    const ctx = await getConditionPhotoContext('mu-1', 'c1', 'p1');
    expect(ctx).toEqual({
      vehicleNumber: 'SNB4821K', inspectorName: 'Ahmad', locked: false, voucherStatus: 'DRAFT',
      gps: { status: 'OK', lat: 1.3, lng: 103.8, accuracyM: 15 }, existing: null,
    });
  });

  it('404 for a foreign voucher; PENDING (503, retryable) for a condition not synced yet', async () => {
    await expect(getConditionPhotoContext('mu-2', 'c1', 'p1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    m.condition = null;
    await expect(getConditionPhotoContext('mu-1', 'c1', 'p1')).rejects.toMatchObject({ code: 'PENDING', status: 503 });
  });

  it('reports an existing link (replay) and the lock', async () => {
    m.condition = { ...m.condition, locked_at: new Date() };
    m.photo = { condition_id: 'c1', url: '/uploads/a.jpg', original_url: null };
    const ctx = await getConditionPhotoContext('mu-1', 'c1', 'p1');
    expect(ctx.locked).toBe(true);
    expect(ctx.existing).toEqual({ conditionId: 'c1', url: '/uploads/a.jpg', originalUrl: null });
  });

  it('503 SCHEMA before the migration', async () => {
    m.schema.mockResolvedValue(false);
    await expect(getConditionPhotoContext('mu-1', 'c1', 'p1')).rejects.toMatchObject({ code: 'SCHEMA' });
  });
});
