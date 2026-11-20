import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;
type Handler = Row[] | ((inputs: Record<string, unknown>) => Row[]);

interface Call { via: 'read' | 'write' | 'tx'; sql: string; inputs: Record<string, unknown> }

const m = vi.hoisted(() => ({
  handlers: [] as Array<[RegExp, Handler]>,
  calls: [] as { via: string; sql: string; inputs: Record<string, unknown> }[],
  events: [] as string[],
  failOn: null as RegExp | null,
  getReadPool: vi.fn(),
  getPool: vi.fn(),
}));

function makeRequest(via: 'read' | 'write' | 'tx') {
  return () => {
    const inputs: Record<string, unknown> = {};
    const r = {
      input(name: string, _t: unknown, v: unknown) { inputs[name] = v; return r; },
      query: async (q: string) => {
        m.calls.push({ via, sql: q, inputs });
        if (m.failOn?.test(q)) throw new Error('boom');
        const hit = m.handlers.find(([re]) => re.test(q));
        const out = hit ? (typeof hit[1] === 'function' ? hit[1](inputs) : hit[1]) : [];
        return { recordset: out, rowsAffected: [out.length] };
      },
    };
    return r;
  };
}

class FakeTx {
  async begin() { m.events.push('begin'); }
  async commit() { m.events.push('commit'); }
  async rollback() { m.events.push('rollback'); }
  request = makeRequest('tx');
}

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: {
    NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', Int: 'Int', MAX: -1,
    Transaction: function Transaction() { return new FakeTx(); },
  },
}));

import { approvedSignatureSql } from './signature';
import {
  claimNext, findStaleJobs, listOpenWorkOrders, markDesired, markFailed, markHeld, markRetry, markSynced,
  requestRetry, saveLink, saveStatuses,
} from './store';

function on(re: RegExp, h: Handler): void { m.handlers.unshift([re, h]); }
const by = (via: Call['via']) => m.calls.filter((c) => c.via === via);

beforeEach(() => {
  vi.clearAllMocks();
  m.handlers = [];
  m.calls = [];
  m.events = [];
  m.failOn = null;
  m.getReadPool.mockResolvedValue({ request: makeRequest('read') });
  m.getPool.mockResolvedValue({ request: makeRequest('write') });
});

