import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  getPool: vi.fn(async () => ({ pool: true })),
  canEditField: vi.fn(),
  canViewModule: vi.fn(),
  logActionAudit: vi.fn(),
  pushJobUpdated: vi.fn(),
  reorderSlotJobs: vi.fn(),
  reorderLaneSection: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/lib/db', () => ({ getPool: m.getPool }));
vi.mock('@/server/fieldPermissions', () => ({ canEditField: m.canEditField, canViewModule: m.canViewModule }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/server/events', () => ({ pushJobUpdated: m.pushJobUpdated }));
vi.mock('@/server/detailing/slotOrder', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/detailing/slotOrder')>()),
  reorderSlotJobs: m.reorderSlotJobs,
}));
vi.mock('@/server/detailing/laneOrder', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/detailing/laneOrder')>()),
  reorderLaneSection: m.reorderLaneSection,
}));
vi.mock('@/lib/sgTime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/sgTime')>()),
  todaySg: () => '2026-10-14',
}));

import { PATCH } from './route';
import { SlotOrderConflictError } from '@/server/detailing/slotOrder';
import { LaneOrderConflictError, LaneRankUnavailableError } from '@/server/detailing/laneOrder';

const CCE = { userId: 4, email: 'cce@x.com', role: 'cce' };
const BODY = { date: '2026-10-13', slot: '0930', orderedIds: ['c', 'a', 'b'], movedId: 'c' };

const req = (body: unknown) =>
  new NextRequest('http://localhost/api/detailing/reorder', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

async function call(body: unknown) {
  const res = await PATCH(req(body));
  return { status: res.status, json: await res.json() };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.getUserFromRequest.mockResolvedValue(CCE);
  m.canViewModule.mockResolvedValue(true);
  m.canEditField.mockImplementation(async (_roles: string[], _mod: string, field: string) => field === 'timeSlot');
  m.logActionAudit.mockResolvedValue(undefined);
  m.reorderSlotJobs.mockResolvedValue({ order: ['c', 'a', 'b'], previous: ['a', 'b', 'c'] });
  m.reorderLaneSection.mockResolvedValue({ order: ['c', 'a', 'b'], previous: ['a', 'b', 'c'] });
});

describe('PATCH /api/detailing/reorder — auth', () => {
  it('401 when not signed in', async () => {
    m.getUserFromRequest.mockResolvedValueOnce(null);
    expect((await call(BODY)).status).toBe(401);
  });

  it('403 without view access to the planner', async () => {
    m.canViewModule.mockResolvedValueOnce(false);
    expect((await call(BODY)).status).toBe(403);
    expect(m.reorderSlotJobs).not.toHaveBeenCalled();
  });

  it('403 with neither the slotOrder nor the timeSlot grant', async () => {
    m.canEditField.mockResolvedValue(false);
    const { status, json } = await call(BODY);
    expect(status).toBe(403);
    expect(json).toMatchObject({ success: false, error: 'No permission to reorder slot jobs' });
    expect(m.reorderSlotJobs).not.toHaveBeenCalled();
  });

  it('accepts the dedicated slotOrder grant alone', async () => {
    m.canEditField.mockImplementation(async (_r: string[], _m: string, field: string) => field === 'slotOrder');
    expect((await call(BODY)).status).toBe(200);
  });

  it('super_admin bypasses field grants', async () => {
    m.getUserFromRequest.mockResolvedValue({ ...CCE, role: 'super_admin' });
    m.canEditField.mockResolvedValue(false);
    expect((await call(BODY)).status).toBe(200);
  });
});

describe('PATCH /api/detailing/reorder — validation', () => {
  it.each([
    ['a non-timed lane', { ...BODY, slot: 'BREAKDOWN' }, /Only the 09:30, 11:30 and 13:30/],
    ['the wait list', { ...BODY, slot: 'WAITLIST' }, /Only the 09:30/],
    ['a bad date', { ...BODY, date: '13/10/2026' }, /YYYY-MM-DD/],
    ['an empty list', { ...BODY, orderedIds: [], movedId: undefined }, /at least one/],
    ['duplicate ids', { ...BODY, orderedIds: ['a', 'a'], movedId: 'a' }, /only once/],
    ['a movedId outside the list', { ...BODY, movedId: 'zz' }, /movedId/],
    ['a non-string id', { ...BODY, orderedIds: [1, 2] }, /./],
  ])('400 for %s', async (_label, body, message) => {
    const { status, json } = await call(body);
    expect(status).toBe(400);
    expect(json.success).toBe(false);
    expect(json.error).toMatch(message);
    expect(m.reorderSlotJobs).not.toHaveBeenCalled();
  });

  it('400 for a body that is not JSON', async () => {
    expect((await call('not json')).status).toBe(400);
  });

  it('caps the list length', async () => {
    const ids = Array.from({ length: 101 }, (_, i) => `j${i}`);
    expect((await call({ ...BODY, orderedIds: ids, movedId: 'j0' })).status).toBe(400);
  });
});

