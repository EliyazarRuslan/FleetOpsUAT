import { describe, it, expect, vi, beforeEach } from 'vitest';

type Call = { sql: string; inputs: Record<string, unknown> };

const m = vi.hoisted(() => ({
  calls: [] as Call[],
  /** Recordset per SQL fragment; first matching key wins. */
  replies: {} as Record<string, Record<string, unknown>[]>,
  commit: vi.fn(),
  rollback: vi.fn(),
  hasSchema: vi.fn(),
  sync: vi.fn(),
  notify: vi.fn(),
  enabled: vi.fn(),
  failOn: null as { frag: string; error: unknown } | null,
  beginError: null as unknown,
}));

function reply(q: string): Record<string, unknown>[] {
  const key = Object.keys(m.replies).find((k) => q.includes(k));
  return key ? m.replies[key] : [];
}

vi.mock('@/lib/db', () => {
  class Request {
    inputs: Record<string, unknown> = {};
    input(name: string, _t: unknown, v: unknown) { this.inputs[name] = v; return this; }
    async query(q: string) {
      m.calls.push({ sql: q, inputs: this.inputs });
      if (m.failOn && q.includes(m.failOn.frag)) throw m.failOn.error;
      return { recordset: reply(q), rowsAffected: [1] };
    }
  }
  class Transaction {
    tag: string;
    constructor(pool: { tag: string }) { this.tag = pool.tag; }
    begin = async () => { if (this.tag === 'lock' && m.beginError) throw m.beginError; };
    commit = () => m.commit(this.tag);
    rollback = () => m.rollback(this.tag);
  }
  return {
    getPool: vi.fn(async () => ({ tag: 'write', request: () => new Request() })),
    getLockPool: vi.fn(async () => ({ tag: 'lock', request: () => new Request() })),
    sql: {
      Transaction,
      Request,
      NVarChar: (n: number) => `NVarChar(${n})`, VarChar: (n: number) => `VarChar(${n})`, Int: 'Int',
    },
  };
});
vi.mock('./schema', () => ({ hasVendorPortalSchema: m.hasSchema }));
vi.mock('./session', () => ({ vendorPortalEnabled: m.enabled }));
vi.mock('./notify', () => ({ notifyVendorReleased: m.notify }));
vi.mock('@/server/sync/detailingToWorkshop', () => ({ syncDetailingToWorkshop: m.sync }));

import { assignVendor, normaliseVendorName, releaseToVendor, resolveVendorByName, ReleaseError } from './release';

const JOB = { id: 'wj-1', vendor_id: null, workshop_name: 'ABC Motor', work_order_number: 'WO1', vehicle_number: 'SGP1234A', customer_name: 'Acme' };
const VENDORS = [{ id: 'v-abc', name: 'ABC Motor Pte Ltd' }, { id: 'v-xyz', name: 'XYZ Auto' }];
const inserts = () => m.calls.filter((c) => c.sql.includes('INSERT INTO quotations'));
const ARGS = { detailingJobId: 'dj-1', workshopName: 'abc  motor', releasedBy: 7 };

beforeEach(() => {
  vi.clearAllMocks();
  m.calls.length = 0;
  m.replies = {
    'FROM fc_detailing_jobs': [{ vehicle_number: ' sgp1234a ' }],
    'sp_getapplock': [{ rc: 0 }],
    'FROM workshop_jobs wj': [JOB],
    'FROM fc_vendors': VENDORS,
    'INSERT INTO quotations': [{ id: 55 }],
  };
  m.failOn = null;
  m.beginError = null;
  m.hasSchema.mockResolvedValue(true);
  m.enabled.mockReturnValue(true);
  m.sync.mockResolvedValue({ action: 'create', workshopJobId: 'wj-1' });
  m.notify.mockResolvedValue(undefined);
  m.commit.mockResolvedValue(undefined);
  m.rollback.mockResolvedValue(undefined);
});

