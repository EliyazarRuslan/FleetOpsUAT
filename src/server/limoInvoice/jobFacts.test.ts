import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;
type Handler = Row[] | (() => Row[]);

const m = vi.hoisted(() => ({
  handlers: [] as Array<[RegExp, unknown]>,
  calls: [] as { sql: string; inputs: Record<string, unknown> }[],
}));

vi.mock('@/lib/db', () => ({
  sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', UniqueIdentifier: 'UniqueIdentifier', Int: 'Int' },
  getPool: vi.fn(),
  getReadPool: vi.fn(),
}));

import { loadInvoiceJob } from './jobFacts';

const executor = {
  request() {
    const inputs: Record<string, unknown> = {};
    const r = {
      input(name: string, _type: unknown, value: unknown) { inputs[name] = value; return r; },
      query: async (q: string) => {
        m.calls.push({ sql: q, inputs });
        const hit = m.handlers.find(([re]) => re.test(q));
        const out = hit ? (typeof hit[1] === 'function' ? (hit[1] as () => Row[])() : hit[1] as Row[]) : [];
        return { recordset: out, rowsAffected: [out.length] };
      },
    };
    return r;
  },
} as never;

function on(re: RegExp, handler: Handler): void { m.handlers.unshift([re, handler]); }

const JOB_ID = '6f1c2f7e-5b0a-4d53-9a53-1f0a8f3f2b11';
const ACCOUNT_ID = 'abcdef00-0000-0000-0000-000000000001';
const NOW = new Date('2026-12-14T04:00:00Z');

const LIMO_NOTES = [
  'Job code: L7P0AAH', 'Service type: Transfer', 'Pickup time: 09:00',
  'Pickup: Airport — SIN · T3 · SQ321', 'Dropoff: Non-airport — 1 Example Street',
  // Assigned (auto-complete applies to assigned jobs only).
  'Job type: In house', 'Driver: Ali', 'Vehicle: SBA1234A', 'Vehicle type: V-Class',
].join('\n');

const booking = (patch: Row = {}): Row => ({
  status: 'COMPLETED', notes: LIMO_NOTES, start_date: '2026-12-12', end_date: '2026-12-12',
  customer_code: ACCOUNT_ID, customer_name: 'Alex Example (Example Mobility)', ...patch,
});

beforeEach(() => {
  m.handlers = [];
  m.calls = [];
  on(/FROM bookings/, [booking()]);
  on(/fc_limousine_job_charges/, [
    { charge_type: 'BASE_FARE', description: null, amount: 450 },
    { charge_type: 'PARKING', description: 'T3', amount: 37.5 },
  ]);
  on(/fc_limousine_account_mx_customers/, [{ mx_customer: 'C00000430' }]);
});

