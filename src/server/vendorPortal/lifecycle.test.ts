import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FORBIDDEN_VENDOR_KEYS } from '@/lib/vendorPortal/dto';

type Call = { sql: string; inputs: Record<string, unknown> };
type Rows = Record<string, unknown>[];

const m = vi.hoisted(() => ({
  order: [] as string[],
  txPools: [] as string[],
  beginError: null as unknown,
  calls: [] as { sql: string; inputs: Record<string, unknown> }[],
  replies: {} as Record<string, Record<string, unknown>[] | (() => Record<string, unknown>[])>,
  lockRc: 0,
  rowsAffected: 1,
  revisionError: null as unknown,
  lock: vi.fn(),
  approved: vi.fn(),
  cancel: vi.fn(),
  start: vi.fn(),
  audit: vi.fn(),
  schema: vi.fn(),
}));

vi.mock('@/lib/db', () => {
  class Request {
    inputs: Record<string, unknown> = {};
    input(name: string, _t: unknown, v: unknown) { this.inputs[name] = v; return this; }
    async query(q: string) {
      m.calls.push({ sql: q, inputs: this.inputs });
      if (q.includes('sp_getapplock')) {
        m.order.push('applock');
        return { recordset: [{ rc: m.lockRc }], rowsAffected: [] };
      }
      if (q.includes('INSERT INTO quotation_revisions') && m.revisionError) throw m.revisionError;
      const key = Object.keys(m.replies).find((k) => q.includes(k));
      const r = key ? m.replies[key] : [];
      return { recordset: typeof r === 'function' ? r() : r, rowsAffected: [m.rowsAffected] };
    }
  }
  class Transaction {
    tag: string;
    constructor(pool: { tag: string }) { this.tag = pool.tag; m.txPools.push(pool.tag); }
    async begin() {
      if (this.tag === 'lock' && m.beginError) throw m.beginError;
      m.order.push('begin');
    }
    async commit() { m.order.push('commit'); }
    async rollback() { m.order.push('rollback'); }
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
vi.mock('./repository', () => ({ lockQuotationForVendor: m.lock, approvedSubtotalOnJob: m.approved }));
vi.mock('@/server/workflow/engine', () => ({ cancelForObject: m.cancel, startInstance: m.start }));
vi.mock('./audit', () => ({ auditVendor: m.audit }));
vi.mock('./schema', () => ({ hasVendorPortalSchema: m.schema }));

import { QuoteLockBusy } from './lifecycle.lock';
import {
  addSupplementary, amendQuote, saveDraft, submitQuote, VendorQuoteError, withdrawQuote, type VendorActor,
} from './lifecycle';

const ACTOR: VendorActor = { vendorId: 'v-1', vendorUserId: 'vu-1', username: 'ali@abc', displayName: 'Ali' };
const KEY = '3f1c1d2e-8a4b-4c5d-9e6f-0a1b2c3d4e5f';
const LINES = [
  { itemType: 'material', description: 'Brake pads', quantity: 2, unitPrice: 100 },
  { itemType: 'labor', description: 'Fit pads', quantity: 1, unitPrice: 80 },
];
const BIG_LINES = [{ itemType: 'material', description: 'Engine', quantity: 1, unitPrice: 1500 }];
const QUOTE_ROW = {
  id: 5, quotation_ref: 'Q-261019-ABCD', kind: 'ORIGINAL', status: 'PENDING', revision: 2,
  subtotal: 280, tax_amount: 25.2, total_amount: 305.2, rejection_reason: null,
  submitted_at: new Date('2026-10-19T02:00:00Z'), authorised_at: null, estimated_ready_at: null,
  markup_factor: 1.3, customer_total: 999, approved_by: 3,
};
const ITEM_ROWS = [
  { item_type: 'material', description: 'Brake pads', quantity: 2, unit_price: 100, total_price: 200, sort_order: 1, customer_unit_price: 150 },
];
const locked = (over: Partial<Record<string, unknown>> = {}) => ({
  id: 5, workshopJobId: 'wj-1', vendorId: 'v-1', kind: 'ORIGINAL', status: 'AWAITING_VENDOR',
  revision: 1, subtotal: 0, releasedBy: 7, ...over,
});

const callsWith = (frag: string): Call[] => m.calls.filter((c) => c.sql.includes(frag));
const itemWrites = () => [...callsWith('INSERT INTO quotation_items'), ...callsWith('DELETE FROM quotation_items')];
const REPLAY_Q = 'WHERE r.quotation_id = @id AND r.idempotency_key';
const STATE_Q = 'COALESCE(q.released_by, wj.created_by_user_id)';
const state = (over: Record<string, unknown> = {}) => [{
  status: 'AWAITING_VENDOR', revision: 1, kind: 'ORIGINAL', workshop_job_id: 'wj-1', subtotal: 280, initiator: 7, ...over,
}];

async function rejects(p: Promise<unknown>, status: number, msg?: RegExp): Promise<void> {
  const err = await p.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(VendorQuoteError);
  expect((err as VendorQuoteError).status).toBe(status);
  if (msg) expect((err as VendorQuoteError).message).toMatch(msg);
}

beforeEach(() => {
  vi.clearAllMocks();
  m.order.length = 0;
  m.txPools.length = 0;
  m.beginError = null;
  m.calls.length = 0;
  m.rowsAffected = 1;
  m.revisionError = null;
  m.replies = {
    'SELECT q.id, q.quotation_ref': [QUOTE_ROW],
    'FROM quotation_items qi': ITEM_ROWS,
    [STATE_Q]: state(),
  };
  m.lockRc = 0;
  m.schema.mockResolvedValue(true);
  m.lock.mockImplementation(async () => { m.order.push('lock'); return locked(); });
  m.approved.mockResolvedValue(0);
  m.cancel.mockImplementation(async () => { m.order.push('cancel'); return { success: true, data: { id: 1 } }; });
  m.start.mockImplementation(async () => { m.order.push('start'); return { success: true, data: { id: 2 } }; });
  m.audit.mockResolvedValue(undefined);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('submitQuote', () => {
  const input = { lines: LINES, expectedRevision: 1, idempotencyKey: KEY };

  it('replaces lines, bumps the revision, records it, then routes and audits — all under the quote lock', async () => {
    const dto = await submitQuote(ACTOR, 5, { ...input, notes: ' see photos ' });
    expect(dto.id).toBe(5);
    expect(callsWith('DELETE FROM quotation_items')).toHaveLength(1);
    const items = callsWith('INSERT INTO quotation_items');
    expect(items.map((c) => c.inputs.totalPrice)).toEqual([200, 80]);
    expect(items.map((c) => c.inputs.sortOrder)).toEqual([1, 2]);
    const upd = callsWith("SET status = 'PENDING'")[0];
    expect(upd.inputs).toMatchObject({ id: 5, vendorId: 'v-1', rev: 1, subtotal: 280, tax: 25.2, total: 305.2, notes: 'see photos' });
    expect(upd.sql).toContain('revision = @rev');
    const rev = callsWith('INSERT INTO quotation_revisions')[0];
    expect(rev.inputs).toMatchObject({ quotationId: 5, revision: 2, action: 'SUBMIT', vendorUserId: 'vu-1', key: KEY });
    expect(JSON.parse(String(rev.inputs.snapshot))).toMatchObject({ subtotal: 280, totalAmount: 305.2 });
    expect(m.cancel).not.toHaveBeenCalled();
    expect(callsWith('sp_getapplock')[0].inputs).toMatchObject({ resource: 'vendor-quote:5', timeout: 3_000 });
    // The guard comes from the dedicated lock pool, never the write pool.
    expect(m.txPools).toEqual(['lock', 'write']);
    expect(m.order).toEqual(['begin', 'applock', 'begin', 'lock', 'commit', 'start', 'commit']);
    expect(m.start).toHaveBeenCalledWith({ objectType: 'QUOTATION', objectId: '5', processKey: 'GB_QUOTA', initiatedBy: 7 });
    expect(m.audit).toHaveBeenCalledWith(
      'VENDOR_QUOTE_SUBMIT', { id: 'vu-1', username: 'ali@abc', displayName: 'Ali' }, expect.any(String),
    );
  });

  it.each(['submit', 'amend'] as const)('ORIGINAL %s sets workshop_jobs.quotation_status = PENDING as the last write', async (action) => {
    if (action === 'amend') {
      m.replies[STATE_Q] = state({ status: 'PENDING', revision: 1 });
      m.lock.mockResolvedValue(locked({ status: 'PENDING', revision: 1 }));
    }
    await (action === 'submit' ? submitQuote : amendQuote)(ACTOR, 5, input);
    const writes = m.calls.filter((c) => /^\s*(INSERT|UPDATE|DELETE)/.test(c.sql));
    expect(writes.at(-1)?.sql).toContain("UPDATE workshop_jobs SET quotation_status = 'PENDING'");
    expect(writes.at(-1)?.inputs).toEqual({ jobId: 'wj-1', vendorId: 'v-1' });
  });

  it('routes to GB_QUOTA_MGR above S$1000 before GST', async () => {
    m.replies['SELECT q.id, q.quotation_ref'] = [{ ...QUOTE_ROW, subtotal: 1500 }];
    await submitQuote(ACTOR, 5, { ...input, lines: BIG_LINES });
    expect(m.start).toHaveBeenCalledWith(expect.objectContaining({ processKey: 'GB_QUOTA_MGR' }));
  });

  it('initiator is released_by, else the job creator (vendor-scoped read)', async () => {
    m.replies[STATE_Q] = state({ initiator: 9 });
    await submitQuote(ACTOR, 5, input);
    expect(m.start).toHaveBeenCalledWith(expect.objectContaining({ initiatedBy: 9 }));
    expect(callsWith(STATE_Q)[0].sql).toContain('q.vendor_id = @vendorId');
  });

  it('leaves PENDING without an instance (no throw) when there is no initiator', async () => {
    vi.stubEnv('VENDOR_PORTAL_SYSTEM_USER_ID', '');
    m.replies[STATE_Q] = state({ initiator: null });
    await expect(submitQuote(ACTOR, 5, input)).resolves.toMatchObject({ id: 5 });
    expect(m.start).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith('[vendor-portal] no initiator for quotation', 5);
    vi.unstubAllEnvs();
  });

  it('falls back to VENDOR_PORTAL_SYSTEM_USER_ID when neither releaser nor job creator is known', async () => {
    vi.stubEnv('VENDOR_PORTAL_SYSTEM_USER_ID', '99');
    try {
      m.replies[STATE_Q] = state({ initiator: null });
      await submitQuote(ACTOR, 5, input);
      expect(m.start).toHaveBeenCalledWith(expect.objectContaining({ initiatedBy: 99 }));
      m.replies[STATE_Q] = state({ initiator: 9 });
      await submitQuote(ACTOR, 5, { ...input, idempotencyKey: '4f1c1d2e-8a4b-4c5d-9e6f-0a1b2c3d4e5f' });
      expect(m.start).toHaveBeenLastCalledWith(expect.objectContaining({ initiatedBy: 9 }));
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('does not throw when startInstance fails or rejects', async () => {
    m.start.mockResolvedValueOnce({ success: false, error: 'No process' });
    await expect(submitQuote(ACTOR, 5, input)).resolves.toMatchObject({ status: 'PENDING' });
    m.start.mockRejectedValueOnce(new Error('db down'));
    await expect(submitQuote(ACTOR, 5, input)).resolves.toMatchObject({ status: 'PENDING' });
    expect(console.error).toHaveBeenCalled();
  });

  it.each([
    ['bad lines', { lines: [{ itemType: 'material', description: '', quantity: 1, unitPrice: 1 }] }, /Check the quote lines: line 1 description/],
    ['no lines', { lines: [] }, /Check the quote lines/],
    ['too many decimals', { lines: [{ itemType: 'other', description: 'x', quantity: 1, unitPrice: 1.005 }] }, /line 1 unitPrice/],
    ['unknown line type', { lines: [{ itemType: 'markup', description: 'x', quantity: 1, unitPrice: 1 }] }, /Check the quote lines/],
    ['non-uuid key', { idempotencyKey: 'abc' }, /idempotency key/],
    ['missing revision', { expectedRevision: undefined }, /revision/],
    ['long notes', { notes: 'x'.repeat(1001) }, /1000 characters/],
  ])('400 on %s without touching the DB', async (_n, over, msg) => {
    await rejects(submitQuote(ACTOR, 5, { ...input, ...(over as object) } as typeof input), 400, msg);
    expect(m.calls).toHaveLength(0);
    expect(m.order).toHaveLength(0);
  });

  it('503 while the schema is missing', async () => {
    m.schema.mockResolvedValue(false);
    await rejects(submitQuote(ACTOR, 5, input), 503);
  });

  it("404 when the quote is not this vendor's (pre-check and under the row lock)", async () => {
    m.replies[STATE_Q] = [];
    await rejects(submitQuote(ACTOR, 5, input), 404, /Quote not found/);
    m.replies[STATE_Q] = state();
    m.lock.mockResolvedValue(null);
    await rejects(submitQuote(ACTOR, 5, input), 404, /Quote not found/);
    expect(itemWrites()).toHaveLength(0);
    expect(m.order).toContain('rollback');
  });

  it('409 when the status does not allow submit (pre-check and under the row lock)', async () => {
    m.replies[STATE_Q] = state({ status: 'PENDING' });
    await rejects(submitQuote(ACTOR, 5, input), 409, /can't be changed now/);
    m.replies[STATE_Q] = state();
    m.lock.mockResolvedValue(locked({ status: 'APPROVED' }));
    await rejects(submitQuote(ACTOR, 5, input), 409, /can't be changed now/);
    expect(itemWrites()).toHaveLength(0);
  });

  it('409 on a stale revision', async () => {
    await rejects(submitQuote(ACTOR, 5, { ...input, expectedRevision: 0 }), 409, /Quotation changed/);
    expect(m.order).toEqual(['begin', 'applock', 'commit']);
    m.replies[STATE_Q] = state({ revision: 0 });
    m.lock.mockResolvedValue(locked({ revision: 1 }));
    await rejects(submitQuote(ACTOR, 5, { ...input, expectedRevision: 0 }), 409, /Quotation changed/);
    expect(itemWrites()).toHaveLength(0);
  });

  it('409 and rollback when the guarded UPDATE matches no row; the lock is still released', async () => {
    m.rowsAffected = 0;
    await rejects(submitQuote(ACTOR, 5, input), 409, /Quotation changed/);
    expect(m.order).toEqual(['begin', 'applock', 'begin', 'lock', 'rollback', 'commit']);
    expect(m.start).not.toHaveBeenCalled();
  });

  it('409 when the app lock times out — the guard is released and nothing else runs', async () => {
    m.lockRc = -1;
    await rejects(submitQuote(ACTOR, 5, input), 409, /Another change to this quote is in progress/);
    expect(m.order).toEqual(['begin', 'applock', 'commit']);
    // Only the unlocked scope read (kind/job of the quote) ran before the lock.
    expect(m.calls.filter((c) => !c.sql.includes('sp_getapplock')).map((c) => c.sql.includes(STATE_Q))).toEqual([true]);
  });

  it('lock pool acquire/begin failure (tarn TimeoutError) → 409 QuoteLockBusy "Busy", nothing runs', async () => {
    m.beginError = Object.assign(new Error('operation timed out for an unknown reason'), { name: 'TimeoutError' });
    const err = await submitQuote(ACTOR, 5, input).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(QuoteLockBusy);
    expect(err).toMatchObject({ status: 409, message: 'Busy — please try again' });
    expect(m.order).toEqual([]);
    expect(m.calls.filter((c) => !c.sql.includes(STATE_Q))).toHaveLength(0);
  });

  it('idempotent replay returns the current DTO without any write', async () => {
    m.replies[REPLAY_Q] = [{ action: 'SUBMIT' }];
    const dto = await submitQuote(ACTOR, 5, input);
    expect(dto.id).toBe(5);
    expect(m.order).toEqual(['begin', 'applock', 'commit']);
    expect(m.calls.some((c) => /INSERT|UPDATE|DELETE/.test(c.sql))).toBe(false);
    expect(m.start).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
    const replay = callsWith(REPLAY_Q)[0];
    expect(replay.sql).toContain('q.vendor_id = @vendorId');
    expect(replay.inputs).toMatchObject({ vendorId: 'v-1', key: KEY });
  });

  it('409 when the key was already used for a different action', async () => {
    m.replies[REPLAY_Q] = [{ action: 'WITHDRAW' }];
    await rejects(submitQuote(ACTOR, 5, input), 409, /different action/);
    expect(m.calls.some((c) => /INSERT|UPDATE|DELETE/.test(c.sql))).toBe(false);
  });

  it('a unique violation on the revision row rolls back and replays', async () => {
    m.revisionError = Object.assign(new Error('Violation of UNIQUE KEY'), { number: 2627 });
    const dto = await submitQuote(ACTOR, 5, input);
    expect(dto.id).toBe(5);
    expect(m.order).toEqual(['begin', 'applock', 'begin', 'lock', 'rollback', 'commit']);
    expect(m.start).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });

  it.each([1205, 1222])('SQL error %i (deadlock / lock timeout) in the data tx → 409 Busy', async (number) => {
    m.revisionError = Object.assign(new Error('Transaction was deadlocked'), { number });
    await rejects(submitQuote(ACTOR, 5, input), 409, /Busy — please try again/);
    expect(m.order.slice(-2)).toEqual(['rollback', 'commit']);
  });

  it('1205 surfaced via originalError.info is mapped too (withdraw)', async () => {
    m.replies[STATE_Q] = state({ status: 'PENDING', revision: 1 });
    m.lock.mockResolvedValue(locked({ status: 'PENDING', revision: 1 }));
    m.revisionError = Object.assign(new Error('x'), { originalError: { info: { number: 1205 } } });
    await rejects(withdrawQuote(ACTOR, 5, { expectedRevision: 1, idempotencyKey: KEY }), 409, /Busy/);
  });

  it('rethrows other DB errors after rollback and releases the lock', async () => {
    m.revisionError = new Error('deadlock');
    await expect(submitQuote(ACTOR, 5, input)).rejects.toThrow('deadlock');
    expect(m.order.slice(-2)).toEqual(['rollback', 'commit']);
  });

  it('every vendor-scoped quotation read used for the mutation also requires the job to be this vendor\'s', async () => {
    await submitQuote(ACTOR, 5, input);
    for (const frag of [STATE_Q, REPLAY_Q, 'SELECT q.id, q.quotation_ref']) {
      const reads = callsWith(frag);
      expect(reads.length).toBeGreaterThan(0);
      for (const c of reads) {
        expect(c.sql).toContain('INNER JOIN workshop_jobs wj ON wj.id = q.workshop_job_id');
        expect(c.sql).toContain('q.vendor_id = @vendorId AND wj.vendor_id = @vendorId');
      }
    }
  });

  it('404 once the vendor was replaced on the job (scoped reads find nothing)', async () => {
    m.replies[STATE_Q] = [];
    await rejects(submitQuote(ACTOR, 5, input), 404);
    expect(itemWrites()).toHaveLength(0);
  });

  it('never returns forbidden vendor keys', async () => {
    const dto = await submitQuote(ACTOR, 5, input);
    expect(JSON.stringify(dto)).not.toMatch(FORBIDDEN_VENDOR_KEYS);
  });
});

describe('submit / amend of a SUPPLEMENTARY quote', () => {
  const input = { lines: LINES, expectedRevision: 1, idempotencyKey: KEY };
  const JOB_READ = 'FROM workshop_jobs wj';
  const Q_READ = 'SELECT q.id, q.kind, q.status, q.released_by';
  beforeEach(() => {
    m.replies[STATE_Q] = state({ kind: 'SUPPLEMENTARY', status: 'REJECTED', initiator: 7 });
    m.replies[JOB_READ] = [{ id: 'wj-1', status: 'ONGOING', created_by_user_id: 9 }];
    m.replies[Q_READ] = [
      { id: 4, kind: 'ORIGINAL', status: 'APPROVED', released_by: 7 },
      { id: 5, kind: 'SUPPLEMENTARY', status: 'REJECTED', released_by: 7 },
    ];
    m.lock.mockImplementation(async () => { m.order.push('lock'); return locked({ kind: 'SUPPLEMENTARY', status: 'REJECTED' }); });
    m.replies['SELECT q.id, q.quotation_ref'] = [{ ...QUOTE_ROW, kind: 'SUPPLEMENTARY', subtotal: 280 }];
    m.approved.mockResolvedValue(900);
  });

  it('job app lock before quote app lock; in the tx only the quotation row is UPDLOCKed and the job is written last', async () => {
    await submitQuote(ACTOR, 5, input);
    expect(callsWith('sp_getapplock').map((c) => c.inputs.resource)).toEqual(['vendor-quote-job:wj-1', 'vendor-quote:5']);
    expect(m.order).toEqual(['begin', 'applock', 'applock', 'begin', 'lock', 'commit', 'start', 'commit']);
    expect(m.txPools).toEqual(['lock', 'write']);
    expect(m.calls.some((c) => /UPDLOCK|HOLDLOCK/.test(c.sql))).toBe(false);
    expect(callsWith(JOB_READ)).toHaveLength(1);
    const dataWrites = m.calls.filter((c) => /^\s*(INSERT|UPDATE|DELETE)/.test(c.sql));
    expect(dataWrites.at(-1)?.sql).toContain("SET status = 'ADDITIONAL_QUOTE'");
    expect(callsWith("SET status = 'ADDITIONAL_QUOTE'")[0].inputs).toMatchObject({ jobId: 'wj-1', vendorId: 'v-1' });
    expect(callsWith('quotation_status')).toHaveLength(0);
    expect(m.start).toHaveBeenCalledWith(expect.objectContaining({ processKey: 'GB_QUOTA_MGR' }));
  });

  it('409 when another supplementary on the job is already PENDING', async () => {
    m.replies[Q_READ] = [
      { id: 4, kind: 'ORIGINAL', status: 'APPROVED', released_by: 7 },
      { id: 5, kind: 'SUPPLEMENTARY', status: 'REJECTED', released_by: 7 },
      { id: 6, kind: 'SUPPLEMENTARY', status: 'PENDING', released_by: 7 },
    ];
    await rejects(submitQuote(ACTOR, 5, input), 409, /already waiting/);
    expect(itemWrites()).toHaveLength(0);
    expect(callsWith("SET status = 'ADDITIONAL_QUOTE'")).toHaveLength(0);
  });

  it.each(['COMPLETED', 'CANCELLED'])('409 "already closed" on a %s job — no line writes, job untouched', async (status) => {
    m.replies[JOB_READ] = [{ id: 'wj-1', status, created_by_user_id: 9 }];
    await rejects(submitQuote(ACTOR, 5, input), 409, /This job is already closed/);
    expect(itemWrites()).toHaveLength(0);
    expect(callsWith('UPDATE workshop_jobs')).toHaveLength(0);
    expect(m.start).not.toHaveBeenCalled();
  });

  it('the job status UPDATE never reopens a closed job', async () => {
    await submitQuote(ACTOR, 5, input);
    expect(callsWith("SET status = 'ADDITIONAL_QUOTE'")[0].sql).toContain("AND status NOT IN ('COMPLETED', 'CANCELLED')");
  });

  it('amending itself while PENDING is not blocked by its own row', async () => {
    m.replies[STATE_Q] = state({ kind: 'SUPPLEMENTARY', status: 'PENDING', revision: 2 });
    m.lock.mockResolvedValue(locked({ kind: 'SUPPLEMENTARY', status: 'PENDING', revision: 2 }));
    m.replies[Q_READ] = [
      { id: 4, kind: 'ORIGINAL', status: 'APPROVED', released_by: 7 },
      { id: 5, kind: 'SUPPLEMENTARY', status: 'PENDING', released_by: 7 },
    ];
    await expect(amendQuote(ACTOR, 5, { ...input, expectedRevision: 2 })).resolves.toMatchObject({ id: 5 });
    expect(callsWith("SET status = 'ADDITIONAL_QUOTE'")).toHaveLength(1);
  });
});

describe('amendQuote', () => {
  const input = { lines: LINES, expectedRevision: 2, idempotencyKey: KEY };
  beforeEach(() => {
    m.replies[STATE_Q] = state({ status: 'PENDING', revision: 2 });
    m.lock.mockImplementation(async () => { m.order.push('lock'); return locked({ status: 'PENDING', revision: 2 }); });
  });

  it('takes the quote lock, cancels the approval BEFORE the data transaction, routes, then releases', async () => {
    const dto = await amendQuote(ACTOR, 5, input);
    expect(m.order).toEqual(['begin', 'applock', 'cancel', 'begin', 'lock', 'commit', 'start', 'commit']);
    expect(m.cancel).toHaveBeenCalledWith({ objectType: 'QUOTATION', objectId: '5', reason: 'Amended by vendor Ali' });
    expect(callsWith('INSERT INTO quotation_revisions')[0].inputs).toMatchObject({ action: 'AMEND', revision: 3 });
    expect(m.start).toHaveBeenCalledTimes(1);
    expect(m.audit).toHaveBeenCalledWith('VENDOR_QUOTE_AMEND', expect.anything(), expect.any(String));
    expect(JSON.stringify(dto)).not.toMatch(FORBIDDEN_VENDOR_KEYS);
  });

  it('keeps the CCE markup on unchanged lines; changed lines start unpriced', async () => {
    m.replies['SELECT item_type, description, quantity, unit_price, markup_factor FROM quotation_items'] = [
      { item_type: 'material', description: ' brake  PADS ', quantity: 2, unit_price: 100, markup_factor: 1.5 },
      { item_type: 'labor', description: 'Fit pads', quantity: 1, unit_price: 70, markup_factor: 1.3 },
    ];
    await amendQuote(ACTOR, 5, input);
    const read = callsWith('markup_factor FROM quotation_items')[0];
    const del = callsWith('DELETE FROM quotation_items')[0];
    expect(m.calls.indexOf(read)).toBeLessThan(m.calls.indexOf(del));
    const inserts = callsWith('INSERT INTO quotation_items').map((c) => c.inputs);
    expect(inserts[0]).toMatchObject({ description: 'Brake pads', markupFactor: 1.5, customerUnitPrice: 150, customerTotal: 300 });
    // Fit pads: unit price changed 70 → 80, so its markup is not carried.
    expect(inserts[1]).toMatchObject({ description: 'Fit pads', markupFactor: null, customerUnitPrice: null, customerTotal: null });
  });

  it('an overflowing total → 400 before the approval is cancelled or anything is locked', async () => {
    const huge = [{ itemType: 'material', description: 'Engine', quantity: 99_999, unitPrice: 9_999_999.99 }];
    await rejects(amendQuote(ACTOR, 5, { ...input, lines: huge }), 400, /Line total too large/);
    expect(m.cancel).not.toHaveBeenCalled();
    expect(m.order).toEqual([]);
  });

  it('stale expectedRevision → 409 without cancelling the approval', async () => {
    await rejects(amendQuote(ACTOR, 5, { ...input, expectedRevision: 1 }), 409, /Quotation changed/);
    expect(m.cancel).not.toHaveBeenCalled();
    expect(m.order).toEqual(['begin', 'applock', 'commit']);
  });

  it('503 when the cancel fails — no data transaction, lock released', async () => {
    m.cancel.mockResolvedValue({ success: false, error: 'x' });
    await rejects(amendQuote(ACTOR, 5, input), 503, /Could not update the approval/);
    expect(m.order).toEqual(['begin', 'applock', 'commit']);
  });

  it.each(['APPROVED', 'REJECTED'])('409 "just decided" when nothing was open and the quote is now %s', async (status) => {
    let reads = 0;
    m.replies[STATE_Q] = () => state({ status: reads++ < 2 ? 'PENDING' : status, revision: 2 });
    m.cancel.mockImplementation(async () => { m.order.push('cancel'); return { success: true, data: null }; });
    await rejects(amendQuote(ACTOR, 5, input), 409, /just decided/);
    expect(m.order).toEqual(['begin', 'applock', 'cancel', 'commit']);
    expect(itemWrites()).toHaveLength(0);
  });

  it('continues when nothing was open but the quote is still PENDING (reconciler case)', async () => {
    m.cancel.mockResolvedValue({ success: true, data: null });
    await expect(amendQuote(ACTOR, 5, input)).resolves.toMatchObject({ id: 5 });
    expect(callsWith('INSERT INTO quotation_items')).toHaveLength(2);
  });

  it('a failure after a successful cancel restarts the approval and rethrows the original error', async () => {
    m.lock.mockResolvedValue(locked({ status: 'APPROVED', revision: 2 }));
    await rejects(amendQuote(ACTOR, 5, input), 409, /can't be changed now/);
    expect(m.cancel).toHaveBeenCalledTimes(1);
    expect(m.start).toHaveBeenCalledWith({ objectType: 'QUOTATION', objectId: '5', processKey: 'GB_QUOTA', initiatedBy: 7 });
    expect(itemWrites()).toHaveLength(0);
    expect(m.order.at(-1)).toBe('commit');
  });

  it('the restart is best-effort: its own failure never masks the original error', async () => {
    m.revisionError = new Error('deadlock');
    m.start.mockRejectedValue(new Error('engine down'));
    await expect(amendQuote(ACTOR, 5, input)).rejects.toThrow('deadlock');
    expect(m.start).toHaveBeenCalledTimes(1);
  });

  it('no restart when the quote is no longer PENDING after the failure', async () => {
    let reads = 0;
    m.replies[STATE_Q] = () => state({ status: reads++ < 2 ? 'PENDING' : 'APPROVED', revision: 2 });
    m.revisionError = new Error('deadlock');
    await expect(amendQuote(ACTOR, 5, input)).rejects.toThrow('deadlock');
    expect(m.start).not.toHaveBeenCalled();
  });
});

describe('withdrawQuote', () => {
  const input = { expectedRevision: 2, idempotencyKey: KEY, reason: 'Wrong part' };
  beforeEach(() => {
    m.replies[STATE_Q] = state({ status: 'PENDING', revision: 2 });
    m.lock.mockImplementation(async () => { m.order.push('lock'); return locked({ status: 'PENDING', revision: 2 }); });
    m.replies['SELECT q.id, q.quotation_ref'] = [{ ...QUOTE_ROW, status: 'WITHDRAWN', revision: 3 }];
  });

  it('cancels first under the quote lock, then withdraws with a revision row', async () => {
    const dto = await withdrawQuote(ACTOR, 5, input);
    expect(m.order).toEqual(['begin', 'applock', 'cancel', 'begin', 'lock', 'commit', 'commit']);
    expect(m.cancel).toHaveBeenCalledWith(expect.objectContaining({ reason: 'Withdrawn by vendor Ali' }));
    expect(callsWith("SET status = 'WITHDRAWN'")[0].inputs).toMatchObject({ id: 5, vendorId: 'v-1', rev: 2 });
    const rev = callsWith('INSERT INTO quotation_revisions')[0].inputs;
    expect(rev).toMatchObject({ action: 'WITHDRAW', revision: 3 });
    expect(JSON.parse(String(rev.snapshot))).toEqual({ reason: 'Wrong part' });
    expect(callsWith("status = 'ONGOING'")).toHaveLength(0);
    expect(m.start).not.toHaveBeenCalled();
    expect(dto.statusLabel).toBe('Withdrawn');
    expect(m.audit).toHaveBeenCalledWith('VENDOR_QUOTE_WITHDRAW', expect.objectContaining({ username: 'ali@abc' }), expect.any(String));
  });

  it('withdrawing a supplementary locks the job first and puts it back to ONGOING in the same transaction', async () => {
    m.replies[STATE_Q] = state({ kind: 'SUPPLEMENTARY', status: 'PENDING', revision: 2 });

    m.lock.mockImplementation(async () => { m.order.push('lock'); return locked({ kind: 'SUPPLEMENTARY', status: 'PENDING', revision: 2 }); });
    await withdrawQuote(ACTOR, 5, input);
    expect(callsWith('sp_getapplock').map((c) => c.inputs.resource)).toEqual(['vendor-quote-job:wj-1', 'vendor-quote:5']);
    expect(callsWith('FROM workshop_jobs wj')).toHaveLength(0);
    expect(m.calls.filter((c) => /^\s*(INSERT|UPDATE|DELETE)/.test(c.sql)).at(-1)?.sql).toContain("status = 'ONGOING'");
    const reset = callsWith("status = 'ONGOING'")[0];
    expect(reset.sql).toContain("status = 'ADDITIONAL_QUOTE'");
    expect(reset.inputs).toMatchObject({ jobId: 'wj-1', vendorId: 'v-1' });
    expect(m.order.slice(-2)).toEqual(['commit', 'commit']);
  });

  it('409 when just decided', async () => {
    let reads = 0;
    m.replies[STATE_Q] = () => state({ status: reads++ < 2 ? 'PENDING' : 'APPROVED', revision: 2 });
    m.cancel.mockResolvedValue({ success: true, data: null });
    await rejects(withdrawQuote(ACTOR, 5, input), 409, /just decided/);
  });

  it('stale revision → 409 without cancel; non-PENDING under the lock → 409 and approval restarted', async () => {
    await rejects(withdrawQuote(ACTOR, 5, { ...input, expectedRevision: 1 }), 409, /Quotation changed/);
    expect(m.cancel).not.toHaveBeenCalled();
    m.lock.mockResolvedValue(locked({ status: 'AWAITING_VENDOR', revision: 2 }));
    await rejects(withdrawQuote(ACTOR, 5, input), 409, /can't be changed now/);
    expect(m.start).toHaveBeenCalledTimes(1);
  });

  it('404 / 400 / 503 paths', async () => {
    m.replies[STATE_Q] = [];
    await rejects(withdrawQuote(ACTOR, 5, input), 404);
    await rejects(withdrawQuote(ACTOR, 5, { ...input, idempotencyKey: '' }), 400);
    await rejects(withdrawQuote(ACTOR, 5, { ...input, reason: 'x'.repeat(1001) }), 400);
    m.replies[STATE_Q] = state({ status: 'PENDING', revision: 2 });
    m.cancel.mockResolvedValue({ success: false });
    await rejects(withdrawQuote(ACTOR, 5, input), 503);
  });

  it('idempotent replay: no cancel, no writes; other-action key → 409', async () => {
    m.replies[REPLAY_Q] = [{ action: 'WITHDRAW' }];
    await withdrawQuote(ACTOR, 5, input);
    expect(m.cancel).not.toHaveBeenCalled();
    expect(m.order).toEqual(['begin', 'applock', 'commit']);
    m.replies[REPLAY_Q] = [{ action: 'AMEND' }];
    await rejects(withdrawQuote(ACTOR, 5, input), 409, /different action/);
    expect(m.cancel).not.toHaveBeenCalled();
  });
});

describe('saveDraft', () => {
  const input = { lines: [{ itemType: 'material', description: '' }], expectedRevision: 1 };

  it('stores incomplete lines without bumping the revision', async () => {
    const res = await saveDraft(ACTOR, 5, input);
    expect(res.revision).toBe(1);
    expect(Number.isNaN(Date.parse(res.savedAt))).toBe(false);
    const upd = callsWith('SET draft_json = @json')[0];
    expect(upd.sql).not.toContain('revision = revision + 1');
    expect(JSON.parse(String(upd.inputs.json))).toEqual([{ itemType: 'material', description: '' }]);
    expect(m.cancel).not.toHaveBeenCalled();
    expect(callsWith('sp_getapplock')[0].inputs).toMatchObject({ resource: 'vendor-quote:5' });
    expect(m.order).toEqual(['begin', 'applock', 'begin', 'lock', 'commit', 'commit']);
  });

  it('409 when another change holds the quote lock', async () => {
    m.lockRc = -1;
    await rejects(saveDraft(ACTOR, 5, input), 409, /in progress/);
    expect(callsWith('SET draft_json')).toHaveLength(0);
    expect(m.order).toEqual(['begin', 'applock', 'commit']);
  });

  it('400 when the draft is over 64 KB', async () => {
    const lines = Array.from({ length: 50 }, () => ({ description: 'x'.repeat(1400) }));
    await rejects(saveDraft(ACTOR, 5, { lines, expectedRevision: 1 }), 400, /too large/);
    expect(m.calls).toHaveLength(0);
  });

  it.each([
    ['not an array', { foo: 1 }],
    ['more than 50 lines', Array.from({ length: 51 }, () => ({}))],
    ['bad type', [{ itemType: 'markup' }]],
    ['negative price', [{ unitPrice: -1 }]],
  ])('400 when %s', async (_n, lines) => {
    await rejects(saveDraft(ACTOR, 5, { lines, expectedRevision: 1 }), 400);
  });

  it('404 / 409 paths', async () => {
    m.lock.mockResolvedValueOnce(null);
    await rejects(saveDraft(ACTOR, 5, input), 404);
    m.lock.mockResolvedValueOnce(locked({ status: 'PENDING' }));
    await rejects(saveDraft(ACTOR, 5, input), 409, /can't be changed now/);
    await rejects(saveDraft(ACTOR, 5, { ...input, expectedRevision: 4 }), 409, /Quotation changed/);
    m.rowsAffected = 0;
    await rejects(saveDraft(ACTOR, 5, input), 409);
    await rejects(saveDraft(ACTOR, 0, input), 404);
  });
});

describe('addSupplementary', () => {
  const input = { lines: BIG_LINES, idempotencyKey: KEY, notes: 'Found worn disc' };
  const JOB_LOCK = 'FROM workshop_jobs wj';
  const Q_LOCK = 'SELECT q.id, q.kind, q.status, q.released_by';
  const JOB_REPLAY = 'AND r.idempotency_key = @key';
  const setQuotes = (rows: Rows) => { m.replies[Q_LOCK] = rows; };

  beforeEach(() => {
    m.replies[JOB_LOCK] = [{ id: 'wj-1', status: 'ONGOING', created_by_user_id: 9, work_order_number: 'WO-1', vehicle_number: 'SGP1A', customer_name: 'Acme' }];
    setQuotes([{ id: 5, kind: 'ORIGINAL', status: 'APPROVED', released_by: 7 }]);
    m.replies['INSERT INTO quotations'] = [{ id: 77 }];
    m.replies['SELECT q.id, q.quotation_ref'] = [{ ...QUOTE_ROW, id: 77, kind: 'SUPPLEMENTARY', subtotal: 1500 }];
    m.approved.mockResolvedValue(400);
  });

  it('inserts a PENDING supplementary, flags the job, records the revision, routes cumulatively', async () => {
    const dto = await addSupplementary(ACTOR, 'wj-1', input);
    expect(dto).toMatchObject({ id: 77, kind: 'SUPPLEMENTARY' });
    const ins = callsWith('INSERT INTO quotations')[0];
    expect(ins.sql).toContain("'SUPPLEMENTARY'");
    expect(ins.inputs).toMatchObject({ jobId: 'wj-1', vendorId: 'v-1', subtotal: 1500, releasedBy: 7, notes: 'Found worn disc' });
    expect(callsWith('INSERT INTO quotation_items')[0].inputs).toMatchObject({ quotationId: 77, totalPrice: 1500 });
    expect(callsWith("SET status = 'ADDITIONAL_QUOTE'")[0].inputs).toMatchObject({ jobId: 'wj-1', vendorId: 'v-1' });
    expect(callsWith('INSERT INTO quotation_revisions')[0].inputs).toMatchObject({ quotationId: 77, revision: 1, action: 'SUPPLEMENTARY', key: KEY });
    expect(m.order).toEqual(['begin', 'applock', 'begin', 'commit', 'start', 'commit']);
    expect(callsWith('sp_getapplock').map((c) => c.inputs.resource)).toEqual(['vendor-quote-job:wj-1']);
    expect(m.txPools).toEqual(['lock', 'write']);
    expect(m.calls.some((c) => /UPDLOCK|HOLDLOCK/.test(c.sql))).toBe(false);
    const writes = m.calls.filter((c) => /^\s*(INSERT|UPDATE|DELETE)/.test(c.sql));
    expect(writes[0].sql).toContain('INSERT INTO quotations');
    expect(writes.at(-1)?.sql).toContain("SET status = 'ADDITIONAL_QUOTE'");
    expect(m.approved).toHaveBeenCalledWith('v-1', 'wj-1');
    expect(m.start).toHaveBeenCalledWith({ objectType: 'QUOTATION', objectId: '77', processKey: 'GB_QUOTA_MGR', initiatedBy: 7 });
    expect(m.audit).toHaveBeenCalledWith('VENDOR_QUOTE_SUPPLEMENTARY', expect.anything(), expect.any(String));
    expect(JSON.stringify(dto)).not.toMatch(FORBIDDEN_VENDOR_KEYS);
  });

  it('cumulative routing: small supplementary on a large approved job goes to the manager', async () => {
    m.replies['SELECT q.id, q.quotation_ref'] = [{ ...QUOTE_ROW, id: 77, kind: 'SUPPLEMENTARY', subtotal: 200 }];
    m.approved.mockResolvedValue(900);
    await addSupplementary(ACTOR, 'wj-1', { ...input, lines: [{ itemType: 'labor', description: 'x', quantity: 1, unitPrice: 200 }] });
    expect(m.start).toHaveBeenCalledWith(expect.objectContaining({ processKey: 'GB_QUOTA_MGR' }));
    m.approved.mockResolvedValue(500);
    m.start.mockClear();
    await addSupplementary(ACTOR, 'wj-1', { ...input, lines: [{ itemType: 'labor', description: 'x', quantity: 1, unitPrice: 200 }] });
    expect(m.start).toHaveBeenCalledWith(expect.objectContaining({ processKey: 'GB_QUOTA' }));
  });

  it('uses the job creator when the original has no releaser; none → no start, no throw', async () => {
    setQuotes([{ id: 5, kind: 'ORIGINAL', status: 'APPROVED', released_by: null }]);
    await addSupplementary(ACTOR, 'wj-1', input);
    expect(m.start).toHaveBeenCalledWith(expect.objectContaining({ initiatedBy: 9 }));
    m.start.mockClear();
    m.replies[JOB_LOCK] = [{ id: 'wj-1', status: 'ONGOING', created_by_user_id: null }];
    await expect(addSupplementary(ACTOR, 'wj-1', input)).resolves.toMatchObject({ id: 77 });
    expect(m.start).not.toHaveBeenCalled();
  });

  it("404 when the job is not this vendor's", async () => {
    m.replies[JOB_LOCK] = [];
    await rejects(addSupplementary(ACTOR, 'wj-1', input), 404);
    expect(callsWith(JOB_LOCK)[0].sql).toContain('wj.vendor_id = @vendorId');
    await rejects(addSupplementary(ACTOR, '', input), 404);
  });

  it('409 without an approved original', async () => {
    setQuotes([{ id: 5, kind: 'ORIGINAL', status: 'PENDING', released_by: 7 }]);
    await rejects(addSupplementary(ACTOR, 'wj-1', input), 409, /approved quote first/);
    expect(callsWith('INSERT INTO quotations')).toHaveLength(0);
  });

  it('409 when a supplementary is already waiting', async () => {
    setQuotes([
      { id: 5, kind: 'ORIGINAL', status: 'APPROVED', released_by: 7 },
      { id: 6, kind: 'SUPPLEMENTARY', status: 'PENDING', released_by: 7 },
    ]);
    await rejects(addSupplementary(ACTOR, 'wj-1', input), 409, /already waiting/);
    expect(m.order).toContain('rollback');
  });

  it('409 when the job is closed', async () => {
    m.replies[JOB_LOCK] = [{ id: 'wj-1', status: 'COMPLETED', created_by_user_id: 9 }];
    await rejects(addSupplementary(ACTOR, 'wj-1', input), 409, /closed/);
  });

  it('400 on bad lines or key, before any DB call', async () => {
    await rejects(addSupplementary(ACTOR, 'wj-1', { ...input, lines: [] }), 400);
    await rejects(addSupplementary(ACTOR, 'wj-1', { ...input, idempotencyKey: 'nope' }), 400);
    expect(m.calls).toHaveLength(0);
  });

  it('idempotent replay under the job lock returns the first quotation with no writes', async () => {
    m.replies[JOB_REPLAY] = [{ quotation_id: 77, action: 'SUPPLEMENTARY' }];
    setQuotes([
      { id: 5, kind: 'ORIGINAL', status: 'APPROVED', released_by: 7 },
      { id: 77, kind: 'SUPPLEMENTARY', status: 'PENDING', released_by: 7 },
    ]);
    const dto = await addSupplementary(ACTOR, 'wj-1', input);
    expect(dto.id).toBe(77);
    expect(m.calls.some((c) => /INSERT|UPDATE|DELETE/.test(c.sql))).toBe(false);
    expect(m.start).not.toHaveBeenCalled();
    expect(callsWith(JOB_REPLAY)[0].sql).toContain('q.vendor_id = @vendorId');
  });

  it('409 when the key was already used for a different action on this job', async () => {
    m.replies[JOB_REPLAY] = [{ quotation_id: 5, action: 'SUBMIT' }];
    await rejects(addSupplementary(ACTOR, 'wj-1', input), 409, /different action/);
    expect(callsWith('INSERT INTO quotations')).toHaveLength(0);
  });

  it('a unique violation on the revision row rolls back and replays the winner', async () => {
    let n = 0;
    m.replies[JOB_REPLAY] = () => (n++ === 0 ? [] : [{ quotation_id: 77, action: 'SUPPLEMENTARY' }]);
    m.revisionError = Object.assign(new Error('dup'), { number: 2601 });
    const dto = await addSupplementary(ACTOR, 'wj-1', input);
    expect(dto.id).toBe(77);
    expect(m.order).toEqual(['begin', 'applock', 'begin', 'rollback', 'commit']);
    expect(m.start).not.toHaveBeenCalled();
  });
});
