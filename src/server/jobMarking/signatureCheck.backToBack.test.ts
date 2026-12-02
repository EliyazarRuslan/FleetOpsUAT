import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { voucherTypesOf } from '@/lib/jobMarking/jobVoucher';
import { findTemplate } from '@/server/vehicleVoucherForms/voucherRows';

// Back-To-Back cross-job sign rules on the server Submit backstop (progress ruling b):
// R's job also needs the B job's Customer car · In; a B job's Replacement · Out is waived.
const m = vi.hoisted(() => ({
  jobRow: null as Record<string, unknown> | null,
  vouchers: new Map<number, Record<string, unknown>>(),
  findJobVoucher: vi.fn(),
  links: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  getReadPool: async () => ({
    request: () => {
      let id: unknown = null;
      const req = {
        input(name: string, _type: unknown, value: unknown) { if (name === 'id') id = value; return req; },
        async query(text: string) {
          if (text.includes('FROM fc_detailing_jobs j')) return { recordset: m.jobRow ? [m.jobRow] : [] };
          if (text.includes('FROM fc_vehicle_voucher_forms v')) {
            const row = m.vouchers.get(Number(id));
            return { recordset: row ? [row] : [] };
          }
          return { recordset: [] };
        },
      };
      return req;
    },
  }),
  sql: { NVarChar: (n: number) => `NVarChar(${n})`, Int: 'Int' },
}));
vi.mock('./ensureJobVoucher', () => ({ findJobVoucher: m.findJobVoucher }));
vi.mock('@/server/backToBack/signLinks', () => ({ loadBackToBackLinks: m.links }));

import { checkSubmitSignatures } from './signatureCheck';

const CALLER = { email: 'ravi@goldbellcorp.com', fullName: 'Ravi Kumar' };
const EXCHANGE_TYPE = voucherTypesOf('exchange')[0];
const NONE = { parentJobId: null, bJobId: null };

function visit(extra: Record<string, unknown> = {}) {
  return { workshop: 'MV Changi', scope: 'Returning of Vehicle', seq: 1, ccr: 'Ravi Kumar', ccrEmail: CALLER.email, startedAt: '2026-12-02T01:00:00Z', collectedAt: '2026-12-02T01:30:00Z', ...extra };
}

function job(id: string, over: Record<string, unknown> = {}, pairs = [visit()]) {
  return {
    id, status: 'IN_PROGRESS', job_type: 'Servicing', job_scope: 'Servicing', time_slot: 'AM', detail_id: 'D-1',
    vehicle_number: 'SGP1111A', replacement_vehicle: 'SRP2222A', replacement_decision: 'NEEDED',
    workshop_scopes: JSON.stringify(pairs), ...over,
  };
}

function signaturesFor(sectionKeys: string[]) {
  const template = findTemplate(EXCHANGE_TYPE);
  if (!template) throw new Error('no template');
  return template.sections
    .filter((s) => sectionKeys.includes(s.key))
    .flatMap((s) => s.signatures.filter((slot) => slot.required))
    .map((slot) => ({ slotKey: slot.key, name: 'Signer', url: `/uploads/sig-${slot.key}.png`, signedAt: '2026-12-02T02:00:00Z' }));
}

/** jobId → voucher id + its signed sections. */
function vouchers(byJob: Record<string, { id: number; signed: string[] }>) {
  m.findJobVoucher.mockImplementation(async (jobId: string) => {
    const v = byJob[jobId];
    return v ? { id: v.id, voucherNo: `VF-${v.id}`, voucherType: EXCHANGE_TYPE, status: 'DRAFT' } : null;
  });
  m.vouchers = new Map(Object.values(byJob).map((v) => [v.id, {
    id: v.id, voucher_type: EXCHANGE_TYPE, status: 'DRAFT', signatures: JSON.stringify(signaturesFor(v.signed)), section_locks: null,
  }]));
}

beforeEach(() => {
  vi.clearAllMocks();
  m.links.mockResolvedValue(NONE);
  vi.stubEnv('JOB_MARKING_ENABLED', 'true');
  vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
});
afterEach(() => vi.unstubAllEnvs());

describe('R job Submit (source of a Back-To-Back)', () => {
  const R_ALL = ['cust-in', 'repl-out', 'cust-out'];

  beforeEach(() => {
    // A stayed with the customer on the B2B visit: Replacement · In is not asked of R.
    m.jobRow = job('job-R', { status: 'READY_RETURN' }, [visit({ returnedAt: '2026-12-02T02:00:00Z', replacementKeptAt: '2026-12-02T02:00:00Z', backToBackId: 4 })]);
    m.links.mockResolvedValue({ parentJobId: null, bJobId: 'job-B' });
  });

  it("refuses while the B job's Customer car · In is unsigned", async () => {
    vouchers({ 'job-R': { id: 10, signed: R_ALL }, 'job-B': { id: 20, signed: [] } });
    expect(await checkSubmitSignatures('job-R', CALLER, null)).toEqual({
      ok: false, reason: 'Vehicle B · In not signed', missing: ['Vehicle B · In'],
    });
    expect(m.findJobVoucher).toHaveBeenCalledWith('job-B', 'exchange');
  });

  it('B job with no voucher yet → unsigned', async () => {
    vouchers({ 'job-R': { id: 10, signed: R_ALL } });
    expect(await checkSubmitSignatures('job-R', CALLER, null)).toMatchObject({ ok: false, missing: ['Vehicle B · In'] });
  });

  it('passes once B is signed in', async () => {
    vouchers({ 'job-R': { id: 10, signed: R_ALL }, 'job-B': { id: 20, signed: ['cust-in'] } });
    expect(await checkSubmitSignatures('job-R', CALLER, null)).toEqual({ ok: true });
  });

  it("names R's own missing stages with B's", async () => {
    vouchers({ 'job-R': { id: 10, signed: ['cust-in', 'repl-out'] }, 'job-B': { id: 20, signed: [] } });
    expect(await checkSubmitSignatures('job-R', CALLER, null)).toEqual({
      ok: false, reason: 'Sign on the voucher first: Customer car · Out, Vehicle B · In', missing: ['Customer car · Out', 'Vehicle B · In'],
    });
  });
});

describe('B job Submit', () => {
  beforeEach(() => {
    m.jobRow = job('job-B', { status: 'WORKSHOP', vehicle_number: 'SGP3333B' }, [visit({ scope: 'Servicing' })]);
    m.links.mockResolvedValue({ parentJobId: 'job-R', bJobId: null });
  });

  it('Replacement · Out is waived (A went out on the parent job)', async () => {
    vouchers({ 'job-B': { id: 20, signed: ['cust-in'] } });
    expect(await checkSubmitSignatures('job-B', CALLER, null)).toEqual({ ok: true });
  });

  it('Customer car · In is still asked', async () => {
    vouchers({ 'job-B': { id: 20, signed: [] } });
    expect(await checkSubmitSignatures('job-B', CALLER, null)).toEqual({
      ok: false, reason: 'Customer car · In not signed', missing: ['Customer car · In'],
    });
  });
});

describe('normal job (no Back-To-Back)', () => {
  it('keeps Replacement · Out and asks nothing of another job', async () => {
    m.jobRow = job('job-N', {}, [visit({ scope: 'Servicing', collectedAt: undefined })]);
    vouchers({ 'job-N': { id: 30, signed: ['cust-in'] } });
    expect(await checkSubmitSignatures('job-N', CALLER, null)).toEqual({
      ok: false, reason: 'Replacement · Out not signed', missing: ['Replacement · Out'],
    });
    expect(m.findJobVoucher).toHaveBeenCalledTimes(1);
  });
});
