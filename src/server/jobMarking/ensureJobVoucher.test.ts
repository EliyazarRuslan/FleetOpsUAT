import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  calls: [] as string[],
  sqlText: '',
  tx: null as unknown,
  lockResult: 0 as number | Error,
  draftRows: [] as unknown[],
  partnerRows: [] as unknown[],
  voidUnsignedDraft: vi.fn(),
  audit: vi.fn(),
  begin: vi.fn(),
  txPools: [] as unknown[],
  requestTx: [] as unknown[],
  lockPool: { name: 'lock' },
  writePool: { name: 'write' },
  commit: vi.fn(),
  rollback: vi.fn(),
  createVoucherForm: vi.fn(),
  withJobFacts: vi.fn(),
  readQuery: vi.fn(),
  readInputs: [] as [string, unknown][],
  prepare: vi.fn(),
}));

vi.mock('@/lib/db', () => {
  class Request {
    constructor(tx?: unknown) { if (tx) m.requestTx.push(tx); }
    input() { return this; }
    async query(text: string) {
      m.sqlText = text;
      if (text.includes('sp_getapplock')) {
        m.calls.push('applock');
        if (m.lockResult instanceof Error) throw m.lockResult;
        return { recordset: [{ result: m.lockResult }] };
      }
      if (text.includes("status IN ('DRAFT', 'SIGNED')")) {
        m.calls.push('partners');
        return { recordset: m.partnerRows };
      }
      m.calls.push('select');
      return { recordset: m.draftRows };
    }
  }
  class Transaction {
    constructor(pool: unknown) { m.txPools.push(pool); m.tx = this; }
    begin = m.begin;
    commit = m.commit;
    rollback = m.rollback;
  }
  const pool = Object.assign(m.writePool, { request: () => new Request() });
  return {
    getPool: async () => pool,
    getLockPool: async () => m.lockPool,
    getReadPool: async () => ({
      request: () => ({
        input(name: string, _type: unknown, value: unknown) { m.readInputs.push([name, value]); return this; },
        query: m.readQuery,
      }),
    }),
    sql: {
      Request, Transaction,
      NVarChar: Object.assign((n?: number) => `NVarChar(${n})`, { MAX: 'MAX' }),
    },
  };
});
vi.mock('@/server/vehicleVoucherForms/store', () => ({
  createVoucherForm: m.createVoucherForm,
  findTemplate: (id: string) => ({ id }),
  voidUnsignedDraft: m.voidUnsignedDraft,
}));
vi.mock('@/server/vehicleVoucherForms/jobFill', () => ({ withJobFacts: m.withJobFacts }));
vi.mock('@/server/rentalVouchers/closeCreation', async (orig) => ({
  ...(await orig<typeof import('@/server/rentalVouchers/closeCreation')>()),
  prepareCloseCreation: m.prepare,
}));
vi.mock('@/server/audit', () => ({ logAudit: m.audit }));

import { ensureJobVoucher, findJobVoucher, JobVoucherBusyError } from './ensureJobVoucher';

const INPUT = {
  jobId: 'JOB-1',
  voucherType: 'rental-st-passenger' as const,
  vehicleNumber: 'SBA1234X',
  company: 'Acme',
  formData: { a: 1 },
  createdBy: { id: 'u1', name: 'Tan' },
};
const row = (over: Record<string, unknown> = {}) => ({
  id: 5, voucher_type: 'rental-st-passenger', status: 'DRAFT', job_id: 'JOB-1',
  vehicle_number: 'SBA1234X', company: 'Acme', form_data: '{}', signatures: '[]',
  created_at: '2026-11-20T00:00:00.000Z', ...over,
});

beforeEach(() => {
  m.calls.length = 0;
  m.txPools.length = 0;
  m.requestTx.length = 0;
  m.readInputs.length = 0;
  m.begin.mockResolvedValue(undefined);
  m.lockResult = 0;
  m.draftRows = [];
  m.partnerRows = [];
  vi.clearAllMocks();
  m.voidUnsignedDraft.mockImplementation(async (id: number) => { m.calls.push(`void:${id}`); return { id }; });
  m.createVoucherForm.mockImplementation(async () => { m.calls.push('insert'); return { id: 9, voucherNo: 'VF-000009' }; });
  m.withJobFacts.mockImplementation(async (_p, _t, _j, fd) => ({ ...fd, filled: true }));
});

/** tarn's own error: no `name` override, so name is 'Error' and there is no `code`. */
class TarnTimeoutError extends Error {}

