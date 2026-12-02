import { beforeEach, describe, expect, it, vi } from 'vitest';

type Bound = { name: string; value: unknown };
type Call = { inputs: Bound[]; text: string; via: 'read' | 'tx' };

const calls: Call[] = [];
let results: { recordset: unknown[] }[] = [];

function fakeRequest(via: 'read' | 'tx') {
  return () => {
    const call: Call = { inputs: [], text: '', via };
    const req = {
      input(name: string, _type: unknown, value: unknown) {
        call.inputs.push({ name, value });
        return req;
      },
      async query(text: string) {
        call.text = text;
        calls.push(call);
        return results.shift() ?? { recordset: [] };
      },
    };
    return req;
  };
}

vi.mock('@/lib/db', () => {
  const t = (name: string) => Object.assign((len?: unknown) => ({ name, len }), { typeName: name });
  return {
    getReadPool: vi.fn(async () => ({ request: fakeRequest('read') })),
    sql: { Int: t('Int'), NVarChar: t('NVarChar'), Date: t('Date') },
  };
});
vi.mock('@/lib/maintenance/rules', () => ({ singaporeToday: () => '2026-12-02' }));

import { eligibleBackToBackVehicles, isEligibleBackToBackVehicle } from './eligibility';

const R = 'SNB1234A';
const A = 'SKA5678B';

/** Query 1: the source job and R's customer. */
const jobRow = (over: Record<string, unknown> = {}) => ({
  vehicle_number: R, replacement_vehicle: A, company: 'Acme Pte Ltd',
  ag_customer_code: 'C001', ag_customer_name: 'ACME PTE LTD', fl_customer_name: 'Acme Pte Ltd',
  ...over,
});

/** Query 2: one candidate with every flag clear (eligible). */
const cand = (plate: string, over: Record<string, unknown> = {}) => ({
  plate, stored_plate: plate, reg_plate: plate, agreement: `AG-${plate}`, model: 'Toyota Hiace', customer_key: 'C001',
  lease_active: 1, other_customer: 0, is_replacement: 0, on_open_job: 0, in_custody: 0, open_breakdown: 0,
  ...over,
});

const queue = (...sets: unknown[][]) => {
  results = sets.map((recordset) => ({ recordset }));
};

beforeEach(() => {
  calls.length = 0;
  results = [];
});