describe('normaliseVendorName / resolveVendorByName', () => {
  it.each([
    ['ABC Motor Pte Ltd', 'abc  motor'],
    ['A.B.C. Motor', 'abc motor'],
    ['ABC Motor Pte. Ltd.', 'ABC MOTOR'],
    ['ABC Motor Private Limited', 'abc motor ltd'],
    ['ABC Motor Co Pte Ltd', 'abc motor llp'],
  ])('%s ↔ %s', (a, b) => {
    expect(normaliseVendorName(a)).toBe(normaliseVendorName(b));
    expect(normaliseVendorName(a)).toBe('abc motor');
  });

  it('never strips a name down to nothing', () => {
    expect(normaliseVendorName('Ltd')).toBe('ltd');
    expect(normaliseVendorName(null)).toBe('');
  });

  it('matches exactly one vendor', () => {
    expect(resolveVendorByName('abc motor', VENDORS)).toBe('v-abc');
    expect(resolveVendorByName('abc motors', VENDORS)).toBeNull();
    expect(resolveVendorByName('', VENDORS)).toBeNull();
  });

  it('two vendors normalising equal → ambiguous → null', () => {
    expect(resolveVendorByName('ABC Motor', [...VENDORS, { id: 'v-abc2', name: 'A.B.C. Motor Ltd' }])).toBeNull();
  });
});

