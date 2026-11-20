import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;
type Handler = Row[] | ((inputs: Record<string, unknown>) => Row[]);

const m = vi.hoisted(() => ({
  handlers: [] as Array<[RegExp, Handler]>,
  calls: [] as { sql: string; inputs: Record<string, unknown> }[],
  getReadPool: vi.fn(),
  getPool: vi.fn(),
  schema: vi.fn(),
}));

const pool = {
  request: () => {
    const inputs: Record<string, unknown> = {};
    const r = {
      input(name: string, _t: unknown, v: unknown) { inputs[name] = v; return r; },
      query: async (q: string) => {
        m.calls.push({ sql: q, inputs });
        const hit = m.handlers.find(([re]) => re.test(q));
        const out = hit ? (typeof hit[1] === 'function' ? hit[1](inputs) : hit[1]) : [];
        return { recordset: out };
      },
    };
    return r;
  },
};

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', Int: 'Int', MAX: -1 },
}));
vi.mock('./schema', () => ({ hasPreopenQcSchema: m.schema }));

import { findPreopenBaseline, withoutRepairedMarks } from './baseline';
import { usedSincePassSql } from './usedSince';

const PRE_COND = 'pre-cond-1';
const STORED = 'stored-cond-1';

const condRow = (over: Row = {}): Row => ({
  id: PRE_COND, voucher_id: 900, section_key: 'bodywork', role: 'CHECKLIST', vehicle_number: 'SBA1234A',
  chassis_no: null, agreement_no: null, job_id: null, visit_seq: null, diagram_type: 'CAR',
  odometer_km: 5000, energy: 'FUEL', fuel_eighths: 8, battery_pct: null, cleanliness: null, remarks: '',
  gps_status: 'OK', gps_lat: null, gps_lng: null, gps_accuracy_m: null, inspector_mobile_user_id: 'mu-9',
  inspector_name: 'Prep', captured_at: null, baseline_condition_id: null,
  locked_at: new Date('2026-11-01T00:00:00Z'), created_at: null, updated_at: null, ...over,
});

const markRow = (id: string, conditionId = PRE_COND): Row => ({
  id, condition_id: conditionId, view: 'LEFT', x: 0.5, y: 0.5, zone: 'Front door (L)', damage_type: 'SCRATCH',
  severity: 'MINOR', note: '', status: 'PRE_EXISTING', baseline_mark_id: null, created_at: null,
});

const passed = (over: Row = {}): Row => ({
  status: 'QC_PASSED', condition_id: PRE_COND, consumed_at: null, lapsed_at: null, ...over,
});

function on(re: RegExp, h: Handler): void {
  m.handlers.unshift([re, h]);
}

/** The world: the open leg's stored baseline, the plate's latest check, conditions, marks, DONE BODYWORK actions. */
function world(o: { stored?: string | null; latest?: Row | null; conditions?: Row[]; marks?: Row[]; repaired?: string[][] } = {}) {
  on(/SELECT baseline_condition_id FROM fc_vehicle_conditions/, o.stored ? [{ baseline_condition_id: o.stored }] : []);
  on(/FROM fc_preopen_checks p[\s\S]*WHERE p\.vehicle_number = @plate/, o.latest === null ? [] : [o.latest ?? passed()]);
  const conditions = o.conditions ?? [condRow()];
  on(/FROM fc_vehicle_conditions c\s+WHERE c\.id = @id AND c\.locked_at IS NOT NULL/, (i) => conditions.filter((c) => c.id === i.id));
  const marks = o.marks ?? [markRow('m1'), markRow('m2'), markRow('m3')];
  on(/FROM fc_vehicle_condition_marks m/, (i) => marks.filter((mk) => mk.condition_id === i.condition_id));
  on(/FROM fc_preopen_actions a/, (o.repaired ?? []).map((ids) => ({ mark_ids: JSON.stringify(ids) })));
}

const sqlOf = (re: RegExp) => m.calls.filter((c) => re.test(c.sql));
const input = { voucherId: 42, sectionKey: 'open', plate: 'sba 1234a' };

beforeEach(() => {
  vi.clearAllMocks();
  m.handlers.length = 0;
  m.calls.length = 0;
  m.getReadPool.mockResolvedValue(pool);
  m.schema.mockResolvedValue(true);
});

