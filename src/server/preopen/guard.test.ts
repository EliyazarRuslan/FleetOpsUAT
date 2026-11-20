import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  calls: [] as { sql: string; inputs: Record<string, unknown> }[],
  hasSchema: vi.fn(),
  requirePrincipalAction: vi.fn(),
  recordPreopenEvent: vi.fn(),
  getReadPool: vi.fn(),
  getPool: vi.fn(),
  getEnumSetting: vi.fn(),
  verifyHandoverJob: vi.fn(),
  resolveHandoffDetailingJob: vi.fn(),
  inTx: vi.fn(),
}));

const pool = {
  request: () => {
    const inputs: Record<string, unknown> = {};
    const r = {
      input(name: string, _t: unknown, v: unknown) { inputs[name] = v; return r; },
      query: async (q: string) => {
        m.calls.push({ sql: q, inputs });
        return { recordset: q.includes('rental_events') ? m.rows : [] };
      },
    };
    return r;
  },
};

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', Int: 'Int' },
}));
vi.mock('./schema', () => ({ hasPreopenQcSchema: m.hasSchema }));
vi.mock('./events', () => ({ recordPreopenEvent: m.recordPreopenEvent }));
vi.mock('./txn', () => ({ inPreopenTransaction: m.inTx }));
vi.mock('./handoverJob', () => ({
  verifyHandoverJob: m.verifyHandoverJob, resolveHandoffDetailingJob: m.resolveHandoffDetailingJob,
}));
vi.mock('@/server/accessControl', () => ({ requirePrincipalAction: m.requirePrincipalAction }));
vi.mock('@/server/appSettings', () => ({ getEnumSetting: m.getEnumSetting }));
vi.mock('@/lib/auth', () => ({ AuthError: class AuthError extends Error { constructor(msg: string, public status = 403) { super(msg); } } }));

import { AuthError } from '@/lib/auth';
import {
  PREOPEN_CLEAR, guardMobilePreOpen, guardPreOpen, preOpenResponseExtra, preOpenStatus, recordPreOpenOverride,
  recordPreOpenWarning,
} from './guard';

const USER = { userId: 7, email: 'mgr@x', role: 'manager', roles: ['manager'], branchId: null } as never;
const CHECK = '6f1c1d1e-0000-4000-8000-000000000001';
const row = (over: Record<string, unknown> = {}) => ({
  id: CHECK, ref: 'POC-2026-00012', status: 'QC_PASSED', consumed_at: null, lapsed_at: null, consumed_ref: null,
  used_since_pass: 0, ...over,
});
const IN_PREP = row({ status: 'IN_PREP' });
const REASON = 'Customer cannot wait, QC tomorrow';
const stateQueries = () => m.calls.filter((c) => c.sql.includes('fc_preopen_checks'));

beforeEach(() => {
  vi.clearAllMocks();
  m.rows = [];
  m.calls.length = 0;
  m.getReadPool.mockResolvedValue(pool);
  m.getPool.mockResolvedValue(pool);
  m.hasSchema.mockResolvedValue(true);
  m.requirePrincipalAction.mockResolvedValue(USER);
  m.recordPreopenEvent.mockResolvedValue(undefined);
  m.getEnumSetting.mockResolvedValue('warn');
  m.verifyHandoverJob.mockResolvedValue(null);
  m.resolveHandoffDetailingJob.mockResolvedValue(null);
  m.inTx.mockImplementation((work: (exec: () => unknown) => Promise<unknown>) => work(() => pool.request()));
  vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
});
afterEach(() => vi.unstubAllEnvs());