describe('releaseToVendor', () => {
  it('skips (no sync, no tx) until the schema exists', async () => {
    m.hasSchema.mockResolvedValue(false);
    expect(await releaseToVendor(ARGS)).toEqual({ kind: 'SKIPPED', reason: 'schema' });
    expect(m.sync).not.toHaveBeenCalled();
    expect(m.calls).toHaveLength(0);
  });

  it('skips when the sync yields no workshop job', async () => {
    m.sync.mockResolvedValue({ action: 'skip', reason: 'vehicle_number or send_to_workshop empty' });
    expect(await releaseToVendor(ARGS)).toEqual({ kind: 'SKIPPED', reason: 'vehicle_number or send_to_workshop empty' });
    expect(inserts()).toHaveLength(0);
    expect(m.commit.mock.calls).toEqual([['lock']]);
  });

  it('global lock order: vehicle lock → sync → job app lock (lock pool) → data tx; guard released last', async () => {
    await releaseToVendor(ARGS);
    const locks = m.calls.filter((c) => c.sql.includes('sp_getapplock'));
    expect(locks[0].sql).toContain("@LockOwner = 'Transaction'");
    expect(locks.map((c) => c.inputs)).toEqual([
      { resource: 'vendor-release:SGP1234A', timeout: 10_000 },
      { resource: 'vendor-quote-job:wj-1', timeout: 3_000 },
    ]);
    const firstLockAt = m.calls.indexOf(locks[0]);
    expect(m.calls.slice(0, firstLockAt).some((c) => c.sql.includes('workshop_jobs'))).toBe(false);
    const syncAt = m.sync.mock.invocationCallOrder[0];
    expect(m.calls.indexOf(locks[1])).toBeGreaterThan(firstLockAt);
    expect(m.commit.mock.calls).toEqual([['write'], ['lock']]);
    expect(syncAt).toBeLessThan(m.commit.mock.invocationCallOrder[0]);
  });

  it('never range-locks: no HOLDLOCK; only the ORIGINAL quotation row is UPDLOCKed; job row written last', async () => {
    m.replies['FROM workshop_jobs wj'] = [{ ...JOB, vendor_id: null }];
    await releaseToVendor(ARGS);
    expect(m.calls.some((c) => c.sql.includes('HOLDLOCK'))).toBe(false);
    expect(m.calls.filter((c) => c.sql.includes('UPDLOCK')).every((c) => c.sql.includes('FROM quotations q WITH (UPDLOCK, ROWLOCK)'))).toBe(true);
    const writes = m.calls.filter((c) => /^\s*(INSERT|UPDATE|DELETE)/.test(c.sql));
    expect(writes.at(-1)?.sql).toContain('UPDATE workshop_jobs SET vendor_id');
  });

  it.each([1205, 1222])('SQL %i in the data tx → SKIPPED busy (logged, nothing notified)', async (number) => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.failOn = { frag: 'INSERT INTO quotations', error: Object.assign(new Error('deadlock'), { number }) };
    expect(await releaseToVendor(ARGS)).toEqual({ kind: 'SKIPPED', reason: 'busy' });
    expect(m.rollback).toHaveBeenCalledWith('write');
    expect(m.notify).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('lock pool unavailable (begin/acquire throws) → SKIPPED busy, no sync', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.beginError = Object.assign(new Error('operation timed out for an unknown reason'), { name: 'TimeoutError' });
    expect(await releaseToVendor(ARGS)).toEqual({ kind: 'SKIPPED', reason: 'busy' });
    expect(m.sync).not.toHaveBeenCalled();
    expect(m.commit).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('locks on the detailing job id when the job has no plate', async () => {
    m.replies['FROM fc_detailing_jobs'] = [];
    await releaseToVendor(ARGS);
    expect(m.calls.find((c) => c.sql.includes('sp_getapplock'))?.inputs.resource).toBe('vendor-release:dj-1');
  });

  it('lock timeout → SKIPPED busy, logged, no sync and no writes', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.replies['sp_getapplock'] = [{ rc: -1 }];
    expect(await releaseToVendor(ARGS)).toEqual({ kind: 'SKIPPED', reason: 'busy' });
    expect(m.sync).not.toHaveBeenCalled();
    expect(inserts()).toHaveLength(0);
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('release busy'), expect.any(Error));
    spy.mockRestore();
  });

  it('a reused active job resolves the vendor by its own workshop name', async () => {
    m.sync.mockResolvedValue({ action: 'update', workshopJobId: 'wj-1' });
    expect(await releaseToVendor({ ...ARGS, workshopName: 'XYZ Auto' })).toMatchObject({ kind: 'RELEASED', vendorId: 'v-abc' });
  });

  it('a newly created job resolves the vendor by the name the CCR gave', async () => {
    expect(await releaseToVendor({ ...ARGS, workshopName: 'XYZ Auto' })).toMatchObject({ kind: 'RELEASED', vendorId: 'v-xyz' });
  });

  it('releases: locks the job, sets the vendor, inserts an empty AWAITING_VENDOR original, notifies after commit', async () => {
    expect(await releaseToVendor(ARGS)).toEqual({ kind: 'RELEASED', quotationId: 55, vendorId: 'v-abc' });
    expect(m.calls.some((c) => c.sql.includes('UPDATE workshop_jobs SET vendor_id') && c.inputs.vendorId === 'v-abc')).toBe(true);
    const [ins] = inserts();
    expect(ins.sql).toContain("'AWAITING_VENDOR'");
    expect(ins.sql).toContain("'ORIGINAL'");
    expect(ins.inputs).toMatchObject({ jobId: 'wj-1', vendorId: 'v-abc', releasedBy: 7, regno: 'SGP1234A', woNum: 'WO1' });
    expect(String(ins.inputs.ref)).toMatch(/^Q-\d{6}-[0-9A-F]{4}$/);
    expect(m.calls.some((c) => c.sql.includes('quotation_revisions'))).toBe(false);
    expect(m.notify).toHaveBeenCalledWith({ quotationId: 55, vendorId: 'v-abc', vehicleNumber: 'SGP1234A', workshopJobId: 'wj-1' });
    expect(m.commit.mock.invocationCallOrder[0]).toBeLessThan(m.notify.mock.invocationCallOrder[0]);
    expect(m.sync.mock.invocationCallOrder[0]).toBeLessThan(m.commit.mock.invocationCallOrder[0]);
  });

  it('is idempotent: a live ORIGINAL quotation → ALREADY_RELEASED, no insert, no notify', async () => {
    m.replies['FROM quotations q'] = [{ id: 9, status: 'PENDING', vendor_id: 'v-abc' }];
    expect(await releaseToVendor(ARGS)).toEqual({ kind: 'ALREADY_RELEASED', quotationId: 9 });
    expect(inserts()).toHaveLength(0);
    expect(m.commit.mock.calls).toEqual([['write'], ['lock']]);
    expect(m.notify).not.toHaveBeenCalled();
  });

  it('a WITHDRAWN original is still the job original: ALREADY_RELEASED, never a second ORIGINAL', async () => {
    m.replies['FROM quotations q'] = [{ id: 9, status: 'WITHDRAWN', vendor_id: 'v-abc' }];
    expect(await releaseToVendor(ARGS)).toEqual({ kind: 'ALREADY_RELEASED', quotationId: 9 });
    expect(inserts()).toHaveLength(0);
    const find = m.calls.find((c) => c.sql.includes("q.kind = 'ORIGINAL'"));
    expect(find?.sql).not.toContain('WITHDRAWN');
  });

  it('VENDOR_NOT_SET creates no quotation and touches no vendor link', async () => {
    const res = await releaseToVendor({ ...ARGS, workshopName: 'Unknown Garage' });
    expect(res).toEqual({ kind: 'VENDOR_NOT_SET', workshopJobId: 'wj-1' });
    expect(inserts()).toHaveLength(0);
    expect(m.calls.some((c) => c.sql.includes('UPDATE workshop_jobs'))).toBe(false);
    expect(m.notify).not.toHaveBeenCalled();
  });

  it('keeps an already-linked active vendor over the typed name', async () => {
    m.replies['FROM workshop_jobs wj'] = [{ ...JOB, vendor_id: 'v-xyz' }];
    expect(await releaseToVendor(ARGS)).toMatchObject({ kind: 'RELEASED', vendorId: 'v-xyz' });
    expect(m.calls.some((c) => c.sql.includes('UPDATE workshop_jobs'))).toBe(false);
  });

  it('falls back to the workshop job name when no name is passed', async () => {
    expect(await releaseToVendor({ ...ARGS, workshopName: null })).toMatchObject({ vendorId: 'v-abc' });
  });

  it('still releases with the portal switched off, but sends nothing', async () => {
    m.enabled.mockReturnValue(false);
    expect(await releaseToVendor(ARGS)).toMatchObject({ kind: 'RELEASED' });
    expect(m.notify).not.toHaveBeenCalled();
  });

  it('a failing notification does not change the result', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.notify.mockRejectedValue(new Error('smtp down'));
    expect(await releaseToVendor(ARGS)).toMatchObject({ kind: 'RELEASED' });
    await new Promise((r) => setTimeout(r, 0));
    expect(spy).toHaveBeenCalledWith('[vendor-portal] release notify failed:', expect.any(Error));
    spy.mockRestore();
  });

  it('rolls back and rethrows when a statement fails', async () => {
    m.replies['INSERT INTO quotations'] = [];
    await expect(releaseToVendor(ARGS)).rejects.toThrow('Quotation insert returned no id');
    expect(m.rollback.mock.calls).toEqual([['write']]);
    expect(m.commit.mock.calls).toEqual([['lock']]);
    expect(m.notify).not.toHaveBeenCalled();
  });
});

