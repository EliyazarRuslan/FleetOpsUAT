import { describe, it, expect, vi, beforeEach } from 'vitest';

type Rows = Record<string, unknown>[];

const m = vi.hoisted(() => ({
  order: [] as string[],
  calls: [] as { sql: string; inputs: Record<string, unknown> }[],
  replies: {} as Record<string, Rows | (() => Rows)>,
  rowsAffected: 1,
  revisionError: null as unknown,
  lock: vi.fn(),
  audit: vi.fn(),
  schema: vi.fn(),
  jobUpdated: vi.fn(),
  readyReturn: vi.fn(),
}));

const LABELS: [string, string][] = [
  ['INSERT INTO quotation_revisions', 'revision'],
  ['UPDATE quotations', 'quotation'],
  ['UPDATE workshop_jobs', 'workshop_jobs'],
  ['UPDATE fc_detailing_jobs', 'fc_detailing_jobs'],
];

vi.mock('@/lib/db', () => {
  class Request {
    inputs: Record<string, unknown> = {};
    input(name: string, _t: unknown, v: unknown) { this.inputs[name] = v; return this; }
    async query(q: string) {
      m.calls.push({ sql: q, inputs: this.inputs });
      if (q.includes('sp_getapplock')) {
        m.order.push(`applock:${String(this.inputs.resource)}`);
        return { recordset: [{ rc: 0 }], rowsAffected: [] };
      }
      const label = LABELS.find(([frag]) => q.includes(frag));
      if (label) m.order.push(label[1]);
      if (q.includes('INSERT INTO quotation_revisions') && m.revisionError) throw m.revisionError;
      const key = Object.keys(m.replies).find((k) => q.includes(k));
      const r = key ? m.replies[key] : [];
      return { recordset: typeof r === 'function' ? r() : r, rowsAffected: [m.rowsAffected] };
    }
  }
  class Transaction {
    tag: string;
    constructor(pool: { tag: string }) { this.tag = pool.tag; }
    async begin() { m.order.push(`begin:${this.tag}`); }
    async commit() { m.order.push(`commit:${this.tag}`); }
    async rollback() { m.order.push(`rollback:${this.tag}`); }
    request() { return new Request(); }
  }
  const pool = (tag: string) => ({ tag, request: () => new Request() });
  const write = pool('write');
  const read = pool('read');
  const lock = pool('lock');
  return {
    getPool: vi.fn(async () => write),
    getReadPool: vi.fn(async () => read),
    getLockPool: vi.fn(async () => lock),
    sql: {
      Transaction, Request, MAX: -1, Int: 'Int',
      NVarChar: (n: number) => `NVarChar(${n})`, VarChar: (n: number) => `VarChar(${n})`,
      Decimal: (p: number, s: number) => `Decimal(${p},${s})`,
    },
  };
});
vi.mock('./repository', () => ({ lockQuotationForVendor: m.lock, approvedSubtotalOnJob: vi.fn() }));
vi.mock('@/server/workflow/engine', () => ({ cancelForObject: vi.fn(), startInstance: vi.fn() }));
vi.mock('./audit', () => ({ auditVendor: m.audit }));
vi.mock('./schema', () => ({ hasVendorPortalSchema: m.schema }));
vi.mock('@/server/events', () => ({ pushJobUpdated: m.jobUpdated, pushWorkshopReadyReturn: m.readyReturn }));
vi.mock('@/server/detailing/laneOrder', () => ({
  laneRankMoveSetIfKnown: (next: { status?: string }) => `, lane_rank = LANE_MOVE(${next.status})`,
}));

import { VendorQuoteError, type VendorActor } from './lifecycle.input';
import { markReadyToReturn, parseReadyDate, setEstimatedReadyAt } from './readyReturn';

const ACTOR: VendorActor = { vendorId: 'v-1', vendorUserId: 'vu-1', username: 'ali@abc', displayName: 'Ali' };
const KEY = '3f1c1d2e-8a4b-4c5d-9e6f-0a1b2c3d4e5f';
const JOB_Q = 'SELECT wj.id, wj.status, wj.created_by_user_id';
const QUOTES_Q = 'SELECT q.id, q.kind, q.status, q.released_by';
const REPLAY_Q = 'AND r.idempotency_key = @key';
const SCOPE_Q = 'SELECT wj.job_id, wj.completed_at';
const COMPLETED = new Date('2026-10-19T03:00:00Z');