describe('guardPreOpen: off and clear paths', () => {
  it('flag off: CLEAR, no reads, no settings, override ignored, no response keys', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    m.rows = [IN_PREP];
    const g = await guardPreOpen(USER, 'SBA1234A', { reason: 'x' }, { jobId: 'job-1' });
    expect(g).toBe(PREOPEN_CLEAR);
    expect(g).toEqual({ ok: true, state: null, mode: null, override: null, handoverRef: null });
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.getPool).not.toHaveBeenCalled();
    expect(m.hasSchema).not.toHaveBeenCalled();
    expect(m.getEnumSetting).not.toHaveBeenCalled();
    expect(m.verifyHandoverJob).not.toHaveBeenCalled();
    expect(m.resolveHandoffDetailingJob).not.toHaveBeenCalled();
    expect(preOpenResponseExtra(g)).toEqual({});
  });

  it('flag off (mobile): CLEAR with no reads', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    expect(await guardMobilePreOpen('SBA1234A')).toBe(PREOPEN_CLEAR);
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('schema missing: CLEAR with no state query', async () => {
    m.hasSchema.mockResolvedValue(false);
    m.rows = [IN_PREP];
    expect(await guardPreOpen(USER, 'SBA1234A', undefined)).toBe(PREOPEN_CLEAR);
    expect(m.calls).toHaveLength(0);
    expect(m.getEnumSetting).not.toHaveBeenCalled();
  });

  it('a blank or null plate: CLEAR with no reads', async () => {
    expect(await guardPreOpen(USER, null, undefined)).toBe(PREOPEN_CLEAR);
    expect(await guardPreOpen(USER, '  -  ', undefined)).toBe(PREOPEN_CLEAR);
    expect(await guardMobilePreOpen(null)).toBe(PREOPEN_CLEAR);
    expect(m.getReadPool).not.toHaveBeenCalled();
  });
});

