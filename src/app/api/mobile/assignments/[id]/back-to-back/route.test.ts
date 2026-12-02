import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { BACK_TO_BACK_REFUSAL_MESSAGES } from '@/lib/backToBack/scope';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getReadPool: vi.fn(),
  hasBackToBackTable: vi.fn(),
  callerJobAccess: vi.fn(),
  confirmBackToBack: vi.fn(),
  runBackToBackAfterCommit: vi.fn(),
  fullName: vi.fn(),
}));

vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  sql: { VarChar: (n: number) => `VarChar(${n})` },
}));
vi.mock('@/server/backToBack/schema', () => ({ hasBackToBackTable: m.hasBackToBackTable }));
vi.mock('@/server/mobile/jobAssignment', () => ({ callerJobAccess: m.callerJobAccess }));
vi.mock('@/server/backToBack/confirm', async (orig) => ({
  ...(await orig<typeof import('@/server/backToBack/confirm')>()),
  confirmBackToBack: m.confirmBackToBack,
}));
vi.mock('@/server/backToBack/afterConfirm', () => ({ runBackToBackAfterCommit: m.runBackToBackAfterCommit }));

import { POST } from './route';

const REQ = '7b4f3f6e-2a59-4d43-9a63-2f1f8d1f0c11';
const USER = { id: 'mu-1', email: 'Ravi@X.com', fullName: 'Ravi K', role: 'ccr' };
const params = Promise.resolve({ id: 'job-1' });
const body = (over: Record<string, unknown> = {}) => ({
  plate: 'SKC9012C', reason: 'NOT_ON_SITE', remark: 'At lobby', photoUrl: '/uploads/b2b/1.jpg',
  gps: { lat: 1.3521, lng: 103.8198 }, clientRequestId: REQ, ...over,
});
const req = (b: unknown) =>
  new NextRequest('http://localhost/api/mobile/assignments/job-1/back-to-back', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(b),
  });

const CONFIRMED = {
  ok: true, id: 77, bJobId: 'cbjob', actualVehicle: 'SGB2222B', replayed: false,
  writes: [{ kind: 'LEDGER_ROW_INSERTED', table: 'fc_back_to_back', id: 77 }],
  effects: { sourceJobId: 'job-1' },
};

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue(USER);
  m.fullName.mockReturnValue([{ full_name: 'Ravi Kumar' }]);
  m.getReadPool.mockResolvedValue({
    request: () => {
      const r = { input: () => r, query: async () => ({ recordset: m.fullName() }) };
      return r;
    },
  });
  m.hasBackToBackTable.mockResolvedValue(true);
  m.callerJobAccess.mockResolvedValue('OK');
  m.confirmBackToBack.mockResolvedValue(CONFIRMED);
  m.runBackToBackAfterCommit.mockResolvedValue(undefined);
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => errorSpy.mockRestore());