const job = (status = 'ONGOING') => [{
  id: 'wj-1', status, created_by_user_id: 7, work_order_number: 'WO1', vehicle_number: 'SGX1A', customer_name: 'C',
}];
const quotes = (...extra: Rows) => [{ id: 5, kind: 'ORIGINAL', status: 'APPROVED', released_by: 7 }, ...extra];
const locked = (over: Record<string, unknown> = {}) => ({
  id: 5, workshopJobId: 'wj-1', vendorId: 'v-1', kind: 'ORIGINAL', status: 'APPROVED',
  revision: 3, subtotal: 280, releasedBy: 7, ...over,
});

const callsWith = (frag: string) => m.calls.filter((c) => c.sql.includes(frag));

async function rejects(p: Promise<unknown>, status: number, msg?: RegExp): Promise<void> {
  const err = await p.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(VendorQuoteError);
  expect((err as VendorQuoteError).status).toBe(status);
  if (msg) expect((err as VendorQuoteError).message).toMatch(msg);
}

beforeEach(() => {
  vi.clearAllMocks();
  m.order.length = 0;
  m.calls.length = 0;
  m.rowsAffected = 1;
  m.revisionError = null;
  m.replies = {
    [JOB_Q]: job(),
    [QUOTES_Q]: quotes(),
    [REPLAY_Q]: [],
    [SCOPE_Q]: [{ job_id: 'dj-1', completed_at: null, vendor_name: 'ABC Motor' }],
    'UPDATE workshop_jobs': [{ completed_at: COMPLETED }],
    'UPDATE fc_detailing_jobs': [{ vehicle_number: 'SGX1A' }],
    'SELECT q.id, q.quotation_ref': [{ id: 5, quotation_ref: 'Q-1', kind: 'ORIGINAL', status: 'APPROVED', revision: 3, subtotal: 280, tax_amount: 0, total_amount: 280 }],
  };
  m.schema.mockResolvedValue(true);
  m.lock.mockImplementation(async () => { m.order.push('lock-quote'); return locked(); });
  m.audit.mockResolvedValue(undefined);
  m.jobUpdated.mockImplementation(() => { m.order.push('event:job'); });
  m.readyReturn.mockImplementation(() => { m.order.push('event:ready'); });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('markReadyToReturn', () => {
  it('completes the workshop job and moves the planner job in one transaction, planner last, events after commit', async () => {
    const out = await markReadyToReturn(ACTOR, 'wj-1', { idempotencyKey: KEY, note: ' all done ' });
    expect(out).toEqual({ status: 'READY_RETURN', at: COMPLETED.toISOString() });

    const o = m.order;
    expect(o[0]).toBe('begin:lock');
    expect(o[1]).toBe('applock:vendor-quote-job:wj-1');
    const seq = ['begin:write', 'lock-quote', 'revision', 'workshop_jobs', 'fc_detailing_jobs', 'commit:write', 'event:job', 'event:ready'];
    expect(o.filter((x) => seq.includes(x))).toEqual(seq);
    expect(o.indexOf('commit:write')).toBeLessThan(o.indexOf('commit:lock'));

    const rev = callsWith('INSERT INTO quotation_revisions')[0];
    expect(rev.inputs).toMatchObject({ quotationId: 5, revision: 3, action: 'READY_RETURN', key: KEY, vendorUserId: 'vu-1' });
    expect(JSON.parse(String(rev.inputs.snapshot))).toEqual({ note: 'all done' });

    const wj = callsWith('UPDATE workshop_jobs')[0];
    expect(wj.sql).toMatch(/status = 'COMPLETED', completed_at = GETDATE\(\)/);
    expect(wj.inputs).toMatchObject({ jobId: 'wj-1', vendorId: 'v-1' });

    const dj = callsWith('UPDATE fc_detailing_jobs')[0];
    expect(dj.sql).toContain("status = 'READY_RETURN', ready_return_at = GETDATE()");
    expect(dj.sql).toContain("lane_rank = LANE_MOVE('READY_RETURN')");
    expect(dj.sql).toMatch(/WHERE id = @did AND UPPER\(ISNULL\(status, ''\)\) = 'WORKSHOP'/);
    expect(dj.inputs.did).toBe('dj-1');

    expect(m.jobUpdated).toHaveBeenCalledWith({ id: 'dj-1' });
    expect(m.readyReturn).toHaveBeenCalledWith({ detailingJobId: 'dj-1', vehicleNumber: 'SGX1A', vendorName: 'ABC Motor' });
    expect(m.audit).toHaveBeenCalledWith('VENDOR_READY_RETURN', expect.objectContaining({ id: 'vu-1' }), expect.stringContaining('wj-1'));
  });

  it('stores an estimated ready date on the ORIGINAL before the job row', async () => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Singapore' });
    await markReadyToReturn(ACTOR, 'wj-1', { idempotencyKey: KEY, estimatedReadyAt: today });
    expect(callsWith('UPDATE quotations')[0].inputs).toMatchObject({ id: 5, d: today });
    expect(m.order.indexOf('quotation')).toBeLessThan(m.order.indexOf('workshop_jobs'));
  });

  it('404 when the job is not this vendor’s (no writes)', async () => {
    m.replies[JOB_Q] = [];
    await rejects(markReadyToReturn(ACTOR, 'wj-x', { idempotencyKey: KEY }), 404);
    expect(callsWith('UPDATE ')).toHaveLength(0);
    expect(callsWith('SELECT wj.id')[0].inputs.vendorId).toBe('v-1');
  });

  it('409 without an APPROVED ORIGINAL', async () => {
    m.replies[QUOTES_Q] = [{ id: 5, kind: 'ORIGINAL', status: 'PENDING', released_by: 7 }];
    await rejects(markReadyToReturn(ACTOR, 'wj-1', { idempotencyKey: KEY }), 409, /must be approved first/);
    expect(m.lock).not.toHaveBeenCalled();
    expect(m.order).toContain('rollback:write');
  });

  it('409 while a SUPPLEMENTARY is pending', async () => {
    m.replies[QUOTES_Q] = quotes({ id: 6, kind: 'SUPPLEMENTARY', status: 'PENDING', released_by: 7 });
    await rejects(markReadyToReturn(ACTOR, 'wj-1', { idempotencyKey: KEY }), 409, /supplementary quote is still waiting/);
    expect(callsWith('UPDATE ')).toHaveLength(0);
  });

  it('409 when the locked quotation is no longer APPROVED', async () => {
    m.lock.mockResolvedValue(locked({ status: 'PENDING' }));
    await rejects(markReadyToReturn(ACTOR, 'wj-1', { idempotencyKey: KEY }), 409, /must be approved first/);
    expect(callsWith('INSERT INTO quotation_revisions')).toHaveLength(0);
  });

  it('planner job not in WORKSHOP: still completes the workshop job, skips + logs, no job:updated', async () => {
    m.replies['UPDATE fc_detailing_jobs'] = [];
    const out = await markReadyToReturn(ACTOR, 'wj-1', { idempotencyKey: KEY });
    expect(out.status).toBe('READY_RETURN');
    expect(m.order).toContain('commit:write');
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('not in WORKSHOP'));
    expect(m.jobUpdated).not.toHaveBeenCalled();
    expect(m.readyReturn).toHaveBeenCalledWith({ detailingJobId: 'dj-1', vehicleNumber: 'SGX1A', vendorName: 'ABC Motor' });
  });

  it('idempotent replay: same key on a completed job returns the same result with no writes or events', async () => {
    m.replies[JOB_Q] = job('COMPLETED');
    m.replies[REPLAY_Q] = [{ quotation_id: 5, action: 'READY_RETURN' }];
    m.replies[SCOPE_Q] = [{ job_id: 'dj-1', completed_at: COMPLETED, vendor_name: 'ABC Motor' }];
    const out = await markReadyToReturn(ACTOR, 'wj-1', { idempotencyKey: KEY });
    expect(out).toEqual({ status: 'READY_RETURN', at: COMPLETED.toISOString() });
    expect(callsWith('UPDATE ')).toHaveLength(0);
    expect(callsWith('INSERT ')).toHaveLength(0);
    expect(m.jobUpdated).not.toHaveBeenCalled();
    expect(m.readyReturn).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });

  it('409 "Already marked ready" when completed under another key', async () => {
    m.replies[JOB_Q] = job('COMPLETED');
    await rejects(markReadyToReturn(ACTOR, 'wj-1', { idempotencyKey: KEY }), 409, /Already marked ready/);
  });

  it('409 when the key was used for another action', async () => {
    m.replies[REPLAY_Q] = [{ quotation_id: 5, action: 'SUPPLEMENTARY' }];
    await rejects(markReadyToReturn(ACTOR, 'wj-1', { idempotencyKey: KEY }), 409, /different action/);
  });

  it('a concurrent retry losing on the idempotency index is answered as a replay', async () => {
    m.revisionError = Object.assign(new Error('dup'), { number: 2627 });
    m.replies[SCOPE_Q] = [{ job_id: 'dj-1', completed_at: COMPLETED, vendor_name: 'ABC Motor' }];
    const out = await markReadyToReturn(ACTOR, 'wj-1', { idempotencyKey: KEY });
    expect(out.at).toBe(COMPLETED.toISOString());
    expect(m.order).toContain('rollback:write');
    expect(m.readyReturn).not.toHaveBeenCalled();
  });

  it('no events when the transaction fails', async () => {
    m.replies['UPDATE workshop_jobs'] = [];
    await rejects(markReadyToReturn(ACTOR, 'wj-1', { idempotencyKey: KEY }), 409, /Already marked ready/);
    expect(m.order).toContain('rollback:write');
    expect(callsWith('UPDATE fc_detailing_jobs')).toHaveLength(0);
    expect(m.jobUpdated).not.toHaveBeenCalled();
    expect(m.readyReturn).not.toHaveBeenCalled();
  });

  it('400 on a bad key / note before touching the database; 503 without schema', async () => {
    await rejects(markReadyToReturn(ACTOR, 'wj-1', { idempotencyKey: 'nope' }), 400);
    await rejects(markReadyToReturn(ACTOR, 'wj-1', { idempotencyKey: KEY, note: 'x'.repeat(1001) }), 400);
    await rejects(markReadyToReturn(ACTOR, '', { idempotencyKey: KEY }), 404);
    expect(m.calls).toHaveLength(0);
    m.schema.mockResolvedValue(false);
    await rejects(markReadyToReturn(ACTOR, 'wj-1', { idempotencyKey: KEY }), 503);
  });
});