describe('eligibleBackToBackVehicles — agreements path', () => {
  it("lists the customer's other leased vehicles with model and agreement", async () => {
    queue([jobRow()], [cand('SKC9012C'), cand('SKD3456D', { model: null, agreement: null })]);
    await expect(eligibleBackToBackVehicles('job-1')).resolves.toEqual({
      customerCode: 'C001',
      company: 'Acme Pte Ltd',
      source: 'agreements',
      vehicles: [
        { plate: 'SKC9012C', storedPlate: 'SKC9012C', model: 'Toyota Hiace', agreementNo: 'AG-SKC9012C' },
        { plate: 'SKD3456D', storedPlate: 'SKD3456D', model: null, agreementNo: null },
      ],
    });
    expect(calls[1].inputs).toEqual(expect.arrayContaining([
      { name: 'code', value: 'C001' },
      { name: 'today', value: '2026-12-02' },
    ]));
    expect(calls[1].text).toMatch(/a\.customer_code = @code/);
    expect(calls[1].text).toMatch(/a\.status = 'ACTIVE'/);
  });

  it('acceptance 3: no other vehicle → an empty list', async () => {
    queue([jobRow()], []);
    const out = await eligibleBackToBackVehicles('job-1');
    expect(out.vehicles).toEqual([]);
    expect(out.source).toBe('agreements');
  });

  it('acceptance 4: a vehicle on another open job, in open custody or on an open breakdown case is not listed', async () => {
    queue([jobRow()], [
      cand('SKB0001A', { on_open_job: 1 }),
      cand('SKB0002B', { in_custody: 1 }),
      cand('SKB0003C', { open_breakdown: 1 }),
      cand('SKC9012C'),
    ]);
    const out = await eligibleBackToBackVehicles('job-1');
    expect(out.vehicles.map((v) => v.plate)).toEqual(['SKC9012C']);
    const text = calls[1].text;
    expect(text).toMatch(/FROM fc_detailing_jobs j[\s\S]*j\.status NOT IN \('COMPLETED', 'CANCELLED', 'FAILED'\)/);
    expect(text).toMatch(/j\.vehicle_number[\s\S]*j\.replacement_vehicle/);
    expect(text).toMatch(/FROM fc_vehicle_custody vc[\s\S]*vc\.in_at IS NULL/);
    expect(text).toMatch(/FROM breakdown_cases bc[\s\S]*bc\.resolved_at IS NULL/);
  });

  it('acceptance 5: a different customer’s vehicle is never listed', async () => {
    queue([jobRow()], [
      cand('SKX1111X', { customer_key: 'C999' }),
      cand('SKY2222Y', { other_customer: 1 }),
      cand('SKC9012C'),
    ]);
    const out = await eligibleBackToBackVehicles('job-1');
    expect(out.vehicles.map((v) => v.plate)).toEqual(['SKC9012C']);
    expect(calls[1].text).toMatch(/o\.customer_code[\s\S]*<> @code/);
  });

  it('excludes replacement cars (pool, open cover, Replacement availability status)', async () => {
    queue([jobRow()], [cand('SKR0001R', { is_replacement: 1 }), cand('SKC9012C')]);
    const out = await eligibleBackToBackVehicles('job-1');
    expect(out.vehicles.map((v) => v.plate)).toEqual(['SKC9012C']);
    const text = calls[1].text;
    expect(text).toMatch(/FROM fc_replacement_pool/);
    expect(text).toMatch(/FROM fc_replacement_events e[\s\S]*e\.released_at IS NULL/);
    expect(text).toMatch(/FROM fc_vehicle_availability va[\s\S]*'Replacement%'/);
  });

  it('excludes an ended (or not yet started) lease', async () => {
    queue([jobRow()], [cand('SKE0001E', { lease_active: 0 }), cand('SKC9012C')]);
    const out = await eligibleBackToBackVehicles('job-1');
    expect(out.vehicles.map((v) => v.plate)).toEqual(['SKC9012C']);
    expect(calls[1].text).toMatch(/CAST\(a\.enddate AS date\) >= @today/);
    expect(calls[1].text).toMatch(/CAST\(a\.startdate AS date\) <= @today/);
  });

  it('never lists R or A, matched on either agreement plate column and spacing/case', async () => {
    queue([jobRow({ vehicle_number: 'snb 1234a' })], [
      cand('SNB1234A'),
      cand('XA1', { reg_plate: 'SKA5678B' }),
      cand('SKC9012C'),
    ]);
    const out = await eligibleBackToBackVehicles('job-1');
    expect(out.vehicles.map((v) => v.plate)).toEqual(['SKC9012C']);
  });

  it('lists a plate once (two agreements for one vehicle)', async () => {
    queue([jobRow()], [cand('SKC9012C', { agreement: 'AG-2' }), cand('SKC9012C', { agreement: 'AG-1' })]);
    const out = await eligibleBackToBackVehicles('job-1');
    expect(out.vehicles).toEqual([{ plate: 'SKC9012C', storedPlate: 'SKC9012C', model: 'Toyota Hiace', agreementNo: 'AG-2' }]);
  });

  it('keeps each vehicle’s stored spelling beside the matching key (blank → the key)', async () => {
    queue([jobRow()], [cand('SKC9012C', { stored_plate: 'SKC 9012C' }), cand('SKD3456D', { stored_plate: '  ' })]);
    const out = await eligibleBackToBackVehicles('job-1');
    expect(out.vehicles.map((v) => [v.plate, v.storedPlate])).toEqual([['SKC9012C', 'SKC 9012C'], ['SKD3456D', 'SKD3456D']]);
    expect(calls[1].text).toMatch(/AS stored_plate/);
  });

  it('falls back to the agreement customer name when the job has no company', async () => {
    queue([jobRow({ company: '  ' })], []);
    expect((await eligibleBackToBackVehicles('job-1')).company).toBe('ACME PTE LTD');
  });
});