describe('guardPreOpen: state query', () => {
  it('normalises the plate and reads the latest check by submitted_at DESC on the read pool', async () => {
    m.rows = [row()];
    await guardPreOpen(USER, ' sba 1234-a ', undefined);
    const q = stateQueries();
    expect(q).toHaveLength(1);
    expect(q[0].inputs.plate).toBe('SBA1234A');
    expect(q[0].sql).toMatch(/SELECT TOP 1/);
    expect(q[0].sql).toContain('WHERE p.vehicle_number = @plate');
    expect(q[0].sql).toMatch(/ORDER BY p\.submitted_at DESC/);
    expect(m.getPool).not.toHaveBeenCalled();
  });

  it('usedSincePass: EXISTS over rental_events joined to vehicles, plate matched on either side', async () => {
    m.rows = [row()];
    await guardPreOpen(USER, 'SBA1234A', undefined);
    const { sql } = stateQueries()[0];
    expect(sql).toContain('EXISTS');
    expect(sql).toContain('FROM rental_events re');
    expect(sql).toContain('LEFT JOIN vehicles v ON v.id = re.asset_id');
    expect(sql).toContain("UPPER(REPLACE(REPLACE(COALESCE(v.vehicle_number, re.asset_id),' ',''),'-','')) = @plate");
    expect(sql).toContain('re.created_at > p.qc_signed_at');
    expect(sql).not.toContain('@jobId');
  });

  it('owner decision Q1: every physical handover or return after the sign-off counts (not TEST_DRIVE)', async () => {
    m.rows = [row()];
    await guardPreOpen(USER, 'SBA1234A', undefined);
    const { sql } = stateQueries()[0];
    expect(sql).toContain("re.event_type IN ('CHECK_OUT','EXCHANGE_OUT','CHECK_IN','EXCHANGE_IN','PICKUP')");
    expect(sql).not.toContain('TEST_DRIVE');
  });

  it('a hand-out after the inspection also makes a pass stale, even one signed after it', async () => {
    m.rows = [row()];
    await guardPreOpen(USER, 'SBA1234A', undefined);
    const { sql } = stateQueries()[0];
    expect(sql).toContain(
      "(re.created_at > p.qc_signed_at OR (re.event_type IN ('CHECK_OUT','EXCHANGE_OUT') AND re.created_at > ins.inspected_at))",
    );
  });

  it('the inspection time is the phone capture time, not submitted_at (the server time the generate synced)', async () => {
    m.rows = [row()];
    await guardPreOpen(USER, 'SBA1234A', undefined);
    const { sql } = stateQueries()[0];
    // A plain read of the bodywork condition (no lock hint; read pool, outside any transaction).
    expect(sql).toContain('LEFT JOIN fc_vehicle_conditions vc ON vc.id = p.condition_id');
    expect(sql).not.toMatch(/fc_vehicle_conditions vc WITH/);
    // Never later than submitted_at (a fast phone clock), never more than 2 days before it (a broken one).
    expect(sql).toContain('WHEN vc.captured_at IS NULL OR vc.captured_at >= p.submitted_at THEN p.submitted_at');
    expect(sql).toContain('WHEN vc.captured_at < DATEADD(DAY, -2, p.submitted_at) THEN DATEADD(DAY, -2, p.submitted_at)');
    expect(sql).toContain('ELSE vc.captured_at END');
    expect(sql).not.toMatch(/re\.created_at > p\.submitted_at/);
  });

  it('a verified job: the usedSincePass scan skips that job\'s own rental events', async () => {
    m.verifyHandoverJob.mockResolvedValue('job-1');
    m.rows = [row()];
    await guardPreOpen(USER, 'SBA1234A', undefined, { jobId: 'job-1' });
    const q = stateQueries()[0];
    expect(m.verifyHandoverJob).toHaveBeenCalledWith('job-1', 'SBA1234A', null);
    expect(q.sql).toContain(
      "(re.booking_id IS NULL OR re.booking_id <> @jobId OR re.event_type NOT IN ('CHECK_OUT','EXCHANGE_OUT'))",
    );
    expect(q.inputs.jobId).toBe('job-1');
  });

  it('a verified job never hides a return: only its own CHECK_OUT / EXCHANGE_OUT are skipped', async () => {
    m.verifyHandoverJob.mockResolvedValue('job-1');
    m.rows = [row()];
    await guardPreOpen(USER, 'SBA1234A', undefined, { jobId: 'job-1' });
    const { sql } = stateQueries()[0];
    expect(sql).not.toContain('(re.booking_id IS NULL OR re.booking_id <> @jobId)');
    expect(sql).not.toMatch(/NOT IN \([^)]*CHECK_IN/);
  });

  it('a verified job reads returned_since_consume: a CHECK_IN / EXCHANGE_IN / PICKUP after consumed_at', async () => {
    m.verifyHandoverJob.mockResolvedValue('job-1');
    m.rows = [row()];
    await guardPreOpen(USER, 'SBA1234A', undefined, { jobId: 'job-1' });
    const { sql } = stateQueries()[0];
    expect(sql).toContain("p.status = 'CONSUMED' AND p.consumed_at IS NOT NULL");
    expect(sql).toContain("re.event_type IN ('CHECK_IN','EXCHANGE_IN','PICKUP')");
    expect(sql).toContain('re.created_at > p.consumed_at');
    expect(sql).toContain('AS returned_since_consume');
  });

  it('no job key: the state query is unchanged (no returned_since_consume)', async () => {
    m.rows = [row()];
    await guardPreOpen(USER, 'SBA1234A', undefined);
    expect(stateQueries()[0].sql).not.toContain('returned_since_consume');
  });

  it('stale job key: consumed by job:<id>, then the plate came back → USED, not SAME_HANDOVER', async () => {
    m.getEnumSetting.mockResolvedValue('block');
    m.verifyHandoverJob.mockResolvedValue('job-1');
    m.rows = [row({ status: 'CONSUMED', consumed_at: new Date(), consumed_ref: 'job:job-1', returned_since_consume: 1 })];
    const g = await guardPreOpen(USER, 'SBA1234A', undefined, { jobId: 'job-1' });
    if (g.ok) throw new Error('expected a block');
    expect(g.response.status).toBe(409);
    expect(await g.response.json()).toMatchObject({ kind: 'USED', code: 'PREOPEN_REQUIRED' });
  });

  it('VALID: clear without reading the settings', async () => {
    m.rows = [row()];
    const g = await guardPreOpen(USER, 'SBA1234A', undefined);
    expect(g).toEqual({
      ok: true,
      state: { plate: 'SBA1234A', kind: 'VALID', checkId: CHECK, ref: 'POC-2026-00012', status: 'QC_PASSED' },
      mode: null, override: null, handoverRef: null,
    });
    expect(m.getEnumSetting).not.toHaveBeenCalled();
    expect(preOpenResponseExtra(g)).toEqual({});
  });

  it('QC_PASSED but used since the pass: not clear (defence in depth)', async () => {
    m.rows = [row({ used_since_pass: 1 })];
    const g = await guardPreOpen(USER, 'SBA1234A', undefined);
    expect(g).toMatchObject({ ok: true, state: { kind: 'USED' }, mode: 'warn' });
  });

  it('SAME_HANDOVER: a check consumed by the same verified job is clear, and the job ref is the handover ref', async () => {
    m.verifyHandoverJob.mockResolvedValue('job-1');
    m.rows = [row({ status: 'CONSUMED', consumed_at: new Date(), consumed_ref: 'job:job-1' })];
    const g = await guardPreOpen(USER, 'SBA1234A', undefined, { jobId: 'job-1' });
    expect(g).toMatchObject({ ok: true, state: { kind: 'SAME_HANDOVER' }, mode: null, handoverRef: 'job:job-1' });
    expect(m.getEnumSetting).not.toHaveBeenCalled();
  });

  it('an unverified job id is ignored: no job clause, no handover ref, a consumed check reads USED', async () => {
    m.rows = [row({ status: 'CONSUMED', consumed_at: new Date(), consumed_ref: 'job:job-1' })];
    const g = await guardPreOpen(USER, 'SBA1234A', undefined, { jobId: 'job-1' });
    expect(stateQueries()[0].sql).not.toContain('@jobId');
    expect(g).toMatchObject({ ok: true, state: { kind: 'USED' }, handoverRef: null });
  });

  it('a web handoff id is resolved to its Command Center job before verifying', async () => {
    m.resolveHandoffDetailingJob.mockResolvedValue('cdet9');
    m.verifyHandoverJob.mockResolvedValue('cdet9');
    m.rows = [row({ status: 'CONSUMED', consumed_at: new Date(), consumed_ref: 'job:cdet9' })];
    const g = await guardPreOpen(USER, 'SBA1234A', undefined, { handoffJobId: 'jab12' });
    expect(m.resolveHandoffDetailingJob).toHaveBeenCalledWith('jab12', 'SBA1234A');
    expect(m.verifyHandoverJob).toHaveBeenCalledWith('cdet9', 'SBA1234A', null);
    expect(g).toMatchObject({ ok: true, state: { kind: 'SAME_HANDOVER' }, handoverRef: 'job:cdet9' });
  });

  it('schema missing: a web handoff id is never resolved', async () => {
    m.hasSchema.mockResolvedValue(false);
    await guardPreOpen(USER, 'SBA1234A', undefined, { handoffJobId: 'jab12' });
    expect(m.resolveHandoffDetailingJob).not.toHaveBeenCalled();
  });

  it('a verified job with a valid check carries handoverRef job:<id>', async () => {
    m.verifyHandoverJob.mockResolvedValue('job-1');
    m.rows = [row()];
    expect(await guardPreOpen(USER, 'SBA1234A', undefined, { jobId: 'job-1' })).toMatchObject({ handoverRef: 'job:job-1' });
  });
});

