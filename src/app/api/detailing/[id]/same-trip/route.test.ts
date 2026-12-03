import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  requireModuleAction: vi.fn(),
  requireModuleView: vi.fn(),
  requirePrincipalAction: vi.fn(),
  hasCol: vi.fn(),
  linkJobs: vi.fn(),
  unlinkJob: vi.fn(),
  loadTrip: vi.fn(),
  loadTripView: vi.fn(),
  assertExists: vi.fn(),
  retro: vi.fn(),
  record: vi.fn(),
  audit: vi.fn(),
  txQuery: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn(),
}));

const { AuthError, SameTripError } = vi.hoisted(() => ({
  AuthError: class AuthError extends Error {
    constructor(message: string, public status: number) { super(message); }
  },
  SameTripError: class SameTripError extends Error {
    constructor(public code: string, message?: string) { super(message ?? code); }
  },
}));

vi.mock('@/lib/auth', () => ({ AuthError }));
vi.mock('@/server/accessControl', () => ({
  requireModuleAction: m.requireModuleAction,
  requireModuleView: m.requireModuleView,
  requirePrincipalAction: m.requirePrincipalAction,
}));
vi.mock('@/lib/db', () => {
  class Transaction {
    begin = async () => undefined;
    commit = m.commit;
    rollback = m.rollback;
    request = () => new Request();
  }
  class Request {
    input() { return this; }
    query = m.txQuery;
  }
  return {
    getPool: async () => ({}),
    getReadPool: async () => ({}),
    sql: { NVarChar: () => 'nv', Transaction, Request },
  };
});
vi.mock('@/server/sameTrip/schema', () => ({ hasSameTripColumn: m.hasCol }));
vi.mock('@/server/sameTrip/store', () => ({
  SameTripError,
  MAX_TRIP_JOBS: 4,
  linkJobs: m.linkJobs,
  unlinkJob: m.unlinkJob,
  loadTrip: m.loadTrip,
}));
vi.mock('@/server/sameTrip/office', () => ({
  loadTripView: m.loadTripView,
  assertJobExists: m.assertExists,
  retroZeroFollowers: m.retro,
  SAME_TRIP_UNLINK_NOTE: 'note',
}));
vi.mock('@/server/detailing/jobActions', () => ({
  ensureJobActionsTable: async () => undefined,
  recordJobAction: m.record,
}));
vi.mock('@/server/audit', () => ({ logActionAudit: m.audit }));

import { GET, POST, DELETE } from './route';

const params = Promise.resolve({ id: 'J1' });
const user = { userId: 5, email: 'cce@gb.com', fullName: 'Cce One' };
const post = (body: unknown) =>
  new NextRequest('http://localhost/api/detailing/J1/same-trip', { method: 'POST', body: JSON.stringify(body) });
const del = (body?: string) =>
  new NextRequest('http://localhost/api/detailing/J1/same-trip', { method: 'DELETE', body });
const trip = {
  tripId: 'trip_1',
  jobs: [
    { id: 'J1', vehicleNumber: 'SAA1A' },
    { id: 'J2', vehicleNumber: 'SBB2B' },
  ],
};