describe('POST /api/mobile/assignments/[id]/back-to-back', () => {
  it('200 with the ledger id and B job, after-commit effects run once', async () => {
    const res = await POST(req(body()), { params });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { id: 77, bJobId: 'cbjob', actualVehicle: 'SGB2222B' } });
    expect(m.confirmBackToBack).toHaveBeenCalledWith({
      jobId: 'job-1',
      caller: { mobileUserId: 'mu-1', email: 'Ravi@X.com', fullName: 'Ravi K', displayName: 'Ravi Kumar' },
      plate: 'SKC9012C', reason: 'NOT_ON_SITE', reasonText: null, remark: 'At lobby',
      photoUrl: '/uploads/b2b/1.jpg', gps: { lat: 1.3521, lng: 103.8198 }, clientRequestId: REQ,
      majorJobClaim: null, numberOfDetail: null,
    });
    expect(m.runBackToBackAfterCommit).toHaveBeenCalledTimes(1);
    expect(m.runBackToBackAfterCommit).toHaveBeenCalledWith(CONFIRMED, expect.objectContaining({ mobileUserId: 'mu-1' }));
  });

  it('falls back to the mobile name, then the email, for History', async () => {
    m.fullName.mockReturnValue([]);
    await POST(req(body()), { params });
    expect(m.confirmBackToBack.mock.calls[0][0].caller.displayName).toBe('Ravi K');
  });

  it('a replay answers 200 with the same ids and does not repeat the after-commit effects', async () => {
    m.confirmBackToBack.mockResolvedValue({ ...CONFIRMED, replayed: true, writes: [], effects: null });
    const res = await POST(req(body()), { params });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { id: 77, bJobId: 'cbjob', actualVehicle: 'SGB2222B' } });
    expect(m.runBackToBackAfterCommit).not.toHaveBeenCalled();
  });

  it('401 without a mobile session', async () => {
    m.getMobileUserFromRequest.mockResolvedValue(null);
    expect((await POST(req(body()), { params })).status).toBe(401);
    expect(m.confirmBackToBack).not.toHaveBeenCalled();
  });

  it.each([
    ['Other without text', body({ reason: 'OTHER' })],
    ['Other with blank text', body({ reason: 'OTHER', reasonText: '   ' })],
    ['a photo URL outside /uploads/', body({ photoUrl: 'https://evil.example/x.jpg' })],
    ['a traversal photo URL', body({ photoUrl: '/uploads/../../etc/passwd' })],
    ['no clientRequestId', body({ clientRequestId: undefined })],
    ['a clientRequestId that is not a uuid', body({ clientRequestId: 'abc' })],
    ['no plate', body({ plate: '' })],
    ['an unknown reason', body({ reason: 'LATE' })],
    ['a remark over 500 characters', body({ remark: 'x'.repeat(501) })],
    ['GPS out of range', body({ gps: { lat: 91, lng: 0 } })],
    ['a major-job claim over 50 characters', body({ majorJobClaim: 'x'.repeat(51) })],
    ['numberOfDetail 0', body({ numberOfDetail: 0 })],
    ['numberOfDetail 100', body({ numberOfDetail: 100 })],
    ['a fractional numberOfDetail', body({ numberOfDetail: 1.5 })],
  ])('400 for %s, nothing confirmed', async (_label, b) => {
    const res = await POST(req(b), { params });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ success: false });
    expect(m.confirmBackToBack).not.toHaveBeenCalled();
  });

  it('passes the major-job claim fields through to the confirm', async () => {
    await POST(req(body({ majorJobClaim: 'TIER_12', numberOfDetail: 2 })), { params });
    expect(m.confirmBackToBack.mock.calls[0][0]).toMatchObject({ majorJobClaim: 'TIER_12', numberOfDetail: 2 });
  });

  it('accepts Other with text', async () => {
    await POST(req(body({ reason: 'OTHER', reasonText: ' Car at wash ' })), { params });
    expect(m.confirmBackToBack.mock.calls[0][0]).toMatchObject({ reason: 'OTHER', reasonText: 'Car at wash' });
  });

  it('503 BACK_TO_BACK_NOT_SET_UP when the table is missing, before job access', async () => {
    m.hasBackToBackTable.mockResolvedValue(false);
    const res = await POST(req(body()), { params });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ success: false, code: 'BACK_TO_BACK_NOT_SET_UP' });
    expect(m.callerJobAccess).not.toHaveBeenCalled();
    expect(m.confirmBackToBack).not.toHaveBeenCalled();
  });

  it('503 too when the confirm finds the table gone', async () => {
    m.confirmBackToBack.mockResolvedValue({ ok: false, status: 503, code: 'BACK_TO_BACK_NOT_SET_UP', message: 'x' });
    const res = await POST(req(body()), { params });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: 'BACK_TO_BACK_NOT_SET_UP' });
  });

  it('404 when the caller is not on the job', async () => {
    m.callerJobAccess.mockResolvedValue('NOT_ASSIGNED');
    expect((await POST(req(body()), { params })).status).toBe(404);
    expect(m.confirmBackToBack).not.toHaveBeenCalled();
  });

  it.each([
    ['RENTAL_JOB', 403],
    ['BREAKDOWN_FORM_JOB', 403],
    ['NOT_RETURN_VISIT', 409],
    ['NOT_READY_RETURN', 409],
  ] as const)('scope refusal %s answers %i with the shared refusal body', async (code, status) => {
    m.confirmBackToBack.mockResolvedValue({ ok: false, status, code, message: BACK_TO_BACK_REFUSAL_MESSAGES[code] });
    const res = await POST(req(body()), { params });
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ success: false, code, error: BACK_TO_BACK_REFUSAL_MESSAGES[code] });
    expect(m.runBackToBackAfterCommit).not.toHaveBeenCalled();
  });

  it('422 NOT_ELIGIBLE when B is not one of the customer’s cars', async () => {
    m.confirmBackToBack.mockResolvedValue({ ok: false, status: 422, code: 'NOT_ELIGIBLE', message: 'Pick one from the list.' });
    const res = await POST(req(body({ plate: 'SZZ9999Z' })), { params });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ success: false, code: 'NOT_ELIGIBLE', error: 'Pick one from the list.' });
  });

  it('500 when the confirm throws (rolled back)', async () => {
    m.confirmBackToBack.mockRejectedValue(new Error('db down'));
    const res = await POST(req(body()), { params });
    expect(res.status).toBe(500);
    expect(m.runBackToBackAfterCommit).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
  });

  it('still 200 when an after-commit effect throws (the confirm is committed)', async () => {
    m.runBackToBackAfterCommit.mockRejectedValue(new Error('socket down'));
    const res = await POST(req(body()), { params });
    expect(res.status).toBe(200);
    expect(errorSpy).toHaveBeenCalled();
  });
});