describe('eligibleBackToBackVehicles — fleet listing fallback', () => {
  it('uses fc_fleet_listing.customer_name only when R has no ACTIVE agreement', async () => {
    queue([jobRow({ ag_customer_code: null, ag_customer_name: null })], [
      cand('SKC9012C', { customer_key: 'ACME PTE LTD', agreement: null }),
      cand('SKF0001F', { customer_key: 'OTHER CO', agreement: null }),
    ]);
    const out = await eligibleBackToBackVehicles('job-1');
    expect(out).toEqual({
      customerCode: null,
      company: 'Acme Pte Ltd',
      source: 'fleet-listing',
      vehicles: [{ plate: 'SKC9012C', storedPlate: 'SKC9012C', model: 'Toyota Hiace', agreementNo: null }],
    });
    expect(calls[1].inputs).toEqual(expect.arrayContaining([{ name: 'custName', value: 'ACME PTE LTD' }]));
    expect(calls[1].text).toMatch(/FROM fc_fleet_listing fl/);
    expect(calls[1].text).toMatch(/LTRIM\(RTRIM\(fl\.vehicle_no\)\) AS stored_plate/);
    expect(calls[1].text).toMatch(/UPPER\(LTRIM\(RTRIM\(fl\.customer_name\)\)\) = @custName/);
    expect(calls[1].text).toMatch(/TRY_CONVERT\(date, LEFT\(LTRIM\(fl\.contract_end_date\), 10\), 23\)/);
  });

  it('applies the same busy / replacement / lease exclusions on the fallback', async () => {
    queue([jobRow({ ag_customer_code: null })], [
      cand('SKB0001A', { customer_key: 'ACME PTE LTD', on_open_job: 1 }),
      cand('SKE0001E', { customer_key: 'ACME PTE LTD', lease_active: 0 }),
      cand('SKY2222Y', { customer_key: 'ACME PTE LTD', other_customer: 1 }),
    ]);
    expect((await eligibleBackToBackVehicles('job-1')).vehicles).toEqual([]);
  });

  it('IDLE or a blank fleet customer means no customer: none, no candidate query', async () => {
    for (const name of ['IDLE', ' idle ', '', null]) {
      calls.length = 0;
      queue([jobRow({ ag_customer_code: null, fl_customer_name: name })]);
      const out = await eligibleBackToBackVehicles('job-1');
      expect(out).toMatchObject({ customerCode: null, source: 'none', vehicles: [] });
      expect(calls).toHaveLength(1);
    }
  });
});

describe('eligibleBackToBackVehicles — edges', () => {
  it('an unknown job → none', async () => {
    queue([]);
    await expect(eligibleBackToBackVehicles('nope')).resolves.toEqual({
      customerCode: null, company: '', vehicles: [], source: 'none',
    });
  });

  it('a blank or over-long job id → none without touching the DB', async () => {
    expect((await eligibleBackToBackVehicles('  ')).source).toBe('none');
    expect((await eligibleBackToBackVehicles('x'.repeat(101))).source).toBe('none');
    expect(calls).toHaveLength(0);
  });

  it('every value is bound — no plate, code or name is interpolated into the SQL', async () => {
    queue([jobRow()], [cand('SKC9012C')]);
    await eligibleBackToBackVehicles("job-1'; DROP TABLE x--");
    for (const c of calls) {
      for (const literal of [R, A, 'C001', 'ACME', 'Acme', 'DROP TABLE', '2026-12-02']) {
        expect(c.text).not.toContain(literal);
      }
    }
    expect(calls[0].inputs).toEqual(expect.arrayContaining([{ name: 'jobId', value: "job-1'; DROP TABLE x--" }]));
    expect(calls[1].inputs).toEqual(expect.arrayContaining([{ name: 'r', value: R }, { name: 'a', value: A }]));
  });

  it('runs on the given transaction instead of the read pool', async () => {
    queue([jobRow()], [cand('SKC9012C')]);
    const tx = { request: vi.fn(fakeRequest('tx')) };
    await eligibleBackToBackVehicles('job-1', tx as never);
    expect(calls.map((c) => c.via)).toEqual(['tx', 'tx']);
  });
});

describe('isEligibleBackToBackVehicle', () => {
  it('true for a listed plate, normalised (case, spaces)', async () => {
    queue([jobRow()], [cand('SKC9012C')]);
    await expect(isEligibleBackToBackVehicle('job-1', ' skc 9012c ')).resolves.toBe(true);
  });

  it('acceptance 5: false for a different customer’s vehicle', async () => {
    queue([jobRow()], [cand('SKX1111X', { customer_key: 'C999' }), cand('SKC9012C')]);
    await expect(isEligibleBackToBackVehicle('job-1', 'SKX1111X')).resolves.toBe(false);
  });

  it('false for a busy vehicle, R, A or a blank plate', async () => {
    queue([jobRow()], [cand('SKB0001A', { on_open_job: 1 })]);
    await expect(isEligibleBackToBackVehicle('job-1', 'SKB0001A')).resolves.toBe(false);
    queue([jobRow()], [cand(R), cand(A)]);
    await expect(isEligibleBackToBackVehicle('job-1', R)).resolves.toBe(false);
    calls.length = 0;
    await expect(isEligibleBackToBackVehicle('job-1', '  ')).resolves.toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('runs inside the caller’s transaction', async () => {
    queue([jobRow()], [cand('SKC9012C')]);
    const tx = { request: vi.fn(fakeRequest('tx')) };
    await expect(isEligibleBackToBackVehicle('job-1', 'SKC9012C', tx as never)).resolves.toBe(true);
    expect(calls.every((c) => c.via === 'tx')).toBe(true);
  });
});