describe('loadInvoiceJob — Limousine', () => {
  it('reads the job, its charges, the account customer number and the cancellation', async () => {
    on(/fc_limousine_job_cancellations/, [{ charge_percent: 50 }]);
    const job = await loadInvoiceJob(executor, 'LIMOUSINE', JOB_ID, NOW);
    expect(job).toEqual({
      accountId: ACCOUNT_ID,
      accountName: 'Alex Example (Example Mobility)',
      facts: {
        kind: 'LIMOUSINE', jobCode: 'L7P0AAH', serviceType: 'TRANSFER', jobDate: '2026-12-12', completed: true,
        mxCustomer: 'C00000430', cancellation: 50,
        lines: [
          { chargeType: 'BASE_FARE', description: '', amount: '450.00' },
          { chargeType: 'PARKING', description: 'T3', amount: '37.50' },
        ],
      },
    });
    expect(m.calls.every((c) => !c.sql.includes(JOB_ID))).toBe(true);
  });

  it('treats a PENDING job past its auto-complete time as completed, and a future one as not', async () => {
    on(/FROM bookings/, [booking({ status: 'PENDING' })]);
    expect((await loadInvoiceJob(executor, 'LIMOUSINE', JOB_ID, NOW))?.facts.completed).toBe(true);
    on(/FROM bookings/, [booking({ status: 'PENDING', start_date: '2026-12-20', end_date: '2026-12-20' })]);
    expect((await loadInvoiceJob(executor, 'LIMOUSINE', JOB_ID, NOW))?.facts.completed).toBe(false);
  });

  it('does not count a cancelled booking status as completed', async () => {
    on(/FROM bookings/, [booking({ status: 'CANCELLED' })]);
    expect((await loadInvoiceJob(executor, 'LIMOUSINE', JOB_ID, NOW))?.facts.completed).toBe(false);
  });

  it('returns null for a booking that is not a limousine job, an unknown id, or a malformed id', async () => {
    on(/FROM bookings/, [booking({ notes: 'plain rental booking' })]);
    expect(await loadInvoiceJob(executor, 'LIMOUSINE', JOB_ID, NOW)).toBeNull();
    on(/FROM bookings/, []);
    expect(await loadInvoiceJob(executor, 'LIMOUSINE', JOB_ID, NOW)).toBeNull();
    const before = m.calls.length;
    expect(await loadInvoiceJob(executor, 'LIMOUSINE', "x' OR 1=1 --", NOW)).toBeNull();
    expect(m.calls.length).toBe(before);
  });

  it('reads no cancellation while that table does not exist yet', async () => {
    on(/fc_limousine_job_cancellations/, () => { throw Object.assign(new Error('Invalid object name'), { number: 208 }); });
    expect((await loadInvoiceJob(executor, 'LIMOUSINE', JOB_ID, NOW))?.facts.cancellation).toBeNull();
  });

  it('passes on any other database error', async () => {
    on(/fc_limousine_job_cancellations/, () => { throw new Error('deadlock'); });
    await expect(loadInvoiceJob(executor, 'LIMOUSINE', JOB_ID, NOW)).rejects.toThrow('deadlock');
  });
});

describe('loadInvoiceJob — Chauffeur', () => {
  const chauffeurRow = (patch: Row = {}): Row => ({
    id: JOB_ID, job_code: 'C7P0AAH', account_id: ACCOUNT_ID, account_name: 'Example Mobility', customer_name: null, customer_phone: null,
    job_date: '2026-12-12', start_time: '08:00', end_time: '18:00', driver_name: 'Ali', job_type: 'IN_HOUSE', subcon_id: null, subcon_name: null,
    location: null, entering_malaysia: false, notes: null, status: 'ASSIGNED', created_at: new Date('2026-12-10T00:00:00Z'), cancellation_percent: null,
    ...patch,
  });

  beforeEach(() => {
    on(/fc_chauffeur_jobs/, [chauffeurRow()]);
    on(/fc_chauffeur_job_charges/, [{ charge_type: 'CHAUFFEUR', description: '08:00-18:00', amount: 280 }]);
  });

  it('reads a chauffeur job; assigned and 24h past its end counts as completed', async () => {
    const job = await loadInvoiceJob(executor, 'CHAUFFEUR', JOB_ID, NOW);
    expect(job?.facts).toEqual({
      kind: 'CHAUFFEUR', jobCode: 'C7P0AAH', serviceType: null, jobDate: '2026-12-12', completed: true,
      mxCustomer: 'C00000430', cancellation: null, lines: [{ chargeType: 'CHAUFFEUR', description: '08:00-18:00', amount: '280.00' }],
    });
    expect(job?.accountId).toBe(ACCOUNT_ID);
  });

  it('is not completed while unassigned or before the 24h mark', async () => {
    on(/fc_chauffeur_jobs/, [chauffeurRow({ driver_name: null })]);
    expect((await loadInvoiceJob(executor, 'CHAUFFEUR', JOB_ID, NOW))?.facts.completed).toBe(false);
    on(/fc_chauffeur_jobs/, [chauffeurRow({ job_date: '2026-12-14' })]);
    expect((await loadInvoiceJob(executor, 'CHAUFFEUR', JOB_ID, NOW))?.facts.completed).toBe(false);
  });

  it('reads the cancellation percent from the job row', async () => {
    on(/fc_chauffeur_jobs/, [chauffeurRow({ cancellation_percent: 100 })]);
    expect((await loadInvoiceJob(executor, 'CHAUFFEUR', JOB_ID, NOW))?.facts.cancellation).toBe(100);
  });
});