describe('PATCH /api/detailing/reorder — write', () => {
  it('writes the order, audits the moved job and broadcasts', async () => {
    const { status, json } = await call(BODY);
    expect(status).toBe(200);
    expect(json).toEqual({ success: true, data: { date: '2026-10-13', slot: '0930', order: ['c', 'a', 'b'] }, error: null });
    expect(m.reorderSlotJobs).toHaveBeenCalledWith({ pool: true }, BODY);
    expect(m.logActionAudit).toHaveBeenCalledWith(CCE, expect.objectContaining({
      recordId: 'c', fieldName: 'slotOrder', oldValue: '3', newValue: '1',
      summary: 'Run order in 09:30 on 2026-10-13: position 3 → 1 of 3',
    }));
    expect(m.pushJobUpdated).toHaveBeenCalledWith({ id: 'c' });
  });

  it('skips the audit line when the moved job kept its position', async () => {
    m.reorderSlotJobs.mockResolvedValue({ order: ['a', 'b'], previous: ['a', 'b'] });
    await call({ ...BODY, orderedIds: ['a', 'b'], movedId: 'a' });
    expect(m.logActionAudit).not.toHaveBeenCalled();
    expect(m.pushJobUpdated).toHaveBeenCalledWith({ id: 'a' });
  });

  it('409 when an id is no longer in that slot', async () => {
    m.reorderSlotJobs.mockRejectedValue(new SlotOrderConflictError(['b']));
    const { status, json } = await call(BODY);
    expect(status).toBe(409);
    expect(json).toMatchObject({ success: false, unknownIds: ['b'] });
    expect(json.error).toMatch(/no longer in this slot/);
    expect(m.pushJobUpdated).not.toHaveBeenCalled();
  });

  it('500 when the write fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    m.reorderSlotJobs.mockRejectedValue(new Error('deadlock'));
    const { status, json } = await call(BODY);
    expect(status).toBe(500);
    expect(json).toMatchObject({ success: false, error: 'deadlock' });
  });

  it('a failing broadcast never fails the write', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    m.pushJobUpdated.mockImplementation(() => { throw new Error('socket down'); });
    expect((await call(BODY)).status).toBe(200);
  });
});

describe('PATCH /api/detailing/reorder — section form', () => {
  const SECTION = { section: 'WAITLIST', date: '2026-10-13', orderedIds: ['c', 'a', 'b'], movedId: 'c' };

  it('writes the section order across boards, audits as laneRank and broadcasts', async () => {
    const { status, json } = await call(SECTION);
    expect(status).toBe(200);
    expect(json).toEqual({ success: true, data: { date: '2026-10-13', section: 'WAITLIST', order: ['c', 'a', 'b'] }, error: null });
    expect(m.reorderLaneSection).toHaveBeenCalledWith({ pool: true }, { section: 'WAITLIST', date: '2026-10-13', orderedIds: ['c', 'a', 'b'] });
    expect(m.reorderSlotJobs).not.toHaveBeenCalled();
    expect(m.logActionAudit).toHaveBeenCalledWith(CCE, expect.objectContaining({
      recordId: 'c', fieldName: 'laneRank', oldValue: '3', newValue: '1',
      summary: 'Run order in Wait list: position 3 → 1 of 3',
    }));
    expect(m.pushJobUpdated).toHaveBeenCalledWith({ id: 'c' });
  });

  it.each(['READY_RETURN', 'OPEN_RENTAL', 'CLOSE_RENTAL', 'SAFEKEEPING', 'TEST_DRIVE', 'BREAKDOWN'])('accepts %s', async (section) => {
    expect((await call({ ...SECTION, section })).status).toBe(200);
  });

  it('defaults the board date to today (SGT)', async () => {
    const { json } = await call({ section: 'TEST_DRIVE', orderedIds: ['a'] });
    expect(json.data.date).toBe('2026-10-14');
    expect(m.reorderLaneSection).toHaveBeenCalledWith({ pool: true }, expect.objectContaining({ date: '2026-10-14' }));
  });

  it.each([
    ['Cancelled (an archive)', { ...SECTION, section: 'CANCELLED' }, /section must be one of/],
    ['a timed slot as section', { ...SECTION, section: '0930' }, /section must be one of/],
    ['a bad date', { ...SECTION, date: '13/10/2026' }, /YYYY-MM-DD/],
    ['an empty list', { ...SECTION, orderedIds: [], movedId: undefined }, /at least one/],
    ['duplicate ids', { ...SECTION, orderedIds: ['a', 'a'], movedId: 'a' }, /only once/],
    ['a movedId outside the list', { ...SECTION, movedId: 'zz' }, /movedId/],
  ])('400 for %s', async (_label, body, message) => {
    const { status, json } = await call(body);
    expect(status).toBe(400);
    expect(json.error).toMatch(message);
    expect(m.reorderLaneSection).not.toHaveBeenCalled();
  });

  it('allows a long Wait List but still caps it', async () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `j${i}`);
    expect((await call({ ...SECTION, orderedIds: ids(150), movedId: 'j0' })).status).toBe(200);
    expect((await call({ ...SECTION, orderedIds: ids(501), movedId: 'j0' })).status).toBe(400);
  });

  it('403 without a grant, before touching the section', async () => {
    m.canEditField.mockResolvedValue(false);
    expect((await call(SECTION)).status).toBe(403);
    expect(m.reorderLaneSection).not.toHaveBeenCalled();
  });

  it('409 with the unknown ids when a job left the section', async () => {
    m.reorderLaneSection.mockRejectedValue(new LaneOrderConflictError(['b']));
    const { status, json } = await call(SECTION);
    expect(status).toBe(409);
    expect(json).toMatchObject({ success: false, unknownIds: ['b'] });
    expect(json.error).toMatch(/no longer in this section/);
    expect(m.pushJobUpdated).not.toHaveBeenCalled();
  });

  it('503 while the lane_rank column cannot be created', async () => {
    m.reorderLaneSection.mockRejectedValue(new LaneRankUnavailableError());
    const { status, json } = await call(SECTION);
    expect(status).toBe(503);
    expect(json.error).toMatch(/add-lane-rank-columns/);
  });
});