describe('parseReadyDate', () => {
  const now = new Date('2026-10-19T02:00:00Z'); // 10:00 SGT
  it('accepts today..+90 days SGT and null', () => {
    expect(parseReadyDate('2026-10-19', now)).toBe('2026-10-19');
    expect(parseReadyDate('2027-01-17', now)).toBe('2027-01-17');
    expect(parseReadyDate(null, now)).toBeNull();
  });
  it('rejects past, too far, and malformed dates', () => {
    for (const v of ['2026-10-18', '2027-01-18', '2026-02-30', '19/10/2026', 5]) {
      expect(() => parseReadyDate(v, now)).toThrow(VendorQuoteError);
    }
  });
  it('uses the SGT calendar day (16:30Z on the 18th is the 19th in SGT)', () => {
    expect(parseReadyDate('2026-10-19', new Date('2026-10-18T16:30:00Z'))).toBe('2026-10-19');
  });
});

describe('setEstimatedReadyAt', () => {
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Singapore' });

  it('updates the column under the quote lock, revision-guarded, without bumping the revision', async () => {
    const dto = await setEstimatedReadyAt(ACTOR, 5, { estimatedReadyAt: today(), expectedRevision: 3 });
    expect(dto.id).toBe(5);
    expect(m.order[1]).toBe('applock:vendor-quote:5');
    const upd = callsWith('UPDATE quotations')[0];
    expect(upd.sql).toContain('AND revision = @rev');
    expect(upd.sql).not.toMatch(/revision = revision \+ 1/);
    expect(upd.inputs).toMatchObject({ id: 5, vendorId: 'v-1', rev: 3, d: today() });
    expect(m.audit).toHaveBeenCalledWith('VENDOR_ESTIMATED_READY', expect.anything(), expect.any(String));
  });

  it('null clears the date', async () => {
    await setEstimatedReadyAt(ACTOR, 5, { estimatedReadyAt: null, expectedRevision: 3 });
    expect(callsWith('UPDATE quotations')[0].inputs.d).toBeNull();
  });

  it('404 for another vendor’s quote; 409 when not an APPROVED ORIGINAL or the revision moved', async () => {
    m.lock.mockResolvedValueOnce(null);
    await rejects(setEstimatedReadyAt(ACTOR, 5, { estimatedReadyAt: null, expectedRevision: 3 }), 404);
    m.lock.mockResolvedValueOnce(locked({ kind: 'SUPPLEMENTARY' }));
    await rejects(setEstimatedReadyAt(ACTOR, 5, { estimatedReadyAt: null, expectedRevision: 3 }), 409, /approved quote/);
    m.lock.mockResolvedValueOnce(locked({ status: 'PENDING' }));
    await rejects(setEstimatedReadyAt(ACTOR, 5, { estimatedReadyAt: null, expectedRevision: 3 }), 409, /approved quote/);
    m.lock.mockResolvedValueOnce(locked({ revision: 4 }));
    await rejects(setEstimatedReadyAt(ACTOR, 5, { estimatedReadyAt: null, expectedRevision: 3 }), 409, /changed/);
    expect(callsWith('UPDATE quotations')).toHaveLength(0);
  });

  it('400 for a date outside today..+90', async () => {
    await rejects(setEstimatedReadyAt(ACTOR, 5, { estimatedReadyAt: '2000-01-01', expectedRevision: 3 }), 400);
    expect(m.calls).toHaveLength(0);
  });
});
