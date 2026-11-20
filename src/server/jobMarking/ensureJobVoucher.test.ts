import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  calls: [] as string[],
  sqlText: '',
  tx: null as unknown,
  lockResult: 0 as number | Error,
  draftRows: [] as unknown[],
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
}));
vi.mock('@/server/vehicleVoucherForms/jobFill', () => ({ withJobFacts: m.withJobFacts }));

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
  vi.clearAllMocks();
  m.createVoucherForm.mockImplementation(async () => { m.calls.push('insert'); return { id: 9, voucherNo: 'VF-000009' }; });
  m.withJobFacts.mockImplementation(async (_p, _t, _j, fd) => ({ ...fd, filled: true }));
});

/** tarn's own error: no `name` override, so name is 'Error' and there is no `code`. */
class TarnTimeoutError extends Error {}

describe('ensureJobVoucher', () => {
  it('returns the existing DRAFT of the same form and inserts nothing', async () => {
    m.draftRows = [row()];
    const out = await ensureJobVoucher(INPUT);
    expect(out.created).toBe(false);
    expect(out.voucher.id).toBe(5);
    expect(m.createVoucherForm).not.toHaveBeenCalled();
    expect(m.commit).toHaveBeenCalled();
  });

  it("creates when the job has none, with the job's facts filled in", async () => {
    const out = await ensureJobVoucher(INPUT);
    expect(out.created).toBe(true);
    expect(m.createVoucherForm).toHaveBeenCalledWith(expect.objectContaining({
      voucherType: 'rental-st-passenger', jobId: 'JOB-1', vehicleNumber: 'SBA1234X',
      company: 'Acme', formData: { a: 1, filled: true }, createdBy: INPUT.createdBy,
    }));
    expect(m.commit).toHaveBeenCalled();
  });

  it('a DRAFT of a different form on the job is left alone and a new one is created', async () => {
    // The lookup is scoped to this form, so the other form's draft never comes back.
    const out = await ensureJobVoucher(INPUT);
    expect(out.created).toBe(true);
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

describe('findJobVoucher', () => {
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
    expect(m.readQuery.mock.calls[1][0]).toMatch(/voucher_type IN \(@type0, @type1, @type2, @type3\)/);
    const types = m.readInputs.slice(1).map(([, value]) => value);
    expect(types).toEqual(['rental-st-passenger', 'rental-st-commercial', 'rental-lt-passenger', 'rental-lt-commercial']);
    expect(types).not.toContain('pre-open-check');
  });
});
