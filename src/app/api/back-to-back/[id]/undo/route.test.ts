import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

// The transaction itself is covered by src/server/backToBack/undo.test.ts;
// here: the gate, the boundary, refusals passed through, audit after commit.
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
    requireModuleAction: vi.fn(),
    undo: vi.fn(),
    resolveActorName: vi.fn(),
    logActionAudit: vi.fn(),
    autoTag: vi.fn(),
    pushJobUpdated: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/backToBack/undo', () => ({ undoBackToBack: m.undo }));
vi.mock('@/server/detailing/jobActions', () => ({ resolveActorName: m.resolveActorName }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/server/claims/earlyJobTagging', () => ({ autoTagAfterSave: m.autoTag }));
vi.mock('@/server/events', () => ({ pushJobUpdated: m.pushJobUpdated }));

import { POST } from './route';

const USER = { userId: 7, email: 'mei@x.com', role: 'cce', roles: ['cce'], branchId: null };
const ROW = {
  id: 77, sourceJobId: 'job-r', bJobId: 'job-b', customerVehicle: 'SNB1234A', plannedVehicle: 'SKA5678B', actualVehicle: 'SKC9012C',
};

const req = (body: unknown) =>
  new NextRequest('http://localhost/api/back-to-back/77/undo', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const params = (id = '77') => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  m.requireModuleAction.mockReset().mockResolvedValue(USER);
  m.undo.mockReset().mockResolvedValue({
    ok: true, row: ROW, writes: [{ kind: 'LEDGER_ROW_UNDONE', table: 'fc_back_to_back', id: 77 }], bJobBefore: 'IN_PROGRESS', sourceBefore: 'COMPLETED',
  });
  m.resolveActorName.mockReset().mockResolvedValue('Office Mei');
  m.logActionAudit.mockReset().mockResolvedValue(undefined);
  m.autoTag.mockReset().mockResolvedValue(undefined);
  m.pushJobUpdated.mockReset();
});

describe('POST /api/back-to-back/[id]/undo', () => {
  it('undoes with the reason, audits the row and both jobs after commit', async () => {
    const res = await POST(req({ reason: '  Wrong car  ' }), params());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { id: 77, status: 'UNDONE', bJobId: 'job-b', sourceJobId: 'job-r' } });
    expect(m.requireModuleAction).toHaveBeenCalledWith(expect.anything(), 'detailing', 'back-to-back-undo', expect.anything());
    expect(m.undo).toHaveBeenCalledWith({ id: 77, reason: 'Wrong car', actor: { name: 'Office Mei', email: 'mei@x.com' } });
    const entries = m.logActionAudit.mock.calls.map(([, e]) => [e.recordTable, e.recordId, e.newValue]);
    expect(entries).toEqual([
      ['fc_back_to_back', '77', JSON.stringify([{ kind: 'LEDGER_ROW_UNDONE', table: 'fc_back_to_back', id: 77 }])],
      ['fc_detailing_jobs', 'job-b', 'CANCELLED'],
      ['fc_detailing_jobs', 'job-r', 'READY_RETURN'],
    ]);
    expect(m.pushJobUpdated.mock.calls.map(([d]) => d.id)).toEqual(['job-b', 'job-r']);
    expect(m.autoTag).toHaveBeenCalledWith('job-b', { userId: 7, email: 'mei@x.com' });
  });

  it('403 without the back-to-back-undo permission; nothing undone', async () => {
    m.requireModuleAction.mockRejectedValue(new m.AuthError('Insufficient permissions', 403));
    const res = await POST(req({ reason: 'x' }), params());
    expect(res.status).toBe(403);
    expect(m.undo).not.toHaveBeenCalled();
  });

  it('401 when not signed in', async () => {
    m.requireModuleAction.mockRejectedValue(new m.AuthError('Not authenticated', 401));
    expect((await POST(req({ reason: 'x' }), params())).status).toBe(401);
  });

  it.each([
    ['no reason', {}],
    ['blank reason', { reason: '   ' }],
    ['reason too long', { reason: 'x'.repeat(501) }],
  ])('400 for %s', async (_name, body) => {
    const res = await POST(req(body), params());
    expect(res.status).toBe(400);
    expect(m.undo).not.toHaveBeenCalled();
  });

  it('400 for a bad id', async () => {
    expect((await POST(req({ reason: 'x' }), params('abc'))).status).toBe(400);
    expect(m.undo).not.toHaveBeenCalled();
  });

  it('passes a refusal through with its reason; no audit', async () => {
    m.undo.mockResolvedValue({ ok: false, status: 409, code: 'B_JOB_HAS_MORE_VISITS', message: 'The second car’s job has another visit. It can no longer be undone.' });
    const res = await POST(req({ reason: 'x' }), params());
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ success: false, code: 'B_JOB_HAS_MORE_VISITS' });
    expect(m.logActionAudit).not.toHaveBeenCalled();
    expect(m.pushJobUpdated).not.toHaveBeenCalled();
  });

  it('503 when the feature is not set up', async () => {
    m.undo.mockResolvedValue({ ok: false, status: 503, code: 'BACK_TO_BACK_NOT_SET_UP', message: 'Back-To-Back is not set up yet.' });
    expect((await POST(req({ reason: 'x' }), params())).status).toBe(503);
  });

  it('500 when the transaction throws', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.undo.mockRejectedValue(new Error('db down'));
    const res = await POST(req({ reason: 'x' }), params());
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ error: 'Failed to undo the Back-To-Back' });
    spy.mockRestore();
  });
});
