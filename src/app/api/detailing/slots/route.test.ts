import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return {
    AuthError,
    getUserFromRequest: vi.fn(),
    requireModuleAction: vi.fn(),
    canViewModule: vi.fn(async () => true),
    logActionAudit: vi.fn(),
    getEffectiveSlotLimits: vi.fn(async () => ({ '0930': 9, '1130': 9, '1330': 7 })),
    setSlotCapacity: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest, AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/fieldPermissions', () => ({ canViewModule: m.canViewModule }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/server/detailing/slotCapacity', () => ({
  getEffectiveSlotLimits: m.getEffectiveSlotLimits,
  setSlotCapacity: m.setSlotCapacity,
  isCapacitySlot: (slot: string) => ['0930', '1130', '1330'].includes(slot),
  MIN_SLOT_CAPACITY: 1,
  MAX_SLOT_CAPACITY: 30,
}));

import { GET, PATCH } from './route';

const TRAFFIC = { userId: 7, email: 'traffic@x.com', role: 'traffic_controller' };

const patchReq = (body: unknown) =>
  new NextRequest('http://localhost/api/detailing/slots', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  m.canViewModule.mockResolvedValue(true);
  m.getEffectiveSlotLimits.mockResolvedValue({ '0930': 9, '1130': 9, '1330': 7 });
  m.requireModuleAction.mockResolvedValue(TRAFFIC);
});

describe('GET /api/detailing/slots', () => {
  it('serves the effective capacities to a detailing viewer', async () => {
    m.getUserFromRequest.mockResolvedValue({ userId: 1, email: 'cce@x.com', role: 'cce' });
    const res = await GET(new NextRequest('http://localhost/api/detailing/slots'));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ '0930': 9, '1130': 9, '1330': 7 });
  });

  it('401s when unauthenticated', async () => {
    m.getUserFromRequest.mockResolvedValue(null);
    expect((await GET(new NextRequest('http://localhost/api/detailing/slots'))).status).toBe(401);
  });

  it('403s without detailing view permission', async () => {
    m.getUserFromRequest.mockResolvedValue({ userId: 1, email: 'x@x.com', role: 'driver' });
    m.canViewModule.mockResolvedValue(false);
    expect((await GET(new NextRequest('http://localhost/api/detailing/slots'))).status).toBe(403);
  });
});

describe('PATCH /api/detailing/slots — authorization', () => {
  it('gates on detailing → manage-slots', async () => {
    await PATCH(patchReq({ slot: '0930', capacity: 12 }));
    expect(m.requireModuleAction).toHaveBeenCalledWith(
      expect.anything(),
      'detailing',
      'manage-slots',
      { legacyRoles: ['super_admin', 'branch_manager', 'traffic_controller'] },
    );
  });

  it('propagates the 403 from the permission gate and writes nothing', async () => {
    m.requireModuleAction.mockRejectedValue(new m.AuthError('Insufficient permissions', 403));
    const res = await PATCH(patchReq({ slot: '0930', capacity: 12 }));
    expect(res.status).toBe(403);
    expect(m.setSlotCapacity).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/detailing/slots — validation', () => {
  it('accepts an in-range capacity, audits the change and returns the new map', async () => {
    m.getEffectiveSlotLimits
      .mockResolvedValueOnce({ '0930': 9, '1130': 9, '1330': 7 })
      .mockResolvedValueOnce({ '0930': 12, '1130': 9, '1330': 7 });

    const res = await PATCH(patchReq({ slot: '0930', capacity: 12 }));
    expect(res.status).toBe(200);
    expect(m.setSlotCapacity).toHaveBeenCalledWith('0930', 12);
    expect((await res.json()).data['0930']).toBe(12);
    expect(m.logActionAudit).toHaveBeenCalledWith(
      TRAFFIC,
      expect.objectContaining({
        recordTable: 'fc_slot_capacity',
        recordId: '0930',
        fieldName: 'capacity',
        oldValue: '9',
        newValue: '12',
      }),
    );
  });

  it.each([
    ['zero', { slot: '0930', capacity: 0 }],
    ['over the cap', { slot: '0930', capacity: 31 }],
    ['fractional', { slot: '0930', capacity: 4.5 }],
    ['a non-number', { slot: '0930', capacity: '12' }],
    ['an untimed lane', { slot: 'WAITLIST', capacity: 5 }],
    ['an unknown slot', { slot: '0000', capacity: 5 }],
    ['a missing slot', { capacity: 5 }],
  ])('rejects %s', async (_label, body) => {
    const res = await PATCH(patchReq(body));
    expect(res.status).toBe(400);
    expect(m.setSlotCapacity).not.toHaveBeenCalled();
  });

  it('rejects a non-JSON body', async () => {
    const res = await PATCH(new NextRequest('http://localhost/api/detailing/slots', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: 'not json',
    }));
    expect(res.status).toBe(400);
  });
});