describe('guardPreOpen: warn mode', () => {
  it('not valid: proceeds with the state and mode warn, settings read once', async () => {
    m.rows = [IN_PREP];
    const g = await guardPreOpen(USER, 'SBA1234A', undefined);
    expect(g).toEqual({
      ok: true,
      state: { plate: 'SBA1234A', kind: 'NOT_PASSED', checkId: CHECK, ref: 'POC-2026-00012', status: 'IN_PREP' },
      mode: 'warn', override: null, handoverRef: null,
    });
    expect(m.getEnumSetting).toHaveBeenCalledWith('preopen.enforcement');
    expect(preOpenResponseExtra(g)).toEqual({ preOpenWarning: g.ok ? g.state : null });
    expect(m.requirePrincipalAction).not.toHaveBeenCalled();
  });

  it('no check at all: MISSING, warn', async () => {
    const g = await guardPreOpen(USER, 'SBA1234A', undefined);
    expect(g).toMatchObject({ ok: true, state: { kind: 'MISSING', checkId: null }, mode: 'warn' });
  });

  it('an override in warn mode is not needed and not carried', async () => {
    m.rows = [IN_PREP];
    expect(await guardPreOpen(USER, 'SBA1234A', { reason: REASON })).toMatchObject({ ok: true, mode: 'warn', override: null });
  });
});