describe('ensureJobVoucher', () => {
  it('returns the existing DRAFT of the same form and inserts nothing', async () => {
    m.draftRows = [row()];
    const out = await ensureJobVoucher(INPUT);
    expect(out).toMatchObject({ created: false, voucher: { id: 5 } });
    expect(m.createVoucherForm).not.toHaveBeenCalled();
    expect(m.commit).toHaveBeenCalled();
  });

  it("creates when the job has none, with the job's facts filled in", async () => {
    const out = await ensureJobVoucher(INPUT);
    expect(out).toMatchObject({ created: true });
    expect(m.createVoucherForm).toHaveBeenCalledWith(expect.objectContaining({
      voucherType: 'rental-st-passenger', jobId: 'JOB-1', vehicleNumber: 'SBA1234X',
      company: 'Acme', formData: { a: 1, filled: true }, createdBy: INPUT.createdBy,
    }));
    expect(m.commit).toHaveBeenCalled();
  });

  it('a DRAFT of a different form on the job is left alone and a new one is created', async () => {
    // The lookup is scoped to this form, so the other form's draft never comes back.
    const out = await ensureJobVoucher(INPUT);
    expect(out).toMatchObject({ created: true });
    expect(m.calls).toContain('insert');
  });

  it('a VOID or SIGNED voucher of the same form is not reused', async () => {
    await ensureJobVoucher(INPUT);
    expect(m.sqlText).toMatch(/status = 'DRAFT'/);
    expect(m.sqlText).toMatch(/voucher_type = @type/);
    expect(m.createVoucherForm).toHaveBeenCalled();
  });

  it('takes the application lock before reading', async () => {
    await ensureJobVoucher(INPUT);
    expect(m.calls).toEqual(['applock', 'select', 'insert']);
  });

  it('lock timeout surfaces as busy, nothing inserted', async () => {
    m.lockResult = -1;
    await expect(ensureJobVoucher(INPUT)).rejects.toBeInstanceOf(JobVoucherBusyError);
    expect(m.createVoucherForm).not.toHaveBeenCalled();
    expect(m.rollback).toHaveBeenCalled();
    m.lockResult = Object.assign(new Error('Lock request time out'), { number: 1222 });
    await expect(ensureJobVoucher(INPUT)).rejects.toBeInstanceOf(JobVoucherBusyError);
  });

  it('opens the guard transaction on the lock pool and binds the lock request to it', async () => {
    await ensureJobVoucher(INPUT);
    expect(m.txPools).toEqual([m.lockPool]);
    expect(m.requestTx).toEqual([m.tx]);
  });

  it.each([
    ['tarn pool-acquire timeout', new TarnTimeoutError('aborted')],
    ['plain begin failure', new Error('connection refused')],
  ])('%s surfaces as busy, is logged, nothing inserted', async (_label, failure) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.begin.mockRejectedValueOnce(failure);
    await expect(ensureJobVoucher(INPUT)).rejects.toBeInstanceOf(JobVoucherBusyError);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('[job-marking]'), { jobId: 'JOB-1' }, failure);
    expect(m.createVoucherForm).not.toHaveBeenCalled();
    expect(m.calls).toEqual([]);
    log.mockRestore();
  });

  it('rolls back and rethrows when creating fails', async () => {
    m.createVoucherForm.mockRejectedValueOnce(new Error('boom'));
    await expect(ensureJobVoucher(INPUT)).rejects.toThrow('boom');
    expect(m.rollback).toHaveBeenCalled();
    expect(m.commit).not.toHaveBeenCalled();
  });
});

describe('ensureJobVoucher for a Close leg', () => {
  const CLOSE = { ...INPUT, voucherType: 'rental-st-close-passenger' as const };
  const link = { kind: 'signed', voucherId: 7, voucherNo: 'VF-000007', term: 'st', twoSection: false };

  it('checks the Open inside the job lock, then creates with the prepared data and returns the link', async () => {
    m.prepare.mockImplementation(async (_plate: string, fd: object) => {
      m.calls.push('prepare');
      return { ok: true, link, formData: { ...fd, 'details.openVoucherNo': 'VF-000007' } };
    });
    const out = await ensureJobVoucher(CLOSE);
    expect(m.calls).toEqual(['applock', 'select', 'prepare', 'insert']);
    expect(m.prepare).toHaveBeenCalledWith('SBA1234X', { a: 1 });
    expect(m.createVoucherForm).toHaveBeenCalledWith(expect.objectContaining({
      formData: { a: 1, filled: true, 'details.openVoucherNo': 'VF-000007' },
    }));
    expect(out).toMatchObject({ created: true, link });
  });

  it('an unsigned Open creates nothing and answers the refusal', async () => {
    m.prepare.mockResolvedValue({ ok: false, voucherNo: 'VF-000123' });
    expect(await ensureJobVoucher(CLOSE)).toEqual({ openUnsigned: { voucherNo: 'VF-000123' } });
    expect(m.createVoucherForm).not.toHaveBeenCalled();
    expect(m.commit).toHaveBeenCalled();
  });

  it('an existing Close draft is returned without looking at the Open again', async () => {
    m.draftRows = [row({ voucher_type: 'rental-st-close-passenger' })];
    expect(await ensureJobVoucher(CLOSE)).toMatchObject({ created: false });
    expect(m.prepare).not.toHaveBeenCalled();
  });

  it('an Open leg or exchange voucher never reads the Open link', async () => {
    await ensureJobVoucher({ ...INPUT, voucherType: 'rental-st-open-passenger' });
    expect(m.prepare).not.toHaveBeenCalled();
  });
});