describe('same-trip route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.hasCol.mockResolvedValue(true);
    m.requireModuleAction.mockResolvedValue(user);
    m.requireModuleView.mockResolvedValue(user);
    m.requirePrincipalAction.mockResolvedValue(user);
    m.txQuery.mockResolvedValue({ recordset: [{ result: 0 }] });
    m.commit.mockResolvedValue(undefined);
    m.rollback.mockResolvedValue(undefined);
    m.record.mockResolvedValue(undefined);
    m.audit.mockResolvedValue(undefined);
    m.loadTrip.mockResolvedValue(trip);
    m.loadTripView.mockResolvedValue({ tripId: 'trip_1', canEdit: true, members: [] });
    m.assertExists.mockResolvedValue(undefined);
    m.retro.mockResolvedValue({ amended: 1, needsManualAmend: [] });
    m.linkJobs.mockResolvedValue({ tripId: 'trip_1', jobIds: ['J1', 'J2'] });
  });

  it('POST: 403 without ccr-amend', async () => {
    m.requireModuleAction.mockRejectedValue(new AuthError('Insufficient permissions', 403));
    const res = await POST(post({ otherJobId: 'J2' }), { params });
    expect(res.status).toBe(403);
    expect(m.linkJobs).not.toHaveBeenCalled();
  });

  it('POST: 400 on a bad body', async () => {
    expect((await POST(post({}), { params })).status).toBe(400);
    expect((await POST(post({ otherJobId: 'J2', reason: 'x'.repeat(301) }), { params })).status).toBe(400);
  });

  it('POST: column absent is 409 SAME_TRIP_UNAVAILABLE', async () => {
    m.hasCol.mockResolvedValue(false);
    const res = await POST(post({ otherJobId: 'J2' }), { params });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('SAME_TRIP_UNAVAILABLE');
  });

  it.each([
    ['OTHER_COMPANY', 409, 'Only jobs of the same company can be one trip.'],
    ['CAP', 409, 'A trip can hold up to 4 jobs.'],
    ['CANCELLED', 409, undefined],
    ['SELF', 409, undefined],
    ['NOT_FOUND', 404, undefined],
  ])('POST: %s maps to %i', async (code, status, message) => {
    m.loadTrip.mockResolvedValueOnce(null);
    m.linkJobs.mockRejectedValue(new SameTripError(code));
    const res = await POST(post({ otherJobId: 'J2' }), { params });
    expect(res.status).toBe(status);
    const body = await res.json();
    expect(body.code).toBe(code);
    if (message) expect(body.error).toBe(message);
    expect(m.rollback).toHaveBeenCalled();
    expect(m.record).not.toHaveBeenCalled();
  });

  it('POST: links, writes History on both jobs, audits, runs retro', async () => {
    m.loadTrip.mockResolvedValueOnce(null);
    const res = await POST(post({ otherJobId: 'J2', reason: 'same customer' }), { params });
    expect(res.status).toBe(200);
    // one global applock, taken before the link
    expect(m.txQuery.mock.calls[0][0]).toContain('sp_getapplock');
    expect(m.txQuery.mock.invocationCallOrder[0]).toBeLessThan(m.linkJobs.mock.invocationCallOrder[0]);
    expect(m.commit).toHaveBeenCalled();
    const calls = m.record.mock.calls.map((c) => c[0]);
    expect(calls.map((c) => c.jobId).sort()).toEqual(['J1', 'J2']);
    expect(calls.every((c) => c.action === 'SAME_TRIP_LINKED')).toBe(true);
    expect(calls[0].reason).toContain('SBB2B');
    expect(calls[0].reason).toContain('same customer');
    expect(m.audit).toHaveBeenCalledTimes(1);
    expect(m.retro).toHaveBeenCalledTimes(1);
    const body = await res.json();
    expect(body.data.retro).toEqual({ amended: 1, needsManualAmend: [] });
    expect(body.data.trip.tripId).toBe('trip_1');
  });

  it('DELETE: unlink of a 2-member trip clears both, notes amendments stay', async () => {
    m.unlinkJob.mockResolvedValue({ cleared: ['J1', 'J2'] });
    const res = await DELETE(del(), { params });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ unlinked: ['J1', 'J2'], note: 'note' });
    expect(m.record).toHaveBeenCalledTimes(2);
    expect(m.record.mock.calls[0][0].action).toBe('SAME_TRIP_UNLINKED');
    expect(m.audit).toHaveBeenCalledTimes(1);
  });

  it('DELETE: tolerates an empty body, rejects bad JSON, 403 without permission', async () => {
    m.unlinkJob.mockResolvedValue({ cleared: [] });
    expect((await DELETE(del(''), { params })).status).toBe(200);
    expect((await DELETE(del('{bad'), { params })).status).toBe(400);
    m.requireModuleAction.mockRejectedValue(new AuthError('Insufficient permissions', 403));
    expect((await DELETE(del(), { params })).status).toBe(403);
  });

  it('GET: read-only viewers see the trip with canEdit false', async () => {
    m.requirePrincipalAction.mockRejectedValue(new AuthError('Insufficient permissions', 403));
    const res = await GET(new NextRequest('http://localhost/x'), { params });
    expect(res.status).toBe(200);
    expect(m.loadTripView).toHaveBeenCalledWith(expect.anything(), 'J1', false);
  });

  it('GET: column absent is 409, no view permission is 403', async () => {
    m.hasCol.mockResolvedValue(false);
    const res = await GET(new NextRequest('http://localhost/x'), { params });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('SAME_TRIP_UNAVAILABLE');
    m.requireModuleView.mockRejectedValue(new AuthError('Insufficient permissions', 403));
    expect((await GET(new NextRequest('http://localhost/x'), { params })).status).toBe(403);
  });

  it('POST: jobs already in the same trip write nothing, no History or audit, but re-run the retro', async () => {
    const res = await POST(post({ otherJobId: 'J2' }), { params });
    expect(res.status).toBe(200);
    expect(m.linkJobs).not.toHaveBeenCalled();
    expect(m.record).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
    // A relink is the office's one-click re-sweep: the retro is idempotent.
    expect(m.retro).toHaveBeenCalledTimes(1);
    expect(m.retro).toHaveBeenCalledWith(
      expect.anything(),
      [{ jobId: 'J1', vehicleNumber: 'SAA1A' }, { jobId: 'J2', vehicleNumber: 'SBB2B' }],
      user,
    );
    expect((await res.json()).data.retro).toEqual({ amended: 1, needsManualAmend: [] });
  });

  it('POST: a no-op relink whose retro throws still answers 200 with retro.error', async () => {
    m.retro.mockRejectedValue(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = await POST(post({ otherJobId: 'J2' }), { params });
    expect(res.status).toBe(200);
    expect((await res.json()).data.retro.error).toBe(true);
    expect(m.record).not.toHaveBeenCalled();
  });

  it('POST: linking a job to itself is 409 SELF even when it is already linked', async () => {
    const res = await POST(new NextRequest('http://localhost/api/detailing/J1/same-trip', {
      method: 'POST', body: JSON.stringify({ otherJobId: 'J1' }),
    }), { params });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('SELF');
    expect(m.linkJobs).not.toHaveBeenCalled();
    expect(m.retro).not.toHaveBeenCalled();
    expect(m.record).not.toHaveBeenCalled();
  });

  it('POST: a failure after commit still answers 200 with retro.error', async () => {
    m.loadTrip.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('db hiccup'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = await POST(post({ otherJobId: 'J2' }), { params });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.retro.error).toBe(true);
    expect(m.commit).toHaveBeenCalled();
  });

  it('POST: a retro that throws never fails the committed link', async () => {
    m.loadTrip.mockResolvedValueOnce(null);
    m.retro.mockRejectedValue(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = await POST(post({ otherJobId: 'J2' }), { params });
    expect(res.status).toBe(200);
    expect((await res.json()).data.retro.error).toBe(true);
  });

  it('POST: BUSY when the global lock times out', async () => {
    m.txQuery.mockResolvedValue({ recordset: [{ result: -1 }] });
    const res = await POST(post({ otherJobId: 'J2' }), { params });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('BUSY');
    expect(m.linkJobs).not.toHaveBeenCalled();
  });

  it('DELETE and GET: unknown job is 404', async () => {
    m.assertExists.mockRejectedValue(new SameTripError('NOT_FOUND'));
    expect((await DELETE(del(), { params })).status).toBe(404);
    m.loadTripView.mockRejectedValue(new SameTripError('NOT_FOUND'));
    expect((await GET(new NextRequest('http://localhost/x'), { params })).status).toBe(404);
  });
});