describe('guardPreOpen: block mode', () => {
  beforeEach(() => m.getEnumSetting.mockResolvedValue('block'));

  it('no override: 409 PREOPEN_REQUIRED with the state and whether the caller may override', async () => {
    m.rows = [IN_PREP];
    const g = await guardPreOpen(USER, 'SBA1234A', undefined);
    if (g.ok) throw new Error('expected a block');
    expect(g.response.status).toBe(409);
    expect(await g.response.json()).toEqual({
      success: false,
      error: 'SBA1234A pre-open POC-2026-00012 is In prep — not QC-passed. Finish the pre-open QC or ask a manager to override.',
      code: 'PREOPEN_REQUIRED', plate: 'SBA1234A', checkId: CHECK, ref: 'POC-2026-00012', status: 'IN_PREP',
      kind: 'NOT_PASSED', canOverride: true,
    });
  });

  it('checks preopen:override on the pre-open module with the manager legacy fallback', async () => {
    m.rows = [IN_PREP];
    await guardPreOpen(USER, 'SBA1234A', undefined);
    expect(m.requirePrincipalAction).toHaveBeenCalledWith(USER, 'pre-open', 'preopen:override', { legacyRoles: ['super_admin', 'manager'] });
  });

  it('caller without preopen:override: canOverride false on the 409, 403 OVERRIDE_DENIED when they try', async () => {
    m.rows = [IN_PREP];
    m.requirePrincipalAction.mockRejectedValue(new AuthError('Insufficient permissions', 403));
    const g = await guardPreOpen(USER, 'SBA1234A', undefined);
    if (g.ok) throw new Error('expected a block');
    expect((await g.response.json()).canOverride).toBe(false);
    const tried = await guardPreOpen(USER, 'SBA1234A', { reason: REASON });
    if (tried.ok) throw new Error('expected a block');
    expect(tried.response.status).toBe(403);
    expect((await tried.response.json()).code).toBe('OVERRIDE_DENIED');
  });

  it('a non-auth permission failure propagates', async () => {
    m.rows = [IN_PREP];
    m.requirePrincipalAction.mockRejectedValue(new Error('db down'));
    await expect(guardPreOpen(USER, 'SBA1234A', undefined)).rejects.toThrow('db down');
  });

  it('a short reason: 400 INVALID_OVERRIDE', async () => {
    m.rows = [IN_PREP];
    const g = await guardPreOpen(USER, 'SBA1234A', { reason: '   short   ' });
    if (g.ok) throw new Error('expected 400');
    expect(g.response.status).toBe(400);
    expect(await g.response.json()).toMatchObject({ code: 'INVALID_OVERRIDE', error: 'Give a reason of at least 10 characters' });
  });

  it('extra keys in the override: 400', async () => {
    m.rows = [IN_PREP];
    const g = await guardPreOpen(USER, 'SBA1234A', { reason: REASON, holds: [] });
    if (g.ok) throw new Error('expected 400');
    expect(g.response.status).toBe(400);
  });

  it('a valid override: proceeds with the trimmed reason', async () => {
    m.rows = [IN_PREP];
    const g = await guardPreOpen(USER, 'SBA1234A', { reason: `  ${REASON}  ` });
    expect(g).toMatchObject({ ok: true, state: { kind: 'NOT_PASSED' }, mode: 'block', override: { reason: REASON } });
    expect(preOpenResponseExtra(g)).toEqual({});
  });
});