describe('assignVendor', () => {
  const A = { workshopJobId: 'wj-1', vendorId: 'v-xyz', actorUserId: 3 };

  it('takes only the job app lock, from the lock pool, and writes the job row last', async () => {
    await assignVendor(A);
    expect(m.calls.filter((c) => c.sql.includes('sp_getapplock')).map((c) => c.inputs.resource)).toEqual(['vendor-quote-job:wj-1']);
    expect(m.calls.some((c) => c.sql.includes('HOLDLOCK'))).toBe(false);
    const writes = m.calls.filter((c) => /^\s*(INSERT|UPDATE|DELETE)/.test(c.sql));
    expect(writes.map((c) => c.sql.includes('workshop_jobs'))).toEqual([false, true]);
    expect(m.commit.mock.calls).toEqual([['write'], ['lock']]);
  });

  it.each([
    ['1205 deadlock', () => { m.failOn = { frag: 'INSERT INTO quotations', error: Object.assign(new Error('x'), { number: 1205 }) }; }],
    ['app lock timeout', () => { m.replies['sp_getapplock'] = [{ rc: -1 }]; }],
    ['lock pool timeout', () => { m.beginError = new Error('TimeoutError'); }],
  ])('%s → 409 Busy', async (_n, arrange) => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    arrange();
    const err = await assignVendor(A).catch((e) => e);
    expect(err).toBeInstanceOf(ReleaseError);
    expect(err).toMatchObject({ status: 409, message: 'Busy — please try again' });
    spy.mockRestore();
  });

  it('409 once the quote was submitted', async () => {
    m.replies['FROM quotations q'] = [{ id: 9, status: 'PENDING', vendor_id: 'v-abc' }];
    await expect(assignVendor(A)).rejects.toMatchObject({ status: 409, message: 'Quote already submitted — cannot change the vendor' });
    expect(m.rollback).toHaveBeenCalledOnce();
  });

  it('404 for a vendor that is not an active WORKSHOP vendor', async () => {
    const err = await assignVendor({ ...A, vendorId: 'v-tow' }).catch((e) => e);
    expect(err).toBeInstanceOf(ReleaseError);
    expect(err.status).toBe(404);
  });

  it('404 for a missing job', async () => {
    m.replies['FROM workshop_jobs wj'] = [];
    await expect(assignVendor(A)).rejects.toMatchObject({ status: 404 });
  });

  it('moves an AWAITING_VENDOR quotation to the new vendor and notifies it', async () => {
    m.replies['FROM quotations q'] = [{ id: 9, status: 'AWAITING_VENDOR', vendor_id: 'v-abc' }];
    expect(await assignVendor(A)).toEqual({ kind: 'RELEASED', quotationId: 9, vendorId: 'v-xyz' });
    const moved = m.calls.find((c) => /UPDATE quotations\s+SET/.test(c.sql) && c.inputs.id === 9);
    expect(moved?.inputs.vendorId).toBe('v-xyz');
    // The previous vendor's draft never reaches the new vendor.
    expect(moved?.sql).toMatch(/draft_json = CASE WHEN vendor_id = @vendorId THEN draft_json ELSE NULL END/);
    expect(moved?.sql).toContain("status = 'AWAITING_VENDOR'");
    expect(inserts()).toHaveLength(0);
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ vendorId: 'v-xyz', quotationId: 9 }));
  });

  it('re-points a WITHDRAWN original to the new vendor as an empty AWAITING_VENDOR quote (no second ORIGINAL)', async () => {
    m.replies['FROM quotations q'] = [{ id: 9, status: 'WITHDRAWN', vendor_id: 'v-abc' }];
    expect(await assignVendor(A)).toEqual({ kind: 'RELEASED', quotationId: 9, vendorId: 'v-xyz' });
    expect(inserts()).toHaveLength(0);
    const writes = m.calls.filter((c) => /^\s*(INSERT|UPDATE|DELETE)/.test(c.sql));
    expect(writes.map((c) => c.sql.trim().split(/\s+/).slice(0, 3).join(' '))).toEqual([
      'DELETE FROM quotation_items', 'UPDATE quotations SET', 'UPDATE workshop_jobs SET',
    ]);
    const repoint = writes[1];
    expect(repoint.inputs).toEqual({ id: 9, vendorId: 'v-xyz' });
    expect(repoint.sql).toMatch(/status = 'AWAITING_VENDOR', revision = revision \+ 1, draft_json = NULL/);
    expect(repoint.sql).toContain("status = 'WITHDRAWN'");
    expect(repoint.sql).toContain('pdf_url = NULL');
    expect(m.calls.some((c) => c.sql.includes('quotation_revisions'))).toBe(false);
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ vendorId: 'v-xyz', quotationId: 9 }));
  });

  it('a WITHDRAWN original kept on the same vendor changes nothing', async () => {
    m.replies['FROM workshop_jobs wj'] = [{ ...JOB, vendor_id: 'v-xyz' }];
    m.replies['FROM quotations q'] = [{ id: 9, status: 'WITHDRAWN', vendor_id: 'v-xyz' }];
    expect(await assignVendor(A)).toMatchObject({ quotationId: 9 });
    expect(m.calls.some((c) => /^\s*(INSERT|UPDATE|DELETE)/.test(c.sql))).toBe(false);
    expect(m.notify).not.toHaveBeenCalled();
  });

  it.each(['APPROVED', 'REJECTED'])('409 for a %s original', async (status) => {
    m.replies['FROM quotations q'] = [{ id: 9, status, vendor_id: 'v-abc' }];
    await expect(assignVendor(A)).rejects.toMatchObject({ status: 409 });
    expect(inserts()).toHaveLength(0);
  });

  it('creates the quotation when none exists, released by the actor', async () => {
    expect(await assignVendor(A)).toEqual({ kind: 'RELEASED', quotationId: 55, vendorId: 'v-xyz' });
    expect(inserts()[0].inputs).toMatchObject({ vendorId: 'v-xyz', releasedBy: 3 });
  });

  it('re-picking the same vendor changes nothing and sends nothing', async () => {
    m.replies['FROM workshop_jobs wj'] = [{ ...JOB, vendor_id: 'v-xyz' }];
    m.replies['FROM quotations q'] = [{ id: 9, status: 'AWAITING_VENDOR', vendor_id: 'v-xyz' }];
    expect(await assignVendor(A)).toMatchObject({ quotationId: 9 });
    expect(m.calls.some((c) => c.sql.startsWith('UPDATE'))).toBe(false);
    expect(m.notify).not.toHaveBeenCalled();
  });

  it('503 until the schema exists', async () => {
    m.hasSchema.mockResolvedValue(false);
    await expect(assignVendor(A)).rejects.toMatchObject({ status: 503 });
  });
});
