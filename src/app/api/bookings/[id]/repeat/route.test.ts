import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { composeBookingNotes, formatJobCodeLine, formatPickupTimeLine, formatServiceTypeLine, formatStopLines, jobCodeOf } from '@/lib/limousineTrip';

const m = vi.hoisted(() => ({ queries: [] as { sql: string; inputs: Record<string, unknown> }[], commit: vi.fn(), rollback: vi.fn() }));

vi.mock('@/server/accessControl', () => ({ requireModuleCreate: vi.fn(async () => ({ userId: 7 })) }));
vi.mock('@/server/audit', () => ({ logActionAudit: vi.fn(async () => undefined) }));

const SOURCE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const SOURCE_NOTES = composeBookingNotes([
  formatJobCodeLine('7P0AAH'), formatServiceTypeLine('TRANSFER'), formatPickupTimeLine('09:00'),
  ...formatStopLines('PICKUP', [{ locationType: 'NON_AIRPORT', detail: 'Hotel A' }]),
  ...formatStopLines('DROPOFF', [{ locationType: 'NON_AIRPORT', detail: 'Office B' }]),
], 'VIP guest');

vi.mock('@/lib/db', () => {
  let n = 0;
  const request = () => {
    const inputs: Record<string, unknown> = {};
    const r = {
      input: (name: string, _type: unknown, value: unknown) => { inputs[name] = value; return r; },
      query: async (q: string) => {
        m.queries.push({ sql: q, inputs });
        if (q.includes('FROM bookings WHERE id = @id')) {
          return { recordset: [{ assetnum: '', customer_name: 'Jane (Acme)', customer_code: 'acc-1', start_date: '2026-12-15', end_date: '2026-12-15', daily_rate: null, total_amount: null, notes: SOURCE_NOTES }] };
        }
        if (q.includes("LIKE N'%Job code")) return { recordset: [{ notes: SOURCE_NOTES }] };
        if (q.includes('INSERT INTO bookings')) return { recordset: [{ id: `new-${++n}` }] };
        return { recordset: [] };
      },
    };
    return r;
  };
  return {
    getPool: async () => ({ request }),
    sql: {
      Transaction: class { begin = async () => undefined; commit = m.commit; rollback = m.rollback; },
      Request: class { constructor() { return request(); } },
      UniqueIdentifier: 'UniqueIdentifier', VarChar: (n: number) => `VarChar(${n})`, NVarChar: (n?: number) => `NVarChar(${n})`, Int: 'Int', Date: 'Date',
      Decimal: (p: number, s: number) => `Decimal(${p},${s})`,
    },
  };
});

import { POST } from './route';

const post = (dates: string[]) => POST(
  new NextRequest(`http://test/api/bookings/${SOURCE_ID}/repeat`, { method: 'POST', body: JSON.stringify({ dates }) }),
  { params: Promise.resolve({ id: SOURCE_ID }) },
);

beforeEach(() => { m.queries.length = 0; m.commit.mockReset(); m.rollback.mockReset().mockResolvedValue(undefined); });

describe('POST /api/bookings/[id]/repeat — Master contract windows', () => {
  // Source on 2026-12-15 (inside a Dec-2026 contract); copies inside, on the boundaries and outside it.
  const dates = ['2026-11-30', '2026-12-01', '2026-12-20', '2026-12-31', '2027-01-01'];

  it('copies the charges and subcon cost exactly for every date, inside or outside the window — no re-pricing', async () => {
    const res = await post(dates);
    expect(res.status).toBe(201);
    expect(m.commit).toHaveBeenCalledTimes(1);

    // Never consults Master contract (or any) rates.
    expect(m.queries.some((q) => /master_rates|fc_limousine_rates|general_rates/i.test(q.sql))).toBe(false);

    const copies = m.queries.filter((q) => q.sql.includes('fc_limousine_job_charges'));
    expect(copies).toHaveLength(dates.length);
    for (const q of copies) {
      expect(q.inputs.source).toBe(SOURCE_ID);
      // Every line, unfiltered by charge type (manual lines too), same line numbers.
      expect(q.sql).not.toMatch(/charge_type IN/i);
      expect(q.sql).toMatch(/SELECT @target, line_no, charge_type, description, amount/);
      expect(q.sql).toMatch(/SELECT @target, line_no, subcon_id, subcon_name, charge_type, description, amount/);
    }
  });

  it('saves re-priced charges for a copy in another contract period; the rest copy exactly', async () => {
    const res = await POST(
      new NextRequest(`http://test/api/bookings/${SOURCE_ID}/repeat`, { method: 'POST', body: JSON.stringify({
        dates: ['2026-12-20', '2027-01-01'],
        charges: { '2027-01-01': [{ chargeType: 'BASE_FARE', description: 'Transfer — standard', amount: '100.00' }, { chargeType: 'PARKING', description: 'Car park', amount: '5.00' }] },
      }) }),
      { params: Promise.resolve({ id: SOURCE_ID }) },
    );
    expect(res.status).toBe(201);
    const { data } = (await res.json()) as { data: { id: string; date: string; repriced: boolean }[] };
    expect(data.map((c) => [c.date, c.repriced])).toEqual([['2026-12-20', false], ['2027-01-01', true]]);

    const lineInserts = m.queries.filter((q) => q.sql.includes('VALUES (@booking_id, @line_no, @charge_type'));
    expect(lineInserts.map((q) => [q.inputs.booking_id, q.inputs.line_no, q.inputs.charge_type, q.inputs.amount]))
      .toEqual([[data[1].id, 1, 'BASE_FARE', 100], [data[1].id, 2, 'PARKING', 5]]);
    const copies = m.queries.filter((q) => q.sql.includes('SELECT @target'));
    // In-period copy: charges + subcon copied. Re-priced copy: subcon only.
    expect(copies[0].sql).toMatch(/fc_limousine_job_charges[\s\S]*fc_limousine_job_subcon_costs/);
    expect(copies[1].sql).not.toMatch(/INSERT INTO dbo\.fc_limousine_job_charges/);
    expect(copies[1].sql).toMatch(/fc_limousine_job_subcon_costs/);
  });

  it('rejects re-priced charges for a date that wasn’t picked, or bad amounts', async () => {
    const bad = (charges: unknown) => POST(
      new NextRequest(`http://test/api/bookings/${SOURCE_ID}/repeat`, { method: 'POST', body: JSON.stringify({ dates: ['2026-12-20'], charges }) }),
      { params: Promise.resolve({ id: SOURCE_ID }) },
    );
    expect((await bad({ '2027-01-01': [] })).status).toBe(400);
    expect((await bad({ '2026-12-20': [{ chargeType: 'BASE_FARE', description: '', amount: '-5' }] })).status).toBe(400);
    expect(m.commit).not.toHaveBeenCalled();
  });

  it('puts each copy on its own date with a new Job ID and otherwise identical notes', async () => {
    const body = await (await post(dates)).json() as { data: { jobCode: string; date: string }[] };
    expect(body.data.map((c) => c.date)).toEqual(dates);
    const inserts = m.queries.filter((q) => q.sql.includes('INSERT INTO bookings'));
    expect(inserts.map((q) => (q.inputs.start_date as Date).toISOString().slice(0, 10))).toEqual(dates);
    const codes = inserts.map((q) => jobCodeOf(q.inputs.notes as string));
    expect(new Set([...codes, '7P0AAH']).size).toBe(dates.length + 1);
    for (const q of inserts) expect((q.inputs.notes as string).replace(jobCodeOf(q.inputs.notes as string)!, '7P0AAH')).toBe(SOURCE_NOTES);
  });
});