describe('guardMobilePreOpen (no override on the phone)', () => {
  it('warn: passes with the state', async () => {
    m.rows = [IN_PREP];
    expect(await guardMobilePreOpen('SBA1234A')).toMatchObject({ ok: true, mode: 'warn', override: null });
  });

  it('valid: clear', async () => {
    m.rows = [row()];
    expect(await guardMobilePreOpen('SBA1234A')).toMatchObject({ ok: true, mode: null, state: { kind: 'VALID' } });
  });

  it('block: 409 "ask the office", never overridable, no permission lookup', async () => {
    m.getEnumSetting.mockResolvedValue('block');
    m.rows = [IN_PREP];
    const g = await guardMobilePreOpen('sba1234a');
    if (g.ok) throw new Error('expected a block');
    expect(g.response.status).toBe(409);
    expect(await g.response.json()).toEqual({
      success: false,
      error: 'Ask the office to finish the pre-open QC for SBA1234A before handing it over.',
      code: 'PREOPEN_REQUIRED', plate: 'SBA1234A', checkId: CHECK, ref: 'POC-2026-00012', status: 'IN_PREP',
      kind: 'NOT_PASSED', canOverride: false,
    });
    expect(m.requirePrincipalAction).not.toHaveBeenCalled();
  });

  it('honours a verified job id', async () => {
    m.verifyHandoverJob.mockResolvedValue('job-1');
    m.rows = [row({ status: 'CONSUMED', consumed_at: new Date(), consumed_ref: 'job:job-1' })];
    expect(await guardMobilePreOpen('SBA1234A', { jobId: 'job-1' })).toMatchObject({
      ok: true, state: { kind: 'SAME_HANDOVER' }, handoverRef: 'job:job-1',
    });
  });

  it('passes the caller to the job check, so only an assigned CCR keys the handover', async () => {
    const assignee = { fullName: 'Ali', email: 'ali@x' };
    m.rows = [row()];
    await guardMobilePreOpen('SBA1234A', { jobId: 'job-1', assignee });
    expect(m.verifyHandoverJob).toHaveBeenCalledWith('job-1', 'SBA1234A', assignee);
  });

  it('BLOCK: a stale job key after a return → 409 ask the office (no SAME_HANDOVER bypass)', async () => {
    m.getEnumSetting.mockResolvedValue('block');
    m.verifyHandoverJob.mockResolvedValue('job-1');
    m.rows = [row({ status: 'CONSUMED', consumed_at: new Date(), consumed_ref: 'job:job-1', returned_since_consume: 1 })];
    const g = await guardMobilePreOpen('SBA1234A', { jobId: 'job-1' });
    if (g.ok) throw new Error('expected a block');
    expect(g.response.status).toBe(409);
    expect(await g.response.json()).toMatchObject({ kind: 'USED', canOverride: false });
  });
});

