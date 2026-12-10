import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { voucherTypesOf } from '@/lib/jobMarking/jobVoucher';
import { findTemplate } from '@/server/vehicleVoucherForms/voucherRows';

const m = vi.hoisted(() => ({
  jobRow: null as Record<string, unknown> | null,
  voucherRow: null as Record<string, unknown> | null,
  /** Per-id voucher rows (a rental job reads one voucher per leg); wins over voucherRow. */
  voucherRowsById: {} as Record<number, Record<string, unknown>>,
  partnerRows: [] as Record<string, unknown>[],
  queryError: null as Error | null,
  queries: [] as string[],
  inputs: [] as [string, unknown][],
  findJobVoucher: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  getReadPool: async () => ({
    request: () => {
      const own: Record<string, unknown> = {};
      const req = {
        input(name: string, _type: unknown, value: unknown) { m.inputs.push([name, value]); own[name] = value; return req; },
        async query(text: string) {
          m.queries.push(text);
          if (m.queryError) throw m.queryError;
          if (text.includes('FROM fc_detailing_jobs j')) return { recordset: m.jobRow ? [m.jobRow] : [] };
          if (text.includes('FROM fc_vehicle_voucher_forms v')) {
            const byId = m.voucherRowsById[own.id as number];
            const row = byId ?? m.voucherRow;
            return { recordset: row ? [row] : [] };
          }
          if (text.includes('has_work')) return { recordset: m.partnerRows };
          return { recordset: [] };
        },
      };
      return req;
    },
  }),
  sql: { NVarChar: (n: number) => `NVarChar(${n})`, Int: 'Int' },
}));
vi.mock('./ensureJobVoucher', () => ({ findJobVoucher: m.findJobVoucher }));

import { checkSubmitSignatures } from './signatureCheck';

const CALLER = { email: 'ravi@goldbellcorp.com', fullName: 'Ravi Kumar' };
const EXCHANGE_TYPE = voucherTypesOf('exchange')[0];
const RENTAL_TYPE = voucherTypesOf('rental')[0];
const BREAKDOWN_TYPE = voucherTypesOf('breakdown')[0];
const OPEN_TYPE = 'rental-st-open-passenger';
const CLOSE_TYPE = 'rental-st-close-passenger';

/** The caller's one open visit, plus overrides (collectedAt, replacementKeptAt, scope…). */
function myVisit(extra: Record<string, unknown> = {}) {
  return { workshop: 'MV Changi', scope: 'Servicing', seq: 1, ccr: 'Ravi Kumar', ccrEmail: CALLER.email, startedAt: '2026-12-02T01:00:00Z', ...extra };
}

function exchangeJob(over: Record<string, unknown> = {}, pairs: Record<string, unknown>[] = [myVisit()]) {
  return {
    id: 'job-1', status: 'IN_PROGRESS', job_type: 'Servicing', job_scope: 'Servicing', time_slot: 'AM',
    detail_id: 'D-100', vehicle_number: 'SGP1234A', replacement_vehicle: 'SRP5678B', replacement_decision: 'YES',
    workshop_scopes: JSON.stringify(pairs), ...over,
  };
}

/** Signatures filling every required slot of the given sections on a voucher type. */
function signaturesFor(voucherType: string, sectionKeys: string[]) {
  const template = findTemplate(voucherType);
  if (!template) throw new Error(`no template ${voucherType}`);
  return template.sections
    .filter((s) => sectionKeys.includes(s.key))
    .flatMap((s) => s.signatures.filter((slot) => slot.required))
    .map((slot) => ({ slotKey: slot.key, name: 'Signer', url: `/uploads/sig-${slot.key}.png`, signedAt: '2026-12-02T02:00:00Z' }));
}