describe('findJobVoucher', () => {
  it('a leg asks only its own four ids, then falls back to the two-section ids', async () => {
    m.readQuery.mockResolvedValue({ recordset: [] });
    expect(await findJobVoucher('JOB-1', 'rental', 'close')).toBeNull();
    const typesOf = () => m.readInputs.filter(([name]) => name.startsWith('type')).map(([, v]) => v);
    expect(m.readQuery).toHaveBeenCalledTimes(2);
    expect(typesOf()).toEqual([
      'rental-st-close-passenger', 'rental-st-close-commercial', 'rental-lt-close-passenger', 'rental-lt-close-commercial',
      'rental-st-passenger', 'rental-st-commercial', 'rental-lt-passenger', 'rental-lt-commercial',
    ]);
  });

  it('a leg voucher wins over the two-section fallback, which is then not read', async () => {
    m.readQuery.mockResolvedValueOnce({ recordset: [row({ id: 4, voucher_type: 'rental-st-open-passenger' })] });
    expect(await findJobVoucher('JOB-1', 'rental', 'open')).toMatchObject({ id: 4, voucherType: 'rental-st-open-passenger' });
    expect(m.readQuery).toHaveBeenCalledTimes(1);
  });

  it('a two-section voucher serves a leg that has none of its own', async () => {
    m.readQuery
      .mockResolvedValueOnce({ recordset: [] })
      .mockResolvedValueOnce({ recordset: [row({ id: 6 })] });
    expect(await findJobVoucher('JOB-1', 'rental', 'close')).toMatchObject({ id: 6, voucherType: 'rental-st-passenger' });
  });

  it('prefers DRAFT over a newer SIGNED and never returns VOID', async () => {
    m.readQuery.mockResolvedValueOnce({ recordset: [row({ id: 3 }), row({ id: 8, status: 'SIGNED' })] });
    const out = await findJobVoucher('JOB-1', 'rental');
    expect(out).toEqual({ id: 3, voucherNo: 'VF-000003', voucherType: 'rental-st-passenger', status: 'DRAFT' });
    const text = m.readQuery.mock.calls[0][0] as string;
    expect(text).toMatch(/status IN \('DRAFT', 'SIGNED'\)/);
    expect(text).not.toMatch(/VOID/);
    expect(text).toMatch(/ORDER BY CASE WHEN status = 'DRAFT' THEN 0 ELSE 1 END, id DESC/);
  });

  it('returns null when the job has no usable voucher', async () => {
    m.readQuery.mockResolvedValueOnce({ recordset: [] });
    expect(await findJobVoucher('JOB-1', 'exchange')).toBeNull();
  });

  it('ignores a pre-open check and a voucher of the other kind', async () => {
    m.readQuery.mockResolvedValue({ recordset: [] });
    await findJobVoucher('JOB-1', 'exchange');
    // Only the exchange forms are asked for — as bound parameters, never as text from the caller.
    expect(m.readQuery.mock.calls[0][0]).toMatch(/voucher_type IN \(@type0, @type1\)/);
    expect(m.readInputs).toEqual([['jobId', 'JOB-1'], ['type0', 'exchange-passenger'], ['type1', 'exchange-commercial']]);

    m.readInputs.length = 0;
    await findJobVoucher('JOB-1', 'rental');
    expect(m.readQuery.mock.calls[1][0]).toMatch(/voucher_type IN \(@type0, @type1, @type2, @type3, @type4, @type5, @type6, @type7, @type8, @type9, @type10, @type11\)/);
    const types = m.readInputs.slice(1).map(([, value]) => value);
    expect(types).toEqual(
      ['rental-st-passenger', 'rental-st-commercial', 'rental-lt-passenger', 'rental-lt-commercial', 'rental-st-open-passenger', 'rental-st-open-commercial', 'rental-st-close-passenger', 'rental-st-close-commercial', 'rental-lt-open-passenger', 'rental-lt-open-commercial', 'rental-lt-close-passenger', 'rental-lt-close-commercial'],
    );
    expect(types).not.toContain('pre-open-check');
  });
});