describe('recordPreOpenOverride', () => {
  beforeEach(() => m.getEnumSetting.mockResolvedValue('block'));

  it('writes one OVERRIDE event in a pre-open transaction, after locking the check row', async () => {
    m.rows = [IN_PREP];
    const g = await guardPreOpen(USER, 'SBA1234A', { reason: REASON });
    m.calls.length = 0;
    expect(await recordPreOpenOverride(g, USER, { where: 'Rental check-out', ref: 'event 42' })).toBeNull();
    expect(m.inTx).toHaveBeenCalledTimes(1);
    expect(m.calls[0].sql).toMatch(/FROM fc_preopen_checks WITH \(UPDLOCK, HOLDLOCK\)/);
    expect(m.calls[0].inputs.id).toBe(CHECK);
    expect(m.recordPreopenEvent).toHaveBeenCalledTimes(1);
    const [, event, actor] = m.recordPreopenEvent.mock.calls[0];
    expect(event).toEqual({
      checkId: CHECK, plate: 'SBA1234A', kind: 'OVERRIDE', from: 'IN_PREP',
      to: 'Rental check-out · event 42 · SBA1234A', note: `${REASON} (by mgr@x)`,
    });
    expect(actor).toEqual({ userId: 7 });
  });

  it('no check (MISSING): a plate-only event, from MISSING, no lock', async () => {
    const g = await guardPreOpen(USER, 'SBA1234A', { reason: REASON });
    m.calls.length = 0;
    expect(await recordPreOpenOverride(g, USER, { where: 'Add job' })).toBeNull();
    expect(m.calls).toHaveLength(0);
    const [, event] = m.recordPreopenEvent.mock.calls[0];
    expect(event).toMatchObject({ checkId: null, from: 'MISSING', to: 'Add job · SBA1234A' });
  });

  it('no override (clear, warn, flag off): writes nothing', async () => {
    m.getEnumSetting.mockResolvedValue('warn');
    m.rows = [IN_PREP];
    const g = await guardPreOpen(USER, 'SBA1234A', undefined);
    expect(await recordPreOpenOverride(g, USER, { where: 'x' })).toBeNull();
    expect(await recordPreOpenOverride(PREOPEN_CLEAR, USER, { where: 'x' })).toBeNull();
    expect(m.inTx).not.toHaveBeenCalled();
    expect(m.recordPreopenEvent).not.toHaveBeenCalled();
  });

  it('a failed audit write: 503 OVERRIDE_AUDIT_FAILED for the caller to return before booking', async () => {
    m.rows = [IN_PREP];
    m.recordPreopenEvent.mockRejectedValue(new Error('db down'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const g = await guardPreOpen(USER, 'SBA1234A', { reason: REASON });
    const res = await recordPreOpenOverride(g, USER, { where: 'x' });
    expect(res?.status).toBe(503);
    expect(await res?.json()).toEqual({
      success: false, code: 'OVERRIDE_AUDIT_FAILED', error: 'The override could not be recorded, so nothing was booked. Try again.',
    });
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('[preopen]'), expect.any(Error));
    spy.mockRestore();
  });
});

describe('recordPreOpenWarning', () => {
  it('warn mode: writes one WARN event with the state and where', async () => {
    m.rows = [IN_PREP];
    const g = await guardPreOpen(USER, 'SBA1234A', undefined);
    await recordPreOpenWarning(g, { userId: 7 }, { where: 'Rental check-out', ref: 'event 42' });
    expect(m.recordPreopenEvent).toHaveBeenCalledTimes(1);
    const [, event, actor] = m.recordPreopenEvent.mock.calls[0];
    expect(event).toMatchObject({
      checkId: CHECK, plate: 'SBA1234A', kind: 'WARN', from: 'IN_PREP', to: 'Rental check-out · event 42 · SBA1234A',
    });
    expect(actor).toEqual({ userId: 7 });
  });

  it('a mobile actor is recorded as such', async () => {
    m.rows = [IN_PREP];
    const g = await guardMobilePreOpen('SBA1234A');
    await recordPreOpenWarning(g, { mobileUserId: 'mu-1' }, { where: 'Mobile hand-out' });
    expect(m.recordPreopenEvent.mock.calls[0][2]).toEqual({ mobileUserId: 'mu-1' });
  });

  it('not warn mode: writes nothing', async () => {
    m.rows = [row()];
    const g = await guardPreOpen(USER, 'SBA1234A', undefined);
    await recordPreOpenWarning(g, { userId: 7 }, { where: 'x' });
    await recordPreOpenWarning(PREOPEN_CLEAR, { userId: 7 }, { where: 'x' });
    expect(m.recordPreopenEvent).not.toHaveBeenCalled();
  });

  it('best-effort: a failure is logged, never thrown', async () => {
    m.rows = [IN_PREP];
    m.recordPreopenEvent.mockRejectedValue(new Error('db down'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const g = await guardPreOpen(USER, 'SBA1234A', undefined);
    await expect(recordPreOpenWarning(g, { userId: 7 }, { where: 'x' })).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('[preopen]'), expect.any(Error));
    spy.mockRestore();
  });
});

describe('preOpenStatus (UI hint)', () => {
  it('flag off: null with no reads', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    expect(await preOpenStatus('SBA1234A')).toBeNull();
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.getEnumSetting).not.toHaveBeenCalled();
  });

  it('schema missing: null with no state query', async () => {
    m.hasSchema.mockResolvedValue(false);
    expect(await preOpenStatus('SBA1234A')).toBeNull();
    expect(stateQueries()).toHaveLength(0);
  });

  it('a clear state carries mode null and never reads the setting; no job key is honoured', async () => {
    m.rows = [row()];
    expect(await preOpenStatus('sba 1234a')).toEqual({
      plate: 'SBA1234A', kind: 'VALID', checkId: CHECK, ref: 'POC-2026-00012', status: 'QC_PASSED', mode: null,
    });
    expect(m.getEnumSetting).not.toHaveBeenCalled();
    expect(m.verifyHandoverJob).toHaveBeenCalledWith(undefined, 'SBA1234A', null);
    expect(stateQueries()[0].sql).not.toContain('@jobId');
  });

  it('with the job the hint sits on: a check that job already consumed reads as the same hand-over, not used', async () => {
    m.resolveHandoffDetailingJob.mockResolvedValue('cdet9');
    m.verifyHandoverJob.mockResolvedValue('cdet9');
    m.rows = [row({ status: 'CONSUMED', consumed_at: new Date(), consumed_ref: 'job:cdet9' })];
    expect(await preOpenStatus('SBA1234A', 'jab12')).toMatchObject({ kind: 'SAME_HANDOVER', mode: null });
    expect(m.resolveHandoffDetailingJob).toHaveBeenCalledWith('jab12', 'SBA1234A');
    expect(m.getEnumSetting).not.toHaveBeenCalled();
  });

  it('a job that does not verify for the plate counts for nothing: the consumed check reads used', async () => {
    m.resolveHandoffDetailingJob.mockResolvedValue(null);
    m.rows = [row({ status: 'CONSUMED', consumed_at: new Date(), consumed_ref: 'job:cdet9' })];
    expect(await preOpenStatus('SBA1234A', 'someone-elses')).toMatchObject({ kind: 'USED' });
  });

  it('a state that is not clear carries the enforcement mode', async () => {
    m.rows = [IN_PREP];
    m.getEnumSetting.mockResolvedValue('block');
    expect(await preOpenStatus('SBA1234A')).toMatchObject({ kind: 'NOT_PASSED', status: 'IN_PREP', mode: 'block' });
    expect(m.getEnumSetting).toHaveBeenCalledWith('preopen.enforcement');
  });

  it('no check for the plate: MISSING in warn mode', async () => {
    expect(await preOpenStatus('SBA1234A')).toEqual({
      plate: 'SBA1234A', kind: 'MISSING', checkId: null, ref: null, status: null, mode: 'warn',
    });
  });
});

