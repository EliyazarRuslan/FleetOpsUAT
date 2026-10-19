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
      return { recordset: reply(q), rowsAffected: [1] };
    }
  }
  return {
    getPool: vi.fn(async () => ({ request: () => new Request() })),
    sql: {
      Transaction: class { begin = vi.fn(async () => {}); commit = m.commit; rollback = m.rollback; },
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
    'sp_getapplock': [{ result: 0 }],
    'FROM workshop_jobs wj': [JOB],
    'FROM fc_vendors': VENDORS,
    'INSERT INTO quotations': [{ id: 55 }],
  };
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
    expect(m.commit).toHaveBeenCalledOnce();
  });

  it('takes a transaction-owned per-vehicle applock before the sync; commit releases it', async () => {
    await releaseToVendor(ARGS);
    const lock = m.calls.find((c) => c.sql.includes('sp_getapplock'));
    expect(lock?.sql).toContain("@LockOwner = 'Transaction'");
    expect(lock?.inputs).toMatchObject({ resource: 'vendor-release:SGP1234A', timeout: 10_000 });
    const lockAt = m.calls.indexOf(lock!);
    expect(m.calls.slice(0, lockAt).some((c) => c.sql.includes('workshop_jobs'))).toBe(false);
    expect(m.sync).toHaveBeenCalledOnce();
    expect(m.commit).toHaveBeenCalledOnce();
    expect(m.sync.mock.invocationCallOrder[0]).toBeLessThan(m.commit.mock.invocationCallOrder[0]);
  });

  it('locks on the detailing job id when the job has no plate', async () => {
    m.replies['FROM fc_detailing_jobs'] = [];
    await releaseToVendor(ARGS);
    expect(m.calls.find((c) => c.sql.includes('sp_getapplock'))?.inputs.resource).toBe('vendor-release:dj-1');
  });

  it('lock timeout → SKIPPED busy, logged, no sync and no writes', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.replies['sp_getapplock'] = [{ result: -1 }];
    expect(await releaseToVendor(ARGS)).toEqual({ kind: 'SKIPPED', reason: 'busy' });
    expect(m.sync).not.toHaveBeenCalled();
    expect(inserts()).toHaveLength(0);
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('release busy'));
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
    expect(m.calls.find((c) => c.sql.includes('FROM workshop_jobs wj'))?.sql).toContain('UPDLOCK, HOLDLOCK');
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
    expect(m.commit).toHaveBeenCalledOnce();
    expect(m.notify).not.toHaveBeenCalled();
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
    expect(m.rollback).toHaveBeenCalledOnce();
    expect(m.commit).not.toHaveBeenCalled();
    expect(m.notify).not.toHaveBeenCalled();
  });
});

describe('assignVendor', () => {
  const A = { workshopJobId: 'wj-1', vendorId: 'v-xyz', actorUserId: 3 };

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