describe('findPreopenBaseline', () => {
  it('a blank plate: null before any pool call', async () => {
    expect(await findPreopenBaseline({ ...input, plate: '  ' })).toBeNull();
    expect(m.getReadPool).not.toHaveBeenCalled();
  });

  it('schema absent: null, nothing but the probe', async () => {
    m.schema.mockResolvedValue(false);
    world();
    expect(await findPreopenBaseline(input)).toBeNull();
    expect(m.calls).toHaveLength(0);
  });

  it('nothing stored: the plate’s latest QC-passed, unconsumed, unlapsed check’s condition (read pool only)', async () => {
    world();
    const b = await findPreopenBaseline(input);
    expect(b).toMatchObject({ id: PRE_COND, role: 'CHECKLIST', vehicleNumber: 'SBA1234A', odometerKm: 5000 });
    expect(b?.marks.map((mk) => mk.id)).toEqual(['m1', 'm2', 'm3']);
    expect(m.getPool).not.toHaveBeenCalled();
    expect(sqlOf(/SELECT baseline_condition_id/)[0].inputs).toEqual({ voucher_id: 42, section_key: 'open' });
    const latest = sqlOf(/FROM fc_preopen_checks p[\s\S]*WHERE p\.vehicle_number/)[0];
    expect(latest.inputs).toEqual({ plate: 'SBA1234A' });
    expect(latest.sql).toMatch(/SELECT TOP 1/);
    expect(latest.sql).toMatch(/ORDER BY p\.submitted_at DESC/);
    // The baseline condition must be locked; RESOLVED marks are not part of a baseline.
    expect(sqlOf(/FROM fc_vehicle_conditions c\s+WHERE c\.id/)[0].sql).toMatch(/locked_at IS NOT NULL/);
    expect(sqlOf(/FROM fc_vehicle_condition_marks/)[0].sql).toMatch(/status <> 'RESOLVED'/);
    // The same used-since-pass rule as the hand-over guard (rental events and warned hand-overs).
    expect(latest.sql).toContain(usedSincePassSql());
    // No lock hints: a read outside any transaction.
    expect(m.calls.some((c) => /UPDLOCK|HOLDLOCK/.test(c.sql))).toBe(false);
  });

  it.each([
    ['consumed', passed({ consumed_at: new Date() })],
    ['lapsed', passed({ status: 'LAPSED', lapsed_at: new Date() })],
    ['not passed yet', passed({ status: 'READY_FOR_QC' })],
    ['failed', passed({ status: 'QC_FAILED' })],
    ['passed without a condition', passed({ condition_id: null })],
    ['passed but used since (a hand-over or return the guard already counts)', passed({ used_since_pass: 1 })],
  ])('nothing stored and the latest check is %s: null', async (_label, latest) => {
    world({ latest });
    expect(await findPreopenBaseline(input)).toBeNull();
    expect(sqlOf(/FROM fc_vehicle_condition_marks/)).toHaveLength(0);
  });

  it('nothing stored and no check for the plate: null', async () => {
    world({ latest: null });
    expect(await findPreopenBaseline(input)).toBeNull();
  });

  it('a newer un-passed check hides an older pass: only the latest check is read (TOP 1 by submitted_at)', async () => {
    world({ latest: passed({ status: 'SUBMITTED', condition_id: 'newer-cond' }) });
    expect(await findPreopenBaseline(input)).toBeNull();
  });

  it('stability (open question 9): a stored baseline id wins regardless of the check’s status', async () => {
    world({
      stored: STORED,
      latest: passed({ status: 'CONSUMED', consumed_at: new Date() }),
      conditions: [condRow({ id: STORED })],
      marks: [markRow('s1', STORED)],
    });
    const b = await findPreopenBaseline(input);
    expect(b?.id).toBe(STORED);
    expect(b?.marks.map((mk) => mk.id)).toEqual(['s1']);
    expect(sqlOf(/FROM fc_preopen_checks p\s+WHERE p\.vehicle_number/)).toHaveLength(0);
  });

  it('a stored baseline that no longer resolves (unlocked / other plate) falls back to the plate lookup', async () => {
    world({ stored: STORED, conditions: [condRow(), condRow({ id: STORED, vehicle_number: 'SZZ9999Z' })] });
    expect((await findPreopenBaseline(input))?.id).toBe(PRE_COND);
    m.calls.length = 0;
    m.handlers.length = 0;
    world({ stored: STORED, conditions: [condRow()] });
    expect((await findPreopenBaseline(input))?.id).toBe(PRE_COND);
  });

  it('owner decision Q11: marks repaired in prep (BODYWORK action DONE) are not part of the baseline', async () => {
    world({ repaired: [['m2'], ['m3', 'not-a-mark']] });
    const b = await findPreopenBaseline(input);
    expect(b?.marks.map((mk) => mk.id)).toEqual(['m1']);
    const q = sqlOf(/FROM fc_preopen_actions a/)[0];
    expect(q.inputs).toEqual({ condition_id: PRE_COND });
    expect(q.sql).toMatch(/a\.category = 'BODYWORK'/);
    expect(q.sql).toMatch(/a\.status = 'DONE'/);
    expect(q.sql).toMatch(/p\.condition_id = @condition_id/);
  });

  it('a WAIVED or action-less mark stays (only DONE BODYWORK actions are read)', async () => {
    world({ repaired: [] });
    expect((await findPreopenBaseline(input))?.marks).toHaveLength(3);
  });
});

describe('withoutRepairedMarks', () => {
  it('drops the repaired ids without mutating the input', () => {
    const base = { id: 'c', marks: [{ id: 'a' }, { id: 'b' }] } as never as Parameters<typeof withoutRepairedMarks>[0];
    const out = withoutRepairedMarks(base, new Set(['b']));
    expect(out.marks.map((mk) => mk.id)).toEqual(['a']);
    expect(base.marks).toHaveLength(2);
    expect(withoutRepairedMarks(base, new Set())).toBe(base);
  });
});