describe('a hand-over that went ahead in warn mode', () => {
  it('records WARN_HANDOVER when the vehicle left, plain WARN when a job was only booked', async () => {
    const guard = { ok: true, state: { plate: 'SBA1234A', kind: 'NOT_PASSED', checkId: CHECK, ref: 'POC-2026-00012', status: 'IN_PREP' }, mode: 'warn', override: null, handoverRef: null } as never;
    await recordPreOpenWarning(guard, { mobileUserId: 'mu-1' }, { where: 'Mobile Delivered', ref: 'job:j1' }, { handedOver: true });
    await recordPreOpenWarning(guard, { userId: 7 }, { where: 'Command Center job', ref: 'j1' });
    expect(m.recordPreopenEvent.mock.calls.map((c) => c[1].kind)).toEqual(['WARN_HANDOVER', 'WARN']);
  });

  it('the state read counts a warned hand-over since the inspection as used, on the plate index', async () => {
    m.rows = [row({ used_since_pass: 1 })];
    expect(await preOpenStatus('SBA1234A')).toMatchObject({ kind: 'USED' });
    const sqlText = stateQueries()[0].sql;
    expect(sqlText).toContain("we.vehicle_number = @plate AND we.kind = 'WARN_HANDOVER' AND we.at > ins.inspected_at");
    // A job that was only booked (plain WARN) never makes a pass stale.
    expect(sqlText).not.toMatch(/kind = 'WARN'[^_]/);
  });
});