function voucher(voucherType: string, signedSections: string[], sectionLocks: Record<string, string> | null = null) {
  m.findJobVoucher.mockResolvedValue({ id: 7, voucherNo: 'VF-000007', voucherType, status: 'DRAFT' });
  m.voucherRow = {
    id: 7, voucher_type: voucherType, status: 'DRAFT', job_id: 'job-1',
    signatures: JSON.stringify(signaturesFor(voucherType, signedSections)),
    section_locks: sectionLocks ? JSON.stringify(sectionLocks) : null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.jobRow = exchangeJob();
  m.voucherRow = null;
  m.voucherRowsById = {};
  m.partnerRows = [];
  m.queryError = null;
  m.queries = [];
  m.inputs = [];
  m.findJobVoucher.mockResolvedValue(null);
  vi.stubEnv('JOB_MARKING_ENABLED', 'true');
  vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('checkSubmitSignatures', () => {
  describe('flags', () => {
    it.each([
      ['job marking off', 'JOB_MARKING_ENABLED'],
      ['vehicle condition off', 'VEHICLE_CONDITION_ENABLED'],
    ])('%s → never blocks and reads nothing', async (_label, flag) => {
      vi.stubEnv(flag, 'false');
      voucher(EXCHANGE_TYPE, []);
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({ ok: true });
      expect(m.queries).toHaveLength(0);
      expect(m.findJobVoucher).not.toHaveBeenCalled();
    });
  });

  describe('exchange job', () => {
    it('passes when the collection stages are signed and the job is not yet RTR', async () => {
      voucher(EXCHANGE_TYPE, ['cust-in', 'repl-out']);
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({ ok: true });
      expect(m.findJobVoucher).toHaveBeenCalledWith('job-1', 'exchange');
    });

    it('refuses with every unsigned collection stage, in form order', async () => {
      voucher(EXCHANGE_TYPE, []);
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({
        ok: false,
        reason: 'Sign on the voucher first: Customer car · In, Replacement · Out',
        missing: ['Customer car · In', 'Replacement · Out'],
      });
    });

    it('one missing stage reads "<label> not signed"', async () => {
      voucher(EXCHANGE_TYPE, ['cust-in']);
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({
        ok: false, reason: 'Replacement · Out not signed', missing: ['Replacement · Out'],
      });
    });

    it('a stage in section_locks counts as signed', async () => {
      voucher(EXCHANGE_TYPE, ['cust-in'], { 'repl-out': '2026-12-02T02:00:00Z' });
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({ ok: true });
    });

    it('no replacement → only the customer car stages are asked', async () => {
      m.jobRow = exchangeJob({ replacement_vehicle: null, replacement_decision: 'NONE' });
      voucher(EXCHANGE_TYPE, ['cust-in']);
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({ ok: true });
    });

    it('once RTR the return stages are asked too', async () => {
      m.jobRow = exchangeJob({ status: 'READY_RETURN' });
      voucher(EXCHANGE_TYPE, ['cust-in', 'repl-out']);
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({
        ok: false,
        reason: 'Sign on the voucher first: Customer car · Out, Replacement · In',
        missing: ['Customer car · Out', 'Replacement · In'],
      });
    });

    it('RTR added its Returning of Vehicle visit → return stages open', async () => {
      m.jobRow = exchangeJob({}, [
        myVisit({ completed: true }),
        myVisit({ seq: 2, scope: 'Returning of Vehicle' }),
      ]);
      voucher(EXCHANGE_TYPE, ['cust-in', 'repl-out', 'cust-out', 'repl-in']);
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({ ok: true });
      voucher(EXCHANGE_TYPE, ['cust-in', 'repl-out', 'repl-in']);
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toMatchObject({ ok: false, missing: ['Customer car · Out'] });
    });

    it('the replacement stays with the customer on this visit → Replacement · In is not asked', async () => {
      m.jobRow = exchangeJob({ status: 'READY_RETURN' }, [myVisit({ replacementKeptAt: '2026-12-02T03:00:00Z' })]);
      voucher(EXCHANGE_TYPE, ['cust-in', 'repl-out']);
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({
        ok: false, reason: 'Customer car · Out not signed', missing: ['Customer car · Out'],
      });
    });

    it('a recovery sent to a workshop stays on the exchange form', async () => {
      m.jobRow = exchangeJob({ time_slot: 'BREAKDOWN', detail_id: 'CRSR-1' });
      voucher(EXCHANGE_TYPE, []);
      expect(await checkSubmitSignatures('job-1', CALLER, 'WORKSHOP')).toMatchObject({ ok: false });
    });
  });

  describe('rental job', () => {
    it('close-rental visit refuses an unsigned Close rental', async () => {
      m.jobRow = exchangeJob({ job_type: 'Long Term Rental', job_scope: 'Close Rental', replacement_vehicle: null }, [myVisit({ scope: 'Close Rental' })]);
      voucher(RENTAL_TYPE, ['open']);
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({
        ok: false, reason: 'Close rental not signed', missing: ['Close rental'],
      });
      expect(m.findJobVoucher).toHaveBeenCalledWith('job-1', 'rental', 'close');
    });

    it('open-rental visit passes once Open rental is signed', async () => {
      m.jobRow = exchangeJob({ job_type: 'Open Rental', job_scope: 'Open Rental', replacement_vehicle: null }, [myVisit({ scope: 'Open Rental' })]);
      voucher(RENTAL_TYPE, ['open']);
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({ ok: true });
    });

    describe('Open-Close trip across two vouchers', () => {
      const openCloseJob = () => {
        m.jobRow = exchangeJob({ job_type: 'Open Rental', job_scope: 'Open-Close Rental', replacement_vehicle: null }, [myVisit({ scope: 'Open-Close Rental' })]);
      };
      /** A one-section voucher row with the given id, signed on its section. */
      const legRow = (id: number, type: string, signedKeys: string[]) => ({
        id, voucher_type: type, status: 'DRAFT', job_id: 'job-1',
        signatures: JSON.stringify(signaturesFor(type, signedKeys)), section_locks: null,
      });
      const ref = (id: number, type: string) => ({ id, voucherNo: `VF-00000${id}`, voucherType: type, status: 'DRAFT' });

      it('Open signed on voucher A, Close signed on voucher B → passes', async () => {
        openCloseJob();
        m.findJobVoucher.mockImplementation(async (_j: string, _k: string, leg: string) => (leg === 'open' ? ref(7, OPEN_TYPE) : ref(8, CLOSE_TYPE)));
        m.voucherRowsById = { 7: legRow(7, OPEN_TYPE, ['open']), 8: legRow(8, CLOSE_TYPE, ['close']) };
        expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({ ok: true });
        expect(m.findJobVoucher).toHaveBeenCalledWith('job-1', 'rental', 'open');
        expect(m.findJobVoucher).toHaveBeenCalledWith('job-1', 'rental', 'close');
      });

      it('no Close voucher → refused for Close rental only', async () => {
        openCloseJob();
        m.findJobVoucher.mockImplementation(async (_j: string, _k: string, leg: string) => (leg === 'open' ? ref(7, OPEN_TYPE) : null));
        m.voucherRowsById = { 7: legRow(7, OPEN_TYPE, ['open']) };
        expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({
          ok: false, reason: 'Close rental not signed', missing: ['Close rental'],
        });
      });

      it('Close voucher unsigned → refused even though Open is signed', async () => {
        openCloseJob();
        m.findJobVoucher.mockImplementation(async (_j: string, _k: string, leg: string) => (leg === 'open' ? ref(7, OPEN_TYPE) : ref(8, CLOSE_TYPE)));
        m.voucherRowsById = { 7: legRow(7, OPEN_TYPE, ['open']), 8: legRow(8, CLOSE_TYPE, []) };
        expect(await checkSubmitSignatures('job-1', CALLER, null)).toMatchObject({ ok: false, missing: ['Close rental'] });
      });

      it('one two-section voucher serves both legs and is read once', async () => {
        openCloseJob();
        m.findJobVoucher.mockResolvedValue(ref(7, RENTAL_TYPE));
        m.voucherRowsById = { 7: legRow(7, RENTAL_TYPE, ['open', 'close']) };
        expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({ ok: true });
        expect(m.queries.filter((q) => q.includes('FROM fc_vehicle_voucher_forms v'))).toHaveLength(1);
      });

      it('two-section voucher with only Open signed → Close rental missing', async () => {
        openCloseJob();
        m.findJobVoucher.mockResolvedValue(ref(7, RENTAL_TYPE));
        m.voucherRowsById = { 7: legRow(7, RENTAL_TYPE, ['open']) };
        expect(await checkSubmitSignatures('job-1', CALLER, null)).toMatchObject({ ok: false, missing: ['Close rental'] });
      });
    });
  });

  describe('form kind follows the job\'s voucher (as on the phone)', () => {
    it('a Service Breakdown voucher never has exchange stages demanded of it', async () => {
      m.jobRow = exchangeJob({ time_slot: 'BREAKDOWN', detail_id: 'CRSR-1' });
      voucher(BREAKDOWN_TYPE, []);
      expect(await checkSubmitSignatures('job-1', CALLER, 'WORKSHOP')).toEqual({ ok: true });
    });

    it('the voucher\'s own form decides the stages (rental voucher → rental rules)', async () => {
      // Facts read exchange (service scope); the voucher found is a rental one.
      voucher(RENTAL_TYPE, []);
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({ ok: true });
      expect(m.findJobVoucher).toHaveBeenCalledWith('job-1', 'exchange');
    });

    it('a voucher type with no form kind falls back to the job\'s kind', async () => {
      voucher(EXCHANGE_TYPE, []);
      m.findJobVoucher.mockResolvedValue({ id: 7, voucherNo: 'VF-000007', voucherType: 'preopen-unknown', status: 'DRAFT' });
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toMatchObject({ ok: false, missing: ['Customer car · In', 'Replacement · Out'] });
    });
  });

  describe('no voucher yet (the phone prepares it only once the vehicle class is known)', () => {
    it('an exchange job is refused with every required stage missing', async () => {
      m.findJobVoucher.mockResolvedValue(null);
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({
        ok: false,
        reason: 'Sign on the voucher first: Customer car · In, Replacement · Out',
        missing: ['Customer car · In', 'Replacement · Out'],
      });
      expect(m.findJobVoucher).toHaveBeenCalledWith('job-1', 'exchange');
    });

    it('once RTR, the return stages are listed too', async () => {
      m.jobRow = exchangeJob({ status: 'READY_RETURN' });
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toMatchObject({
        ok: false, missing: ['Customer car · In', 'Replacement · Out', 'Customer car · Out', 'Replacement · In'],
      });
    });

    it('a rental visit is refused for its leg\'s stage', async () => {
      m.jobRow = exchangeJob({ job_type: 'Open Rental', job_scope: 'Open Rental', replacement_vehicle: null }, [myVisit({ scope: 'Open Rental' })]);
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({
        ok: false, reason: 'Open rental not signed', missing: ['Open rental'],
      });
      expect(m.findJobVoucher).toHaveBeenCalledWith('job-1', 'rental', 'open');
    });

    it('a recovery sent to a workshop (exchange form) is refused', async () => {
      m.jobRow = exchangeJob({ time_slot: 'BREAKDOWN', detail_id: 'CRSR-1' });
      expect(await checkSubmitSignatures('job-1', CALLER, 'WORKSHOP')).toMatchObject({ ok: false, missing: ['Customer car · In', 'Replacement · Out'] });
    });

    it.each(['RETURNED', 'OUTSOURCED'] as const)('a recovery %s in this report takes the Service Breakdown Form → passes', async (outcome) => {
      m.jobRow = exchangeJob({ time_slot: 'BREAKDOWN', detail_id: 'CRSR-1' });
      expect(await checkSubmitSignatures('job-1', CALLER, outcome)).toEqual({ ok: true });
      expect(m.findJobVoucher).not.toHaveBeenCalled();
    });
  });

  describe('the other recovery form holds the work (I1: OTHER_FORM_SIGNED, no exchange voucher can be made)', () => {
    const recovery = () => { m.jobRow = exchangeJob({ time_slot: 'BREAKDOWN', detail_id: 'CRSR-1' }); };

    it('a live Service Breakdown Form with a signature → passes', async () => {
      recovery();
      m.partnerRows = [{ id: 5, status: 'DRAFT', signatures: JSON.stringify([{ slotKey: 'customer', name: 'Tan' }]), has_work: 0 }];
      expect(await checkSubmitSignatures('job-1', CALLER, 'WORKSHOP')).toEqual({ ok: true });
    });

    it('a SIGNED Service Breakdown Form → passes', async () => {
      recovery();
      m.partnerRows = [{ id: 5, status: 'SIGNED', signatures: null, has_work: 0 }];
      expect(await checkSubmitSignatures('job-1', CALLER, 'WORKSHOP')).toEqual({ ok: true });
    });

    it('a Service Breakdown Form with damage marked (same rule as the switch refusal) → passes', async () => {
      recovery();
      m.partnerRows = [{ id: 5, status: 'DRAFT', signatures: '[]', has_work: 1 }];
      expect(await checkSubmitSignatures('job-1', CALLER, 'WORKSHOP')).toEqual({ ok: true });
    });

    it('an untouched Service Breakdown draft does not excuse the exchange stages', async () => {
      recovery();
      m.partnerRows = [{ id: 5, status: 'DRAFT', signatures: '[]', has_work: 0 }];
      expect(await checkSubmitSignatures('job-1', CALLER, 'WORKSHOP')).toMatchObject({ ok: false, missing: ['Customer car · In', 'Replacement · Out'] });
    });

    it('looks the partner up by job id and the breakdown voucher types, as parameters', async () => {
      recovery();
      await checkSubmitSignatures('job-1', CALLER, 'WORKSHOP');
      const partnerSql = m.queries.find((q) => q.includes('has_work')) ?? '';
      expect(partnerSql).toContain('@jobId');
      expect(partnerSql).not.toContain('job-1');
      expect(m.inputs).toContainEqual(['ptype0', BREAKDOWN_TYPE]);
    });

    it('a non-recovery job never gets the partner pass, even with a signed Service Breakdown Form', async () => {
      m.jobRow = exchangeJob();
      m.partnerRows = [{ id: 5, status: 'SIGNED', signatures: null, has_work: 0 }];
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toMatchObject({ ok: false, missing: ['Customer car · In', 'Replacement · Out'] });
      expect(m.queries.some((q) => q.includes('has_work'))).toBe(false);
    });

    it('an exchange voucher of its own is judged as usual (the partner is not asked)', async () => {
      recovery();
      voucher(EXCHANGE_TYPE, []);
      m.partnerRows = [{ id: 5, status: 'SIGNED', signatures: null, has_work: 0 }];
      expect(await checkSubmitSignatures('job-1', CALLER, 'WORKSHOP')).toMatchObject({ ok: false });
    });
  });

  describe('the replacement declared staying out at the Submit press (I3)', () => {
    it('replacementStaysOut from the report → Replacement · In is not asked', async () => {
      m.jobRow = exchangeJob({ status: 'READY_RETURN' });
      voucher(EXCHANGE_TYPE, ['cust-in', 'repl-out', 'cust-out']);
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toMatchObject({ ok: false, missing: ['Replacement · In'] });
      expect(await checkSubmitSignatures('job-1', CALLER, null, true)).toEqual({ ok: true });
    });

    it('false leaves the pair\'s own answer in charge', async () => {
      m.jobRow = exchangeJob({ status: 'READY_RETURN' }, [myVisit({ replacementKeptAt: '2026-12-02T03:00:00Z' })]);
      voucher(EXCHANGE_TYPE, ['cust-in', 'repl-out', 'cust-out']);
      expect(await checkSubmitSignatures('job-1', CALLER, null, false)).toEqual({ ok: true });
    });
  });

  describe('never blocks', () => {
    it('a recovery fixed on site (Service Breakdown Form)', async () => {
      m.jobRow = exchangeJob({ time_slot: 'BREAKDOWN', detail_id: 'CRSR-1' });
      voucher(EXCHANGE_TYPE, []);
      expect(await checkSubmitSignatures('job-1', CALLER, 'RETURNED')).toEqual({ ok: true });
      expect(m.findJobVoucher).not.toHaveBeenCalled();
    });

    it('a completed job', async () => {
      m.jobRow = exchangeJob({ status: 'COMPLETED' });
      voucher(EXCHANGE_TYPE, []);
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({ ok: true });
    });

    it('an unknown job', async () => {
      m.jobRow = null;
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({ ok: true });
    });

    it('a voucher on a removed form', async () => {
      voucher(EXCHANGE_TYPE, []);
      m.voucherRow = { ...m.voucherRow, voucher_type: 'retired-form-x' };
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({ ok: true });
    });

    it('a DB error — logged, fails open (the phone gate already ran)', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      m.queryError = new Error('connection reset');
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({ ok: true });
      expect(spy).toHaveBeenCalledWith(expect.stringContaining('[sign-gates]'), expect.anything(), m.queryError);
      spy.mockRestore();
    });

    it('a voucher lookup error — logged, fails open', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const boom = new Error('timeout');
      m.findJobVoucher.mockRejectedValue(boom);
      expect(await checkSubmitSignatures('job-1', CALLER, null)).toEqual({ ok: true });
      expect(spy).toHaveBeenCalledWith(expect.stringContaining('[sign-gates]'), expect.anything(), boom);
      spy.mockRestore();
    });
  });

  it('binds the job id as a parameter', async () => {
    voucher(EXCHANGE_TYPE, ['cust-in', 'repl-out']);
    await checkSubmitSignatures('job-1', CALLER, null);
    expect(m.inputs).toContainEqual(['jobId', 'job-1']);
    expect(m.queries.every((q) => !q.includes('job-1'))).toBe(true);
  });
});
