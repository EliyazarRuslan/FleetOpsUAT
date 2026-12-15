import { describe, expect, it, vi } from 'vitest';

const ready = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/server/detailing/agreementColumns', () => ({ agreementColumnsReady: ready }));

const m = vi.hoisted(() => ({ schema: vi.fn(async () => true) }));
vi.mock('./schema', () => ({ hasVehicleConditionSchema: m.schema }));

import { loadAgreements, loadFleetInfo, loadPrefillJob, loadSignedStagePlates } from './prefillQueries';

function fakePool(rows: Record<string, unknown>[]) {
  const calls: { sql: string; inputs: Record<string, unknown> }[] = [];
  const pool = {
    request: () => {
      const inputs: Record<string, unknown> = {};
      const req = {
        input(name: string, _t: unknown, v: unknown) { inputs[name] = v; return req; },
        query: async (q: string) => { calls.push({ sql: q, inputs }); return { recordset: rows }; },
      };
      return req;
    },
  };
  return { pool: pool as never, calls };
}

describe('prefill queries', () => {
  it('loadPrefillJob maps the job and returns null when missing', async () => {
    const { pool, calls } = fakePool([{ agreement_no: ' N ', vehicle_number: 'A1', vehicle_model: ' ', replacement_vehicle: 'B2', replacement_vehicle_model: 'M', user_email: 'x@y.co' }]);
    expect(await loadPrefillJob(pool, 'job-1')).toEqual({
      agreementNo: 'N', vehicleNumber: 'A1', vehicleModel: null, replacementVehicle: 'B2', replacementVehicleModel: 'M', userEmail: 'x@y.co',
    });
    expect(calls[0].inputs).toEqual({ id: 'job-1' });
    expect(calls[0].sql).toContain(', j.agreement_no');
    ready.mockResolvedValueOnce(false);
    const legacy = fakePool([{ vehicle_number: 'A1' }]);
    expect(await loadPrefillJob(legacy.pool, 'j')).toMatchObject({ agreementNo: null });
    expect(legacy.calls[0].sql).not.toContain('agreement_no');
    expect(await loadPrefillJob(fakePool([]).pool, 'job-1')).toBeNull();
  });

  it('loadFleetInfo binds every plate as a parameter in one query', async () => {
    const { pool, calls } = fakePool([{ vehicle_no: 'a1', vehicle_type: 'VAN', model: 'Hiace' }]);
    const out = await loadFleetInfo(pool, ['A1', 'B2']);
    expect(out.get('A1')).toEqual({ vehicleType: 'VAN', model: 'Hiace' });
    expect(calls).toHaveLength(1);
    expect(calls[0].inputs).toEqual({ p0: 'A1', p1: 'B2' });
    expect(calls[0].sql).toContain('IN (@p0, @p1)');
    expect(calls[0].sql).not.toContain('A1');
  });

  it('loadAgreements takes the latest ACTIVE agreement + customer email per plate', async () => {
    const { pool, calls } = fakePool([{ plate: 'A1', agreement: 'AG-9', customer_email: 'c@d.com' }]);
    const out = await loadAgreements(pool, ['A1']);
    expect(out.get('A1')).toEqual({ agreementNo: 'AG-9', customerEmail: 'c@d.com' });
    expect(calls[0].sql).toContain("a.status = 'ACTIVE'");
    expect(calls[0].sql).toContain('fc_customers c ON c.customer_code = h.customer_code');
    expect(calls[0].sql).toContain('a.asset_num IN (@p0)');
    expect(calls[0].sql).toContain('a.asset_registration_no IN (@p0)');
    expect(calls[0].sql).not.toMatch(/asset_num = p\.plate OR/);
  });

  it('skips the DB when there are no plates', async () => {
    const { pool, calls } = fakePool([]);
    expect((await loadFleetInfo(pool, [])).size).toBe(0);
    expect((await loadAgreements(pool, [])).size).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('loadSignedStagePlates maps the signed stages of one voucher by section', async () => {
    const { pool, calls } = fakePool([
      { section_key: 'repl-out', vehicle_number: ' GBL1234A ' },
      { section_key: 'cust-in', vehicle_number: 'SNB4821K' },
      { section_key: 'cust-out', vehicle_number: null },
    ]);
    expect([...(await loadSignedStagePlates(pool, 42))]).toEqual([['repl-out', 'GBL1234A'], ['cust-in', 'SNB4821K']]);
    expect(calls[0].inputs).toEqual({ voucher_id: 42 });
    expect(calls[0].sql).toContain('locked_at IS NOT NULL');
  });

  it('loadSignedStagePlates reads nothing before the condition schema exists', async () => {
    m.schema.mockResolvedValueOnce(false);
    const { pool, calls } = fakePool([{ section_key: 'repl-out', vehicle_number: 'GBL1234A' }]);
    expect((await loadSignedStagePlates(pool, 42)).size).toBe(0);
    expect(calls).toHaveLength(0);
  });
});