describe('findStaleJobs', () => {
  it('binds a null start, pilotAll 1 and [] for an empty pilot list; read pool only', async () => {
    on(/FROM \(/, [{ workshop_job_id: 'j1', sig: null }]);
    const out = await findStaleJobs({ startAt: null, pilotVendorIds: [], limit: 50 });
    expect(out).toEqual([{ workshopJobId: 'j1', sig: null }]);
    const c = m.calls[0];
    expect(c.via).toBe('read');
    expect(c.inputs).toMatchObject({ startAt: null, pilotAll: 1, pilotIds: '[]', limit: 50 });
    expect(m.getPool).not.toHaveBeenCalled();
  });

  it('binds pilotAll 0 and a JSON array for a vendor list, and the start as given', async () => {
    on(/FROM \(/, []);
    await findStaleJobs({ startAt: '2026-11-20T08:00:00', pilotVendorIds: ['v1', 'v2'], limit: 10 });
    expect(m.calls[0].inputs).toMatchObject({ startAt: '2026-11-20T08:00:00', pilotAll: 0, pilotIds: '["v1","v2"]' });
  });

  it('carries the group signature verbatim, the stale test and the collation guard', async () => {
    on(/FROM \(/, []);
    await findStaleJobs({ startAt: null, pilotVendorIds: [], limit: 1 });
    const q = m.calls[0].sql;
    expect(q).toContain(approvedSignatureSql('group'));
    expect(q).toContain("ISNULL(j.desired_sig, '') <> ISNULL(j.sig, '')");
    expect(q).toContain('COLLATE DATABASE_DEFAULT');
    expect(q).toContain('ON wj.id = j.workshop_job_id COLLATE DATABASE_DEFAULT');
    expect(q).toContain('wj.vendor_id COLLATE DATABASE_DEFAULT IN (SELECT');
  });

  it('returns the signature exactly as the database gave it', async () => {
    on(/FROM \(/, [{ workshop_job_id: 'j1', sig: '2|10.00|11.00|9|2' }]);
    const out = await findStaleJobs({ startAt: null, pilotVendorIds: [], limit: 1 });
    expect(out[0].sig).toBe('2|10.00|11.00|9|2');
  });
});

describe('markDesired', () => {
  it('is one MERGE with HOLDLOCK on the write pool', async () => {
    await markDesired('j1', 'sig');
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0].via).toBe('write');
    expect(m.calls[0].sql).toMatch(/MERGE fc_maximo_work_orders WITH \(HOLDLOCK\)/);
    expect(m.calls[0].sql).toContain("ISNULL(t.desired_sig, '') <> ISNULL(@sig, '')");
    expect(m.calls[0].inputs).toMatchObject({ id: 'j1', sig: 'sig' });
  });

  it('a changed signature queues the row again from zero', async () => {
    await markDesired('j1', 'sig');
    const q = m.calls[0].sql;
    for (const part of [
      "sync_status = 'PENDING'", 'attempts = 0', 'next_attempt_at = GETDATE()',
      'hold_code = NULL', 'last_error = NULL', 'alerted_at = NULL',
    ]) expect(q).toContain(part);
    expect(q).not.toContain('locked_until');
  });
});

describe('claimNext', () => {
  it('claims with the skip-locked CTE and counts the attempt', async () => {
    on(/READPAST/, [{
      workshop_job_id: 'j1', sync_status: 'PENDING', hold_code: 'NOT_A_CODE', last_error: null, attempts: 1,
      desired_sig: 's', pushed_sig: null, wonum: null, siteid: null, assetnum: null, origin: null,
      mx_status: null, alerted_at: null,
    }]);
    const row = await claimNext(120);
    const q = m.calls[0].sql;
    for (const part of ['READPAST', 'UPDLOCK', 'attempts = attempts + 1']) expect(q).toContain(part);
    expect(m.calls[0].inputs.lease).toBe(120);
    expect(row).toMatchObject({ workshopJobId: 'j1', syncStatus: 'PENDING', holdCode: null, attempts: 1, desiredSig: 's' });
  });

  it('skips a leased row and returns the claimed row', async () => {
    await claimNext(60);
    const q = m.calls[0].sql;
    expect(q).toContain('(locked_until IS NULL OR locked_until < GETDATE())');
    expect(q).toContain('OUTPUT INSERTED.*');
    expect(q).toContain('locked_until = DATEADD(SECOND, @lease, GETDATE())');
  });

  it('serves pending rows before held re-checks, then by due time', async () => {
    await claimNext(60);
    expect(m.calls[0].sql).toContain(
      "ORDER BY CASE WHEN sync_status = 'PENDING' THEN 0 ELSE 1 END, next_attempt_at, workshop_job_id",
    );
  });

  it('keeps a known hold code', async () => {
    on(/READPAST/, [{ workshop_job_id: 'j1', sync_status: 'HELD', hold_code: 'PLATE_MISSING', attempts: 1 }]);
    expect((await claimNext(60))?.holdCode).toBe('PLATE_MISSING');
  });

  it('returns null when nothing is due', async () => {
    expect(await claimNext(60)).toBeNull();
  });
});

describe('saveLink', () => {
  const link = { wonum: '12345', siteid: 'GBE', assetnum: 'A1', origin: 'CREATED' as const, backfillQuotations: true };
  const touching = (re: RegExp) => by('tx').filter((c) => re.test(c.sql));

  beforeEach(() => on(/UPDATE fc_maximo_work_orders/, [{ workshop_job_id: 'j1' }]));

  it('takes locks in the global order: link row, then quotations, then the job row last', async () => {
    await saveLink('j1', link);
    const order = by('tx').map((c) => (/UPDATE (\w+)/.exec(c.sql) ?? [])[1]);
    expect(order).toEqual(['fc_maximo_work_orders', 'quotations', 'workshop_jobs']);
  });

  it('keeps the job row last when quotations are not backfilled', async () => {
    await saveLink('j1', { ...link, backfillQuotations: false });
    const order = by('tx').map((c) => (/UPDATE (\w+)/.exec(c.sql) ?? [])[1]);
    expect(order).toEqual(['fc_maximo_work_orders', 'workshop_jobs']);
  });

  it('only links a row that has no work order yet, and reads the row back', async () => {
    await saveLink('j1', link);
    const upd = touching(/UPDATE fc_maximo_work_orders/)[0].sql;
    expect(upd).toContain('AND wonum IS NULL');
    expect(upd).toContain('OUTPUT INSERTED.workshop_job_id');
  });

  it('throws and rolls back, writing no job or quotation, when the row is missing or already linked', async () => {
    on(/UPDATE fc_maximo_work_orders/, []);
    await expect(saveLink('j1', link)).rejects.toThrow('Link row missing or already linked');
    expect(m.events).toEqual(['begin', 'rollback']);
    expect(touching(/workshop_jobs|quotations/)).toHaveLength(0);
  });

  it('updates the link row and backfills the job and quotations in one transaction', async () => {
    await saveLink('j1', link);
    expect(m.events).toEqual(['begin', 'commit']);
    expect(touching(/UPDATE fc_maximo_work_orders/)).toHaveLength(1);
    expect(touching(/UPDATE workshop_jobs/)[0].sql).toContain('work_order_number IS NULL OR');
    const q = touching(/quotations/);
    expect(q).toHaveLength(1);
    expect(q[0].sql).toContain('wo_num IS NULL OR');
  });

  it('never touches quotations when backfill is off', async () => {
    await saveLink('j1', { ...link, backfillQuotations: false });
    expect(touching(/quotations/)).toHaveLength(0);
  });

  it('never touches quotations for a 31-character number', async () => {
    await saveLink('j1', { ...link, wonum: 'W'.repeat(31) });
    expect(touching(/quotations/)).toHaveLength(0);
  });

  it('rolls back when a statement fails', async () => {
    m.failOn = /UPDATE workshop_jobs/;
    await expect(saveLink('j1', link)).rejects.toThrow('boom');
    expect(m.events).toEqual(['begin', 'rollback']);
  });
});

describe('markSynced', () => {
  it('sets desired_sig and pushed_sig from the same parameter, money as text, log in the same transaction', async () => {
    await markSynced('j1', { sig: 'S', subtotal: '100.10', total: '109.11', action: 'UPDATE', wonum: '123' });
    const upd = by('tx')[0];
    expect(upd.sql).toMatch(/desired_sig = @sig,\s*pushed_sig = @sig/);
    expect(upd.sql).toContain('CAST(@subtotal AS DECIMAL(12,2))');
    expect(upd.inputs).toMatchObject({ subtotal: '100.10', total: '109.11', sig: 'S' });
    const log = by('tx')[1];
    expect(log.sql).toContain('INSERT INTO fc_maximo_sync_log');
    expect(log.inputs).toMatchObject({ action: 'UPDATE', wonum: '123', sig: 'S' });
    expect(m.events).toEqual(['begin', 'commit']);
  });
});

describe('markHeld', () => {
  it('resets attempts, schedules a 30 minute recheck, flags the first alert', async () => {
    on(/UPDATE fc_maximo_work_orders/, [{ hold_code: null, last_error: null, alerted_at: null }]);
    const r = await markHeld('j1', 'PLATE_MISSING', 'x'.repeat(1500));
    const upd = by('tx')[0];
    expect(upd.sql).toContain('attempts = 0');
    expect(upd.sql).toContain('DATEADD(MINUTE, 30');
    expect((upd.inputs.msg as string).length).toBe(1000);
    expect(r).toEqual({ firstAlert: true });
    expect(by('tx')[1].inputs.action).toBe('HOLD');
  });

  it('is not a first alert when the row was already alerted, and logs nothing when unchanged', async () => {
    on(/UPDATE fc_maximo_work_orders/, [{ hold_code: 'PLATE_MISSING', last_error: 'same', alerted_at: new Date() }]);
    const r = await markHeld('j1', 'PLATE_MISSING', 'same');
    expect(r).toEqual({ firstAlert: false });
    expect(by('tx')).toHaveLength(1);
  });

  it('logs when only the message changed', async () => {
    on(/UPDATE fc_maximo_work_orders/, [{ hold_code: 'PLATE_MISSING', last_error: 'old', alerted_at: new Date() }]);
    await markHeld('j1', 'PLATE_MISSING', 'new');
    expect(by('tx')).toHaveLength(2);
  });

  it('does not throw for an unknown job', async () => {
    expect(await markHeld('ghost', 'JOB_MISSING', 'm')).toEqual({ firstAlert: false });
    expect(by('tx')).toHaveLength(1);
  });
});

describe('markRetry', () => {
  it('binds the delay for the attempt count and returns the row to PENDING', async () => {
    await markRetry('j1', 4, 'temp');
    const upd = by('tx')[0];
    expect(upd.inputs.delay).toBe(15);
    expect(upd.sql).toContain("sync_status = 'PENDING'");
    expect(upd.sql).toContain('hold_code = NULL');
    expect(upd.sql).not.toContain('alerted_at');
    expect(by('tx')[1].inputs.action).toBe('RETRY');
  });
});

describe('markFailed', () => {
  const SAME_SIG = "ISNULL(desired_sig, '') = ISNULL(@claimedSig, '')";

  it('fails the row only while it still wants the signature that was claimed; logs FAIL; first alert', async () => {
    on(/sync_status = 'FAILED'/, [{ alerted_at: null }]);
    expect(await markFailed('j1', 'dead', 'S')).toEqual({ firstAlert: true });
    const upd = by('tx')[0];
    expect(upd.sql).toContain("sync_status = 'FAILED'");
    expect(upd.sql).toContain(SAME_SIG);
    expect(upd.sql).toMatch(/OUTPUT .*DELETED.alerted_at/);
    expect(upd.inputs).toMatchObject({ id: 'j1', msg: 'dead', claimedSig: 'S' });
    expect(by('tx')[1].inputs.action).toBe('FAIL');
    expect(by('tx')).toHaveLength(2);
    expect(m.events).toEqual(['begin', 'commit']);
  });

  it('binds a null claimed signature as null', async () => {
    on(/sync_status = 'FAILED'/, [{ alerted_at: new Date() }]);
    expect(await markFailed('j1', 'dead', null)).toEqual({ firstAlert: false });
    expect(by('tx')[0].inputs.claimedSig).toBeNull();
  });

  it('a new approval during the push wins: only the lease is cleared, no FAIL log, no alert', async () => {
    expect(await markFailed('j1', 'dead', 'OLD')).toEqual({ firstAlert: false });
    const [guarded, release] = by('tx');
    expect(guarded.sql).toContain(SAME_SIG);
    expect(release.sql).toContain('locked_until = NULL');
    expect(release.sql).not.toMatch(/FAILED|last_error|alerted_at|sync_status|attempts/);
    expect(release.inputs).toEqual({ id: 'j1' });
    expect(by('tx')).toHaveLength(2);
    expect(m.calls.some((c) => c.sql.includes('fc_maximo_sync_log'))).toBe(false);
    expect(m.events).toEqual(['begin', 'commit']);
  });

  it('does not throw for an unknown job', async () => {
    expect(await markFailed('ghost', 'dead', 'S')).toEqual({ firstAlert: false });
  });
});

describe('requestRetry', () => {
  it('requeues with the actor and returns true', async () => {
    on(/UPDATE fc_maximo_work_orders/, [{ workshop_job_id: 'j1' }]);
    expect(await requestRetry('j1', 5)).toBe(true);
    expect(by('tx')[1].inputs).toMatchObject({ action: 'REQUEUE', actor: 5 });
  });

  it('leaves the lease alone, so a row being worked is not handed to a second worker', async () => {
    on(/UPDATE fc_maximo_work_orders/, [{ workshop_job_id: 'j1' }]);
    await requestRetry('j1', 5);
    expect(by('tx')[0].sql).not.toContain('locked_until');
  });

  it('returns false when there is no row and writes no log', async () => {
    expect(await requestRetry('ghost', 5)).toBe(false);
    expect(by('tx')).toHaveLength(1);
  });
});

describe('listOpenWorkOrders', () => {
  it('reads never-seen first with the terminal statuses bound', async () => {
    on(/FROM fc_maximo_work_orders/, [{ wonum: 'W1', siteid: 'GBE' }]);
    expect(await listOpenWorkOrders(25, 'live')).toEqual([{ wonum: 'W1', siteid: 'GBE' }]);
    const c = m.calls[0];
    expect(c.via).toBe('read');
    expect(c.sql).toContain('ORDER BY mx_seen_at, workshop_job_id');
    expect(c.sql).toContain('NOT IN (@t0, @t1)');
    expect(c.inputs).toMatchObject({ limit: 25, t0: 'CLOSE', t1: 'CAN' });
  });

  it('mock mode reads only mock links', async () => {
    await listOpenWorkOrders(25, 'mock');
    const c = m.calls[0];
    expect(c.sql).toContain('AND origin = @mockOrigin AND wonum LIKE @mockPattern');
    expect(c.sql).not.toContain('NOT LIKE');
    expect(c.inputs).toMatchObject({ mockOrigin: 'MOCK', mockPattern: 'MOCK-%' });
  });

  it('live mode never reads a mock link', async () => {
    await listOpenWorkOrders(25, 'live');
    const c = m.calls[0];
    expect(c.sql).toContain('AND (origin IS NULL OR origin <> @mockOrigin) AND wonum NOT LIKE @mockPattern');
    expect(c.inputs).toMatchObject({ mockOrigin: 'MOCK', mockPattern: 'MOCK-%' });
  });
});

describe('saveStatuses', () => {
  it('does nothing for an empty list', async () => {
    expect(await saveStatuses([])).toBe(0);
    expect(m.getPool).not.toHaveBeenCalled();
  });

  it('sends one OPENJSON statement, passes the wall-clock text straight through, counts changed statuses', async () => {
    on(/OPENJSON/, [
      { old_status: 'APPR', new_status: 'INPRG' },
      { old_status: null, new_status: 'APPR' },
      { old_status: 'CLOSE', new_status: 'CLOSE' },
    ]);
    const n = await saveStatuses([
      { wonum: 'W1', siteid: 'GBE', status: 'INPRG', statusAt: '2026-11-20T09:05:07' },
      { wonum: 'W2', siteid: 'GBE', status: 'APPR', statusAt: null },
    ]);
    expect(n).toBe(2);
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0].via).toBe('write');
    expect(JSON.parse(m.calls[0].inputs.rows as string)).toEqual([
      { wonum: 'W1', siteid: 'GBE', status: 'INPRG', statusAt: '2026-11-20T09:05:07' },
      { wonum: 'W2', siteid: 'GBE', status: 'APPR', statusAt: null },
    ]);
  });
});