describe('ensureJobVoucher — switching between the exchange and service breakdown forms', () => {
  const BREAKDOWN = { ...INPUT, voucherType: 'service-breakdown' as const };
  const EXCHANGE = { ...INPUT, voucherType: 'exchange-passenger' as const };

  it('voids an unsigned exchange draft and creates the service breakdown form', async () => {
    m.partnerRows = [{ id: 31, voucher_type: 'exchange-passenger', status: 'DRAFT', signatures: '[]' }];
    const out = await ensureJobVoucher(BREAKDOWN);
    expect(m.voidUnsignedDraft).toHaveBeenCalledWith(31, '[]');
    expect(out).toMatchObject({ created: true });
    expect(m.createVoucherForm).toHaveBeenCalledWith(expect.objectContaining({ voucherType: 'service-breakdown' }));
    expect(m.calls.indexOf('void:31')).toBeLessThan(m.calls.indexOf('insert'));
  });

  it('a never-signed draft with no signatures column is voided too', async () => {
    m.partnerRows = [{ id: 32, voucher_type: 'exchange-commercial', status: 'DRAFT', signatures: null }];
    await ensureJobVoucher(BREAKDOWN);
    expect(m.voidUnsignedDraft).toHaveBeenCalledWith(32, null);
  });

  it('refuses when the exchange form is already signed — nothing voided or created', async () => {
    m.partnerRows = [{ id: 33, voucher_type: 'exchange-passenger', status: 'SIGNED', signatures: '[{"slotKey":"cust-in-customer"}]' }];
    const out = await ensureJobVoucher(BREAKDOWN);
    expect(out).toEqual({ conflict: { signedKind: 'exchange', title: 'Vehicle Exchange Form', reason: 'signed' } });
    expect(m.voidUnsignedDraft).not.toHaveBeenCalled();
    expect(m.createVoucherForm).not.toHaveBeenCalled();
    expect(m.commit).toHaveBeenCalled();
  });

  it('refuses when an exchange DRAFT already carries a signature', async () => {
    m.partnerRows = [{ id: 34, voucher_type: 'exchange-passenger', status: 'DRAFT', signatures: '[{"slotKey":"cust-in-customer"}]' }];
    expect(await ensureJobVoucher(BREAKDOWN)).toEqual({ conflict: { signedKind: 'exchange', title: 'Vehicle Exchange Form', reason: 'signed' } });
  });

  it('the other way round: back to Sent to workshop voids an unsigned breakdown draft', async () => {
    m.partnerRows = [{ id: 35, voucher_type: 'service-breakdown', status: 'DRAFT', signatures: '[]' }];
    const out = await ensureJobVoucher(EXCHANGE);
    expect(m.voidUnsignedDraft).toHaveBeenCalledWith(35, '[]');
    expect(out).toMatchObject({ created: true });
  });

  it('a signed breakdown form blocks going back to the exchange form', async () => {
    m.partnerRows = [{ id: 36, voucher_type: 'service-breakdown', status: 'SIGNED', signatures: '[{"slotKey":"breakdown-staff"}]' }];
    expect(await ensureJobVoucher(EXCHANGE)).toEqual({ conflict: { signedKind: 'breakdown', title: 'Service Breakdown Form', reason: 'signed' } });
  });

  it('a signature landing while voiding counts as signed — no second form', async () => {
    m.partnerRows = [{ id: 37, voucher_type: 'exchange-passenger', status: 'DRAFT', signatures: '[]' }];
    m.voidUnsignedDraft.mockResolvedValueOnce(null);
    expect(await ensureJobVoucher(BREAKDOWN)).toEqual({ conflict: { signedKind: 'exchange', title: 'Vehicle Exchange Form', reason: 'signed' } });
    expect(m.createVoucherForm).not.toHaveBeenCalled();
  });

  // Review 2026-11-30: a radio tap must never throw away marking work.
  it('never voids an unsigned draft that already holds damage marks', async () => {
    m.partnerRows = [{ id: 38, voucher_type: 'exchange-passenger', status: 'DRAFT', signatures: '[]', has_work: 1 }];
    expect(await ensureJobVoucher(BREAKDOWN)).toEqual({ conflict: { signedKind: 'exchange', title: 'Vehicle Exchange Form', reason: 'marked' } });
    expect(m.voidUnsignedDraft).not.toHaveBeenCalled();
    expect(m.createVoucherForm).not.toHaveBeenCalled();
  });

  it('records every automatic void in the audit log', async () => {
    m.partnerRows = [{ id: 39, voucher_type: 'exchange-passenger', status: 'DRAFT', signatures: '[]', has_work: 0 }];
    await ensureJobVoucher(BREAKDOWN);
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({
      recordTable: 'fc_vehicle_voucher_forms', recordId: '39', fieldName: 'VOUCHER_VOIDED',
      newValue: 'Switched to Service Breakdown Form', userEmail: 'mobile:u1', userName: 'Tan',
    }));
  });

  it('rental forms never look for a partner form', async () => {
    await ensureJobVoucher(INPUT);
    expect(m.calls).not.toContain('partners');
  });
});
