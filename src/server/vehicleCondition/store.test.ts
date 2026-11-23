import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { conditionInputSchema, LIMITS } from '@/lib/vehicleCondition/schemas';
import type { VoucherTemplate } from '@/lib/vehicleVouchers/types';

type Inputs = Record<string, unknown>;
type R = Record<string, unknown>;
type Call = { sql: string; inputs: Inputs; tag: string };

/** A tiny stateful fake of the four tables, answering the store's statements by fragment. */
const m = vi.hoisted(() => ({
  calls: [] as Call[],
  commit: vi.fn(),
  rollback: vi.fn(),
  schema: vi.fn(async () => true),
  audit: vi.fn(async (...args: unknown[]) => void args),
  raceRow: null as R | null,
  failOn: null as { frag: string; error: unknown } | null,
  voucher: null as R | null,
  conds: new Map<string, R>(),
  marks: new Map<string, R>(),
  photos: new Map<string, R>(),
  preopenSchema: vi.fn(async () => true),
  repaired: [] as string[],
}));

const dup = () => Object.assign(new Error('Violation of PRIMARY KEY constraint'), { number: 2627 });
const kept = (i: Inputs) => Object.entries(i).filter(([k]) => /^k\d+$/.test(k)).map(([, v]) => String(v));
const condOf = (id: unknown) => m.conds.get(String(id));
const marksOf = (cid: unknown) => [...m.marks.values()].filter((x) => x.condition_id === cid);

function respond(q: string, i: Inputs): { recordset: R[]; rowsAffected: number[] } {
  const out = (recordset: R[] = [], n = 1) => ({ recordset, rowsAffected: [n] });
  if (q.includes('FROM fc_vehicle_voucher_forms')) return out(m.voucher && m.voucher.id === i.voucher_id || m.voucher?.id === i.id ? [m.voucher!] : []);
  if (q.includes('SELECT id FROM fc_vehicle_conditions WHERE voucher_id')) return out(m.raceRow ? [m.raceRow] : []);
  if (q.includes('SELECT id, vehicle_number, locked_at FROM fc_vehicle_conditions')) return out(condOf(i.id) ? [condOf(i.id)!] : []);
  if (q.includes('SELECT id FROM fc_vehicle_condition_marks') && q.includes('id IN (')) {
    const cited = Object.entries(i).filter(([k]) => /^b\d+$/.test(k)).map(([, v]) => String(v));
    return out(cited.filter((id) => m.marks.get(id)?.condition_id === i.condition_id).map((id) => ({ id })));
  }
  if (q.includes('SELECT id, locked_at, baseline_condition_id FROM fc_vehicle_conditions WITH')) {
    return out([...m.conds.values()].filter((c) => c.voucher_id === i.voucher_id && c.section_key === i.section_key));
  }
  if (q.includes('SELECT voucher_id, locked_at FROM fc_vehicle_conditions WITH') || q.includes('SELECT voucher_id FROM fc_vehicle_conditions') || q.includes('SELECT id FROM fc_vehicle_conditions WHERE id')) {
    return out(condOf(i.id) ? [condOf(i.id)!] : []);
  }
  if (q.includes('INSERT INTO fc_vehicle_conditions')) {
    if (m.conds.has(String(i.id))) throw dup();
    m.conds.set(String(i.id), { ...i, inspector_mobile_user_id: i.inspector_id, locked_at: null });
    return out();
  }
  if (/UPDATE fc_vehicle_conditions SET\s+role/.test(q)) {
    m.conds.set(String(i.id), { ...condOf(i.id), ...i, inspector_mobile_user_id: i.inspector_id });
    return out();
  }
  if (q.includes('DELETE FROM fc_vehicle_condition_photos') && q.includes(`kind = 'WALKAROUND' AND angle = @angle`)) {
    for (const [id, p] of m.photos) {
      if (p.condition_id === i.condition_id && p.kind === 'WALKAROUND' && p.angle === i.angle && id !== i.id) m.photos.delete(id);
    }
    return out();
  }
  if (q.includes('UPDATE fc_vehicle_condition_photos')) {
    const p = m.photos.get(String(i.id));
    const hit = p?.condition_id === i.condition_id && p?.kind === 'WALKAROUND';
    if (hit) m.photos.set(String(i.id), { ...p, ...i });
    return out([], hit ? 1 : 0);
  }
  if (q.includes('DELETE FROM fc_vehicle_condition_photos')) {
    const keep = kept(i);
    const doomed = new Set(marksOf(i.condition_id).filter((x) => !keep.includes(String(x.id))).map((x) => x.id));
    for (const [id, p] of m.photos) if (doomed.has(p.mark_id)) m.photos.delete(id);
    return out();
  }
  if (q.includes('DELETE FROM fc_vehicle_condition_marks')) {
    const keep = kept(i);
    for (const x of marksOf(i.condition_id)) {
      if (!keep.includes(String(x.id))) {
        if ([...m.photos.values()].some((p) => p.mark_id === x.id)) throw new Error('FK_vcp_mark violation');
        m.marks.delete(String(x.id));
      }
    }
    return out();
  }
  if (q.includes('UPDATE fc_vehicle_condition_marks')) {
    const hit = m.marks.get(String(i.id))?.condition_id === i.condition_id;
    if (hit) m.marks.set(String(i.id), { ...m.marks.get(String(i.id)), ...i });
    return out([], hit ? 1 : 0);
  }
  if (q.includes('INSERT INTO fc_vehicle_condition_marks')) {
    if (m.marks.has(String(i.id))) throw dup();
    m.marks.set(String(i.id), { ...i });
    return out();
  }
  if (q.includes('SELECT condition_id FROM fc_vehicle_condition_photos WHERE id')) {
    const p = m.photos.get(String(i.id));
    return out(p ? [p] : []);
  }
  if (q.includes('SELECT condition_id FROM fc_vehicle_condition_marks WHERE id')) {
    const mk = m.marks.get(String(i.id));
    return out(mk ? [{ condition_id: mk.condition_id }] : []);
  }
  if (q.includes('COUNT(*) AS n FROM fc_vehicle_condition_photos')) {
    const inBudget = (p: R) => (q.includes(`kind = 'WALKAROUND'`) ? p.kind === 'WALKAROUND' : q.includes(`kind <> 'WALKAROUND'`) ? p.kind !== 'WALKAROUND' : true);
    return out([{ n: [...m.photos.values()].filter((p) => p.condition_id === i.condition_id && inBudget(p)).length }]);
  }
  if (q.includes('INSERT INTO fc_vehicle_condition_photos')) {
    if (m.photos.has(String(i.id))) throw dup();
    m.photos.set(String(i.id), { ...i });
    return out();
  }
  // Readers.
  if (q.includes('JOIN fc_vehicle_condition_marks')) {
    const ids = [...m.conds.values()].filter((c) => c.voucher_id === i.voucher_id).map((c) => c.id);
    return out([...m.marks.values()].filter((x) => ids.includes(x.condition_id)));
  }
  if (q.includes('JOIN fc_vehicle_condition_photos')) {
    const ids = [...m.conds.values()].filter((c) => c.voucher_id === i.voucher_id).map((c) => c.id);
    return out([...m.photos.values()].filter((p) => ids.includes(p.condition_id)));
  }
  if (q.includes('FROM fc_vehicle_condition_marks m')) {
    return out(marksOf(i.condition_id).filter((x) => !q.includes(`<> 'RESOLVED'`) || x.status !== 'RESOLVED'));
  }
  if (q.includes('FROM fc_vehicle_condition_photos p WHERE p.condition_id')) {
    return out([...m.photos.values()].filter((p) => p.condition_id === i.condition_id));
  }
  if (q.includes('TOP 1')) {
    const hits = [...m.conds.values()]
      .filter((c) => c.vehicle_number === i.vehicle_number && c.role === 'CHECK_OUT' && c.locked_at != null)
      .sort((a, b) => String(b.locked_at).localeCompare(String(a.locked_at)));
    return out(hits.slice(0, 1));
  }
  if (q.includes('c.vehicle_number = @vehicle_number AND c.locked_at IS NOT NULL')) {
    return out([...m.conds.values()].filter((c) => c.voucher_id === i.voucher_id && c.section_key === i.section_key && c.vehicle_number === i.vehicle_number && c.locked_at != null));
  }
  if (q.includes('FROM fc_vehicle_conditions c WHERE c.voucher_id')) return out([...m.conds.values()].filter((c) => c.voucher_id === i.voucher_id));
  if (q.includes('FROM fc_vehicle_conditions c WHERE c.id')) return out(condOf(i.id) ? [condOf(i.id)!] : []);
  if (q.includes('IF OBJECT_ID')) {
    const c = [...m.conds.values()].find((x) => x.voucher_id === i.voucher_id && x.section_key === i.section_key && x.locked_at == null);
    if (c) c.locked_at = '2026-10-21T10:00:00.000Z';
    return out([], c ? 1 : 0);
  }
  if (q.includes('FROM fc_preopen_actions')) return out(m.repaired.length ? [{ mark_ids: JSON.stringify(m.repaired) }] : []);
  throw new Error(`unexpected SQL: ${q}`);
}

vi.mock('@/lib/db', () => {
  class Request {
    inputs: Inputs = {};
    tag: string;
    constructor(owner?: unknown) { this.tag = typeof owner === 'string' ? owner : 'tx'; }
    input(name: string, _t: unknown, v: unknown) { this.inputs[name] = v; return this; }
    async query(q: string) {
      m.calls.push({ sql: q, inputs: this.inputs, tag: this.tag });
      if (m.failOn && q.includes(m.failOn.frag)) throw m.failOn.error;
      return respond(q, this.inputs);
    }
    async batch(q: string) {
      m.calls.push({ sql: q, inputs: {}, tag: this.tag });
      return { recordset: [], rowsAffected: [] };
    }
  }
  class Transaction {
    begin = async () => {};
    commit = async () => m.commit();
    rollback = async () => m.rollback();
  }
  const T = (n?: number, s?: number) => `T(${n},${s})`;
  return {
    getPool: vi.fn(async () => ({ request: () => new Request('pool') })),
    getReadPool: vi.fn(async () => ({ request: () => new Request('read') })),
    sql: {
      Transaction, Request, Int: 'Int', TinyInt: 'TinyInt', DateTime2: 'DateTime2', MAX: -1,
      NVarChar: T, VarChar: T, Decimal: T,
    },
  };
});
vi.mock('./schema', () => ({ hasVehicleConditionSchema: m.schema }));
vi.mock('@/server/audit', () => ({ logAudit: m.audit }));
vi.mock('@/server/preopen/schema', () => ({ hasPreopenQcSchema: m.preopenSchema }));

import { sql } from '@/lib/db';
import {
  ConditionError, conditionSpecFor, findBaseline, getConditionsForVoucher, getConditionsForVoucherStaff,
  PLATE_NORM_SQL, linkConditionPhoto, linkConditionPhotoAsStaff, lockSection, parseSectionLocks, upsertCondition, type LinkPhotoInput,
} from './store';
import { carriedMarkId } from './store.carry';

const CID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const MA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CALLER = { mobileUserId: 'u1', name: 'Ahmad' };
const CTX = { sectionCondition: { role: 'CHECK_OUT', vehicle: 'PRIMARY' } as const, vehicleNumber: 'snb 4821k', diagramType: 'CAR' as const };

const mark = (id: string, extra: R = {}) => ({ id, view: 'LEFT', x: 0.5, y: 0.25, damageType: 'SCRATCH', severity: 'MINOR', note: '', status: 'NEW', ...extra });
const payload = (marks: R[] = [mark(MA)], id = CID) => conditionInputSchema.parse({
  id, odometerKm: 1200, energy: 'FUEL', fuelEighths: 6, batteryPct: null, remarks: 'ok',
  gps: { status: 'OK', lat: 1.35, lng: 103.8, accuracyM: 12 }, capturedAt: '2026-10-21T02:00:00.000Z', marks,
});
const upsert = (p = payload(), section = 'open', ctx: Parameters<typeof upsertCondition>[4] = CTX) => upsertCondition(CALLER, 7, section, p, ctx);
const err = async (p: Promise<unknown>): Promise<ConditionError> => {
  try { await p; } catch (e) { return e as ConditionError; }
  throw new Error('expected rejection');
};
const callIdx = (frag: string) => m.calls.findIndex((c) => c.sql.includes(frag));
const count = (frag: string) => m.calls.filter((c) => c.sql.includes(frag)).length;

beforeEach(() => {
  m.calls = [];
  m.failOn = null;
  m.commit.mockClear();
  m.rollback.mockClear();
  m.schema.mockResolvedValue(true);
  m.audit.mockClear();
  m.raceRow = null;
  m.voucher = { id: 7, status: 'DRAFT', created_by_mobile_user: 'u1', section_locks: null };
  m.conds.clear();
  m.marks.clear();
  m.photos.clear();
  m.preopenSchema.mockClear();
  m.preopenSchema.mockResolvedValue(true);
  m.repaired = [];
});

describe('upsertCondition — guards', () => {
  it('404 for a foreign or missing voucher', async () => {
    m.voucher = { ...m.voucher!, created_by_mobile_user: 'someone-else' };
    expect((await err(upsert())).code).toBe('NOT_FOUND');
    m.voucher = null;
    const e = await err(upsert());
    expect([e.code, e.status]).toEqual(['NOT_FOUND', 404]);
    expect(m.rollback).toHaveBeenCalled();
  });

  it('409 NOT_DRAFT for a signed voucher', async () => {
    m.voucher = { ...m.voucher!, status: 'SIGNED' };
    expect(await err(upsert())).toMatchObject({ code: 'NOT_DRAFT', status: 409 });
  });

  it('409 SECTION_LOCKED from section_locks JSON and from a locked condition row', async () => {
    m.voucher = { ...m.voucher!, section_locks: JSON.stringify({ open: '2026-10-21T01:00:00Z' }) };
    expect(await err(upsert())).toMatchObject({ code: 'SECTION_LOCKED', status: 409 });
    m.voucher = { ...m.voucher!, section_locks: null };
    m.conds.set(CID, { id: CID, voucher_id: 7, section_key: 'open', locked_at: '2026-10-21T01:00:00Z' });
    expect(await err(upsert())).toMatchObject({ code: 'SECTION_LOCKED' });
    expect(count('UPDATE fc_vehicle_conditions')).toBe(0);
  });

  it('400 NO_CONDITION when the section has no condition hook; 503 SCHEMA when tables are missing', async () => {
    expect(await err(upsert(payload(), 'open', { ...CTX, sectionCondition: null }))).toMatchObject({ code: 'NO_CONDITION', status: 400 });
    m.schema.mockResolvedValue(false);
    expect(await err(upsert())).toMatchObject({ code: 'SCHEMA', status: 503 });
    expect(m.calls).toHaveLength(0);
  });

  it('ID_CONFLICT with the existing id when the section row has a different id', async () => {
    m.conds.set(OTHER, { id: OTHER, voucher_id: 7, section_key: 'open', locked_at: null });
    const e = await err(upsert());
    expect(e).toMatchObject({ code: 'ID_CONFLICT', status: 409, existingId: OTHER });
  });

  it('ID_CONFLICT (no id leak) when the condition id belongs to another voucher', async () => {
    m.conds.set(CID, { id: CID, voucher_id: 99, section_key: 'open', locked_at: null });
    const e = await err(upsert());
    expect(e.code).toBe('ID_CONFLICT');
    expect(e.existingId).toBeUndefined();
  });

  it('ID_CONFLICT when a mark id already lives under another condition', async () => {
    m.marks.set(MA, { id: MA, condition_id: OTHER });
    expect(await err(upsert())).toMatchObject({ code: 'ID_CONFLICT' });
    expect(m.rollback).toHaveBeenCalled();
    expect(m.commit).not.toHaveBeenCalled();
  });

  it('maps deadlock 1205 / lock timeout 1222 to BUSY 503 and rolls back', async () => {
    m.failOn = { frag: 'fc_vehicle_voucher_forms WITH (UPDLOCK', error: Object.assign(new Error('deadlock'), { number: 1205 }) };
    expect(await err(upsert())).toMatchObject({ code: 'BUSY', status: 503 });
    m.failOn = { frag: 'fc_vehicle_conditions WITH (UPDLOCK', error: { originalError: { info: { number: 1222 } } } };
    expect(await err(upsert())).toMatchObject({ code: 'BUSY' });
    expect(m.rollback).toHaveBeenCalledTimes(2);
  });
});

describe('upsertCondition — writes', () => {
  it('locks the voucher row before the condition row, both index-seeking with a lock timeout, before any write', async () => {
    await upsert();
    const v = callIdx('FROM fc_vehicle_voucher_forms WITH (UPDLOCK, HOLDLOCK) WHERE id = @voucher_id');
    const c = callIdx('FROM fc_vehicle_conditions WITH (UPDLOCK, HOLDLOCK)');
    expect(m.calls[0].sql).toBe('SET LOCK_TIMEOUT 5000;');
    expect(v).toBe(1);
    expect(c).toBe(2);
    expect(m.calls[c].sql).toContain('WHERE voucher_id = @voucher_id AND section_key = @section_key');
    expect(m.calls.at(-1)!.sql).toBe('SET LOCK_TIMEOUT -1;');
    expect(m.calls.every((x) => x.tag === 'tx')).toBe(true);
    expect(m.commit).toHaveBeenCalledTimes(1);
  });

  it('inserts the condition with server-side identity and a normalised plate, returns the DTO', async () => {
    m.conds.set(OTHER, { id: OTHER, voucher_id: 2, section_key: 'open', vehicle_number: 'SNB4821K', locked_at: '2026-10-01T00:00:00Z' });
    const dto = await upsert(payload(), 'open', { ...CTX, baselineConditionId: OTHER, jobId: 'j1', visitSeq: 2 });
    const ins = m.calls.find((x) => x.sql.includes('INSERT INTO fc_vehicle_conditions'))!;
    expect(ins.inputs).toMatchObject({ role: 'CHECK_OUT', vehicle_number: 'SNB4821K', inspector_id: 'u1', inspector_name: 'Ahmad', baseline_condition_id: OTHER, job_id: 'j1', visit_seq: 2 });
    expect(dto).toMatchObject({ id: CID, sectionKey: 'open', vehicleNumber: 'SNB4821K', fuelEighths: 6, marks: [{ id: MA, view: 'LEFT' }], photos: [] });
  });

  it('is idempotent: the same payload twice leaves one condition and one mark, no second insert', async () => {
    const first = await upsert();
    const second = await upsert();
    expect(count('INSERT INTO fc_vehicle_conditions')).toBe(1);
    expect(count('INSERT INTO fc_vehicle_condition_marks')).toBe(1);
    expect(m.calls.filter((c) => /SET\s+role/.test(c.sql)).length).toBe(1);
    expect(m.conds.size).toBe(1);
    expect(m.marks.size).toBe(1);
    expect(second.marks).toEqual(first.marks);
  });

  it('upserts marks by id: updates existing, inserts new, stores the zone from zoneOf', async () => {
    await upsert(payload([mark(MA)]));
    m.calls = [];
    await upsert(payload([mark(MA, { severity: 'MAJOR' }), mark(MB)]), 'open', { ...CTX, zoneOf: (x) => `zone-${x.view}` });
    expect(m.marks.get(MA)).toMatchObject({ severity: 'MAJOR', zone: 'zone-LEFT' });
    expect(m.marks.get(MB)).toMatchObject({ condition_id: CID });
    expect(count('INSERT INTO fc_vehicle_condition_marks')).toBe(1);
    const upd = m.calls.filter((x) => x.sql.includes('UPDATE fc_vehicle_condition_marks'));
    expect(upd.every((x) => x.sql.includes('WHERE id = @id AND condition_id = @condition_id'))).toBe(true);
  });

  it('deletes a dropped mark after deleting its photo rows (FK order); kept marks survive', async () => {
    await upsert(payload([mark(MA), mark(MB)]));
    m.photos.set('p1', { id: 'p1', condition_id: CID, mark_id: MB });
    m.photos.set('p2', { id: 'p2', condition_id: CID, mark_id: MA });
    m.calls = [];
    await upsert(payload([mark(MA)]));
    expect(callIdx('DELETE FROM fc_vehicle_condition_photos')).toBeLessThan(callIdx('DELETE FROM fc_vehicle_condition_marks'));
    expect(m.calls[callIdx('DELETE FROM fc_vehicle_condition_marks')].inputs).toMatchObject({ k0: MA });
    expect([...m.marks.keys()]).toEqual([MA]);
    expect([...m.photos.keys()]).toEqual(['p2']);
  });

  it('an empty mark list deletes every mark of the condition (no NOT IN clause)', async () => {
    await upsert(payload([mark(MA)]));
    m.calls = [];
    await upsert(payload([]));
    expect(m.calls[callIdx('DELETE FROM fc_vehicle_condition_marks')].sql).not.toContain('NOT IN');
    expect(m.marks.size).toBe(0);
  });
});

describe('upsertCondition — cleanliness write-through (damage billing)', () => {
  afterEach(() => vi.unstubAllEnvs());
  const withAnswer = (v: string) => { m.voucher = { ...m.voucher!, form_data: JSON.stringify({ 'close.cleanliness': v }) }; };

  it('flag on: a payload without cleanliness takes the voucher answer (YES → CLEAN, NO → DIRTY)', async () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    withAnswer('NO');
    await upsert(payload(), 'close');
    expect(m.conds.get(CID)!.cleanliness).toBe('DIRTY');
    withAnswer('YES');
    await upsert(payload(), 'close');
    expect(m.conds.get(CID)!.cleanliness).toBe('CLEAN');
  });

  it('flag on: an explicit payload value still wins; bad form_data reads as unanswered', async () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    withAnswer('NO');
    await upsert(conditionInputSchema.parse({ ...payload(), cleanliness: 'ACCEPTABLE' }), 'close');
    expect(m.conds.get(CID)!.cleanliness).toBe('ACCEPTABLE');
    m.voucher = { ...m.voucher!, form_data: '{not json' };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await upsert(payload(), 'close');
    expect(m.conds.get(CID)!.cleanliness).toBeNull();
  });

  it('flag off: unchanged — no payload value means NULL', async () => {
    withAnswer('NO');
    await upsert(payload(), 'close');
    expect(m.conds.get(CID)!.cleanliness).toBeNull();
  });
});

describe('lockSection', () => {
  it('sets locked_at on the caller tx request, schema-guarded in-batch, idempotent', async () => {
    m.conds.set(CID, { id: CID, voucher_id: 7, section_key: 'open', locked_at: null });
    const req = new sql.Request();
    expect(await lockSection(req, 7, 'open')).toBe(true);
    expect(m.calls[0].sql).toMatch(/IF OBJECT_ID\('fc_vehicle_conditions'\) IS NOT NULL[\s\S]*locked_at = GETDATE\(\)[\s\S]*locked_at IS NULL/);
    expect(await lockSection(new sql.Request(), 7, 'open')).toBe(false);
    expect(await lockSection(new sql.Request(), 7, 'close')).toBe(false);
  });
});

describe('reads', () => {
  it('getConditionsForVoucher: 404 for a foreign voucher, else conditions with marks + photos (read pool)', async () => {
    await upsert();
    m.photos.set('p1', { id: 'p1', condition_id: CID, mark_id: MA, kind: 'MARK', url: '/uploads/a.jpg' });
    m.calls = [];
    expect(await err(getConditionsForVoucher(7, { mobileUserId: 'intruder' }))).toMatchObject({ code: 'NOT_FOUND' });
    const out = await getConditionsForVoucher(7, { mobileUserId: 'u1' });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: CID, marks: [{ id: MA }], photos: [{ id: 'p1', markId: MA, url: '/uploads/a.jpg' }] });
    expect(m.calls.every((c) => c.tag === 'read')).toBe(true);
    expect(await getConditionsForVoucherStaff(7)).toHaveLength(1);
  });

  it('reads no-op when the schema is missing', async () => {
    m.schema.mockResolvedValue(false);
    expect(await getConditionsForVoucher(7, { mobileUserId: 'u1' })).toEqual([]);
    expect(await findBaseline({ vehicleNumber: 'SNB4821K' })).toBeNull();
  });

  it('findBaseline prefers the same voucher locked section, else the plate latest locked CHECK_OUT; RESOLVED excluded', async () => {
    m.conds.set('open-1', { id: 'open-1', voucher_id: 7, section_key: 'open', role: 'CHECK_OUT', vehicle_number: 'SNB4821K', locked_at: '2026-10-01T00:00:00Z', gps_status: 'OK' });
    m.conds.set('old', { id: 'old', voucher_id: 3, section_key: 'open', role: 'CHECK_OUT', vehicle_number: 'SNB4821K', locked_at: '2026-01-01T00:00:00Z', gps_status: 'OK' });
    m.conds.set('newest', { id: 'newest', voucher_id: 5, section_key: 'open', role: 'CHECK_OUT', vehicle_number: 'SNB4821K', locked_at: '2026-10-15T00:00:00Z', gps_status: 'OK' });
    m.marks.set('m1', { id: 'm1', condition_id: 'open-1', status: 'NEW', view: 'TOP', x: 0.1, y: 0.1 });
    m.marks.set('m2', { id: 'm2', condition_id: 'open-1', status: 'RESOLVED', view: 'TOP', x: 0.2, y: 0.2 });

    const same = await findBaseline({ vehicleNumber: 'SNB4821K', sameVoucher: { voucherId: 7, sectionKey: 'open' } });
    expect(same?.id).toBe('open-1');
    expect(same?.marks.map((x) => x.id)).toEqual(['m1']);

    m.conds.get('open-1')!.locked_at = null;
    m.calls = [];
    const fallback = await findBaseline({ vehicleNumber: ' snb 4821k ', sameVoucher: { voucherId: 7, sectionKey: 'open' } });
    expect(fallback?.id).toBe('newest');
    const top = m.calls.find((c) => c.sql.includes('TOP 1'))!;
    expect(top.inputs).toMatchObject({ vehicle_number: 'SNB4821K', max_age_days: 400 });
    expect(top.sql).toMatch(/c\.vehicle_number = @vehicle_number AND c\.role = 'CHECK_OUT'[\s\S]*ORDER BY c\.locked_at DESC/);
  });

  it('findBaseline, same voucher only: that section when signed, else nothing — the plate’s last check-out is not looked up', async () => {
    m.conds.set('in-1', { id: 'in-1', voucher_id: 7, section_key: 'cust-in', role: 'CHECK_IN', vehicle_number: 'SNB4821K', locked_at: '2026-10-01T00:00:00Z', gps_status: 'OK' });
    m.conds.set('other', { id: 'other', voucher_id: 5, section_key: 'cust-out', role: 'CHECK_OUT', vehicle_number: 'SNB4821K', locked_at: '2026-10-15T00:00:00Z', gps_status: 'OK' });
    const ask = { vehicleNumber: 'SNB4821K', sameVoucher: { voucherId: 7, sectionKey: 'cust-in' }, sameVoucherOnly: true };
    expect((await findBaseline(ask))?.id).toBe('in-1');

    m.conds.get('in-1')!.locked_at = null;
    m.calls = [];
    expect(await findBaseline(ask)).toBeNull();
    expect(m.calls.some((c) => c.sql.includes('TOP 1'))).toBe(false);
  });
});

describe('linkConditionPhoto', () => {
  const photo = (extra: Partial<LinkPhotoInput> = {}): LinkPhotoInput => ({
    photoId: 'ph-1', conditionId: CID, markId: MA, kind: 'MARK', angle: null, url: '/uploads/s.jpg',
    originalUrl: '/uploads/o.jpg', takenAt: null, gpsLat: null, gpsLng: null, ...extra,
  });
  beforeEach(async () => { await upsert(); m.calls = []; });

  it('locks voucher before condition, inserts once and replays as a no-op', async () => {
    expect(await linkConditionPhoto('u1', photo())).toEqual({ created: true });
    expect(callIdx('fc_vehicle_voucher_forms WITH (UPDLOCK')).toBeLessThan(callIdx('fc_vehicle_conditions WITH (UPDLOCK'));
    expect(await linkConditionPhoto('u1', photo())).toEqual({ created: false });
    expect(count('INSERT INTO fc_vehicle_condition_photos')).toBe(1);
  });

  it('a replay stays a no-op after the section locked; a new photo is SECTION_LOCKED', async () => {
    await linkConditionPhoto('u1', photo());
    m.conds.get(CID)!.locked_at = '2026-10-21T03:00:00Z';
    expect(await linkConditionPhoto('u1', photo())).toEqual({ created: false });
    expect(await err(linkConditionPhoto('u1', photo({ photoId: 'ph-2' })))).toMatchObject({ code: 'SECTION_LOCKED' });
  });

  it('ID_CONFLICT when the photo id is linked to another condition', async () => {
    m.photos.set('ph-1', { id: 'ph-1', condition_id: OTHER });
    expect(await err(linkConditionPhoto('u1', photo()))).toMatchObject({ code: 'ID_CONFLICT' });
  });

  it(`enforces MAX_PHOTOS (${LIMITS.MAX_PHOTOS})`, async () => {
    for (let n = 0; n < LIMITS.MAX_PHOTOS; n++) m.photos.set(`x${n}`, { id: `x${n}`, condition_id: CID });
    expect(await err(linkConditionPhoto('u1', photo()))).toMatchObject({ code: 'LIMIT', status: 409 });
  });

  it('404 for a foreign owner or a mark of another condition; 400 for a non-upload URL', async () => {
    expect(await err(linkConditionPhoto('intruder', photo()))).toMatchObject({ code: 'NOT_FOUND' });
    m.marks.set(MB, { id: MB, condition_id: OTHER });
    expect(await err(linkConditionPhoto('u1', photo({ markId: MB })))).toMatchObject({ code: 'NOT_FOUND' });
    expect(await err(linkConditionPhoto('u1', photo({ url: 'javascript:alert(1)' })))).toMatchObject({ code: 'INVALID', status: 400 });
  });

  it('regression: a condition / mark whose autosave has not landed yet is PENDING (503, retryable), not 404', async () => {
    expect(await err(linkConditionPhoto('u1', photo({ conditionId: OTHER })))).toMatchObject({ code: 'PENDING', status: 503 });
    expect(await err(linkConditionPhoto('u1', photo({ markId: MB })))).toMatchObject({ code: 'PENDING', status: 503 });
    expect(await err(linkConditionPhotoAsStaff(photo({ conditionId: OTHER })))).toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('linkConditionPhoto — walk-around set (damage billing)', () => {
  const shot = (extra: Partial<LinkPhotoInput> = {}): LinkPhotoInput => ({
    photoId: 'wa-front', conditionId: CID, markId: null, kind: 'WALKAROUND', angle: 'FRONT', url: '/uploads/w1.jpg',
    originalUrl: '/uploads/w1o.jpg', takenAt: '2026-10-26T01:00:00.000Z', gpsLat: null, gpsLng: null, ...extra,
  });
  beforeEach(async () => { await upsert(); m.calls = []; vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true'); });
  afterEach(() => vi.unstubAllEnvs());

  it('a retake under the same id replaces the stored image while the leg is open', async () => {
    expect(await linkConditionPhoto('u1', shot())).toEqual({ created: true });
    expect(await linkConditionPhoto('u1', shot({ url: '/uploads/w2.jpg', originalUrl: '/uploads/w2o.jpg' }))).toEqual({ created: false, replaced: true });
    expect(m.photos.get('wa-front')).toMatchObject({ url: '/uploads/w2.jpg', original_url: '/uploads/w2o.jpg', kind: 'WALKAROUND' });
    expect(count('INSERT INTO fc_vehicle_condition_photos')).toBe(1);
  });

  it('after the lock a replay of the same id is a no-op (never replaces signed evidence)', async () => {
    await linkConditionPhoto('u1', shot());
    m.conds.get(CID)!.locked_at = '2026-10-21T03:00:00Z';
    expect(await linkConditionPhoto('u1', shot({ url: '/uploads/w2.jpg' }))).toEqual({ created: false });
    expect(m.photos.get('wa-front')).toMatchObject({ url: '/uploads/w1.jpg' });
  });

  it('keeps one photo per angle: another id for the same angle supersedes the old one', async () => {
    await linkConditionPhoto('u1', shot());
    await linkConditionPhoto('u1', shot({ photoId: 'wa-front-2', url: '/uploads/w3.jpg' }));
    const fronts = [...m.photos.values()].filter((p) => p.angle === 'FRONT');
    expect(fronts.map((p) => p.id)).toEqual(['wa-front-2']);
  });

  it('walk-around photos do not eat the 40 mark-photo budget, and have their own 8', async () => {
    for (let n = 0; n < LIMITS.MAX_PHOTOS; n++) m.photos.set(`x${n}`, { id: `x${n}`, condition_id: CID, kind: 'MARK' });
    expect(await linkConditionPhoto('u1', shot())).toEqual({ created: true });
    expect(await err(linkConditionPhoto('u1', { ...shot(), photoId: 'mk', kind: 'MARK', angle: null, markId: MA }))).toMatchObject({ code: 'LIMIT' });
    for (let n = 0; n < 8; n++) m.photos.set(`w${n}`, { id: `w${n}`, condition_id: CID, kind: 'WALKAROUND', angle: `OLD${n}` });
    expect(await err(linkConditionPhoto('u1', shot({ photoId: 'wa-rear', angle: 'REAR' })))).toMatchObject({ code: 'LIMIT' });
  });

  it('400 for an unknown angle or a walk-around photo tied to a mark', async () => {
    expect(await err(linkConditionPhoto('u1', shot({ angle: 'ROOF' })))).toMatchObject({ code: 'INVALID', status: 400 });
    expect(await err(linkConditionPhoto('u1', shot({ markId: MA })))).toMatchObject({ code: 'INVALID' });
  });

  it('flag off: WALKAROUND behaves as before (same id = no-op, one shared budget, any angle)', async () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', '');
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    expect(await linkConditionPhoto('u1', shot({ angle: 'ROOF' }))).toEqual({ created: true });
    expect(await linkConditionPhoto('u1', shot({ angle: 'ROOF', url: '/uploads/w2.jpg' }))).toEqual({ created: false });
    expect(m.photos.get('wa-front')).toMatchObject({ url: '/uploads/w1.jpg' });
    expect(count('UPDATE fc_vehicle_condition_photos')).toBe(0);
    expect(m.calls.find((c) => c.sql.includes('COUNT(*)'))!.sql).not.toContain('WALKAROUND');
  });
});

describe('linkConditionPhoto — walk-around set (pre-open only)', () => {
  const shot = (extra: Partial<LinkPhotoInput> = {}): LinkPhotoInput => ({
    photoId: 'wa-front', conditionId: CID, markId: null, kind: 'WALKAROUND', angle: 'FRONT', url: '/uploads/w1.jpg',
    originalUrl: '/uploads/w1o.jpg', takenAt: '2026-11-05T01:00:00.000Z', gpsLat: null, gpsLng: null, ...extra,
  });
  beforeEach(async () => {
    await upsert();
    m.calls = [];
    vi.stubEnv('DAMAGE_BILLING_ENABLED', '');
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('400 for an unknown angle or a walk-around photo tied to a mark', async () => {
    expect(await err(linkConditionPhoto('u1', shot({ angle: 'ROOF' })))).toMatchObject({ code: 'INVALID', status: 400 });
    expect(await err(linkConditionPhoto('u1', shot({ markId: MA })))).toMatchObject({ code: 'INVALID' });
  });

  it('a retake under the same id replaces the stored image while the leg is open', async () => {
    expect(await linkConditionPhoto('u1', shot())).toEqual({ created: true });
    expect(await linkConditionPhoto('u1', shot({ url: '/uploads/w2.jpg', originalUrl: '/uploads/w2o.jpg' }))).toEqual({ created: false, replaced: true });
    expect(m.photos.get('wa-front')).toMatchObject({ url: '/uploads/w2.jpg', original_url: '/uploads/w2o.jpg' });
  });

  it('counts against the walk-around budget of 8, not the mark-photo budget', async () => {
    for (let n = 0; n < LIMITS.MAX_PHOTOS; n++) m.photos.set(`x${n}`, { id: `x${n}`, condition_id: CID, kind: 'MARK' });
    expect(await linkConditionPhoto('u1', shot())).toEqual({ created: true });
    expect(m.calls.find((c) => c.sql.includes('COUNT(*)'))!.sql).toContain(`kind = 'WALKAROUND'`);
    for (let n = 0; n < 8; n++) m.photos.set(`w${n}`, { id: `w${n}`, condition_id: CID, kind: 'WALKAROUND', angle: `OLD${n}` });
    expect(await err(linkConditionPhoto('u1', shot({ photoId: 'wa-rear', angle: 'REAR' })))).toMatchObject({ code: 'LIMIT' });
  });
});

describe('helpers', () => {
  it('conditionSpecFor reads an optional section.condition', () => {
    const tpl = { sections: [{ key: 'open', condition: { role: 'CHECK_OUT', vehicle: 'PRIMARY' } }, { key: 'keys' }] } as unknown as VoucherTemplate;
    expect(conditionSpecFor(tpl, 'open')).toEqual({ role: 'CHECK_OUT', vehicle: 'PRIMARY' });
    expect(conditionSpecFor(tpl, 'keys')).toBeNull();
    expect(conditionSpecFor(tpl, 'nope')).toBeNull();
  });

  it('parseSectionLocks tolerates junk', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(parseSectionLocks('{bad')).toEqual({});
    expect(parseSectionLocks(null)).toEqual({});
    expect(parseSectionLocks('{"open":"t"}')).toEqual({ open: 't' });
    spy.mockRestore();
  });
});

describe('review hardening', () => {
  const BASE = '33333333-3333-4333-8333-333333333333';
  const BM = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const seedBaseline = (extra: R = {}) => {
    m.conds.set(BASE, { id: BASE, voucher_id: 3, section_key: 'open', role: 'CHECK_OUT', vehicle_number: 'SNB4821K', locked_at: '2026-10-01T00:00:00Z', ...extra });
    m.marks.set(BM, { id: BM, condition_id: BASE, status: 'NEW' });
  };
  const ctxB = { ...CTX, sectionCondition: { role: 'CHECK_IN', vehicle: 'PRIMARY' } as const, baselineConditionId: BASE };

  it('accepts a locked same-plate baseline and baseline marks that belong to it', async () => {
    seedBaseline();
    const dto = await upsert(payload([mark(MA, { status: 'PRE_EXISTING', baselineMarkId: BM })]), 'close', ctxB);
    expect(dto.baselineConditionId).toBe(BASE);
    expect(dto.marks[0].baselineMarkId).toBe(BM);
  });

  it('400 INVALID for an unlocked / other-plate / missing baseline, a foreign baseline mark, or a mark citing no baseline', async () => {
    seedBaseline({ locked_at: null });
    expect(await err(upsert(payload(), 'close', ctxB))).toMatchObject({ code: 'INVALID', status: 400 });
    seedBaseline({ vehicle_number: 'SGX1A' });
    expect(await err(upsert(payload(), 'close', ctxB))).toMatchObject({ code: 'INVALID' });
    expect(await err(upsert(payload(), 'close', { ...ctxB, baselineConditionId: OTHER }))).toMatchObject({ code: 'INVALID' });
    seedBaseline();
    m.marks.set(MB, { id: MB, condition_id: OTHER });
    expect(await err(upsert(payload([mark(MA, { baselineMarkId: MB })]), 'close', ctxB))).toMatchObject({ code: 'INVALID' });
    expect(await err(upsert(payload([mark(MA, { baselineMarkId: BM })]), 'close', CTX))).toMatchObject({ code: 'INVALID' });
    expect(count('INSERT INTO fc_vehicle_conditions')).toBe(0);
  });

  it('a unique-key race on (voucher, section) returns the winner id as existingId', async () => {
    m.failOn = { frag: 'INSERT INTO fc_vehicle_conditions', error: Object.assign(new Error('dup'), { number: 2601 }) };
    m.raceRow = { id: OTHER };
    expect(await err(upsert())).toMatchObject({ code: 'ID_CONFLICT', existingId: OTHER });
  });

  it('maps mssql ETIMEOUT and pool TimeoutError to BUSY; resets LOCK_TIMEOUT before rollback', async () => {
    m.failOn = { frag: 'fc_vehicle_voucher_forms WITH (UPDLOCK', error: Object.assign(new Error('Timeout'), { code: 'ETIMEOUT' }) };
    expect(await err(upsert())).toMatchObject({ code: 'BUSY', status: 503 });
    expect(m.calls.at(-1)!.sql).toBe('SET LOCK_TIMEOUT -1;');
    m.failOn = { frag: 'fc_vehicle_voucher_forms WITH (UPDLOCK', error: Object.assign(new Error('acquire'), { name: 'TimeoutError' }) };
    expect(await err(upsert())).toMatchObject({ code: 'BUSY' });
  });

  it('audits CONDITION_CREATE once, after commit, on the first insert only', async () => {
    await upsert();
    await upsert();
    expect(m.audit).toHaveBeenCalledTimes(1);
    expect(m.audit.mock.calls[0][0]).toMatchObject({ fieldName: 'CONDITION_CREATE', action: 'CREATE', recordId: CID, userEmail: 'mobile:u1', module: 'vehicle-condition' });
    m.voucher = { ...m.voucher!, status: 'SIGNED' };
    await err(upsert(payload([], OTHER), 'close'));
    expect(m.audit).toHaveBeenCalledTimes(1);
  });

  it('same-voucher baseline must be on the same plate (SWOP replacement section is skipped)', async () => {
    m.conds.set('repl', { id: 'repl', voucher_id: 7, section_key: 'replacement-vehicle', role: 'CHECK_OUT', vehicle_number: 'SGX9999Z', locked_at: '2026-10-20T00:00:00Z' });
    m.conds.set('plate', { id: 'plate', voucher_id: 2, section_key: 'open', role: 'CHECK_OUT', vehicle_number: 'SNB4821K', locked_at: '2026-10-02T00:00:00Z' });
    const b = await findBaseline({ vehicleNumber: 'SNB4821K', sameVoucher: { voucherId: 7, sectionKey: 'replacement-vehicle' } });
    expect(b?.id).toBe('plate');
    const same = await findBaseline({ vehicleNumber: 'sgx 9999z', sameVoucher: { voucherId: 7, sectionKey: 'replacement-vehicle' } });
    expect(same?.id).toBe('repl');
  });

  it('staff photo link skips ownership; mobile link needs a non-empty user id', async () => {
    await upsert();
    const p: LinkPhotoInput = { photoId: 'ph-s', conditionId: CID, markId: null, kind: 'WALKAROUND', angle: 'front', url: '/uploads/s.jpg', originalUrl: null, takenAt: null, gpsLat: null, gpsLng: null };
    m.voucher = { ...m.voucher!, created_by_mobile_user: 'someone-else' };
    expect(await linkConditionPhotoAsStaff(p)).toEqual({ created: true });
    expect(await err(linkConditionPhoto('', { ...p, photoId: 'ph-t' }))).toMatchObject({ code: 'INVALID' });
    expect(await err(linkConditionPhoto('u1', { ...p, photoId: 'ph-t' }))).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('PLATE_NORM_SQL wraps a column identifier and rejects anything else', () => {
    expect(PLATE_NORM_SQL('v.vehicle_number')).toBe(`UPPER(REPLACE(v.vehicle_number, ' ', ''))`);
    expect(() => PLATE_NORM_SQL("x'); DROP TABLE t;--")).toThrow();
  });
});

describe('upsertCondition — pre-open baseline carry (rental open leg, Task 4.15)', () => {
  afterEach(() => vi.unstubAllEnvs());
  const PRE = '44444444-4444-4444-8444-444444444444';
  const OPEN = '55555555-5555-4555-8555-555555555555';
  const [P1, P2, P3, P4] = ['d1', 'd2', 'd3', 'd4'].map((p) => `${p}d1d1d1-d1d1-4d1d-8d1d-d1d1d1d1d1d1`);
  const bm = (id: string, cond: string, extra: R = {}) => m.marks.set(id, {
    id, condition_id: cond, view: 'FRONT', x: 0.3, y: 0.4, zone: 'Bonnet', damage_type: 'DENT', severity: 'MAJOR', note: 'pre', status: 'NEW', baseline_mark_id: null, ...extra,
  });
  /** A locked pre-open bodywork condition: P1 waived/no action, P2 repaired in prep, P3 resolved, P4 waived. */
  const seedPreopen = () => {
    m.conds.set(PRE, { id: PRE, voucher_id: 5, section_key: 'bodywork', role: 'CHECKLIST', vehicle_number: 'SNB4821K', locked_at: '2026-11-01T00:00:00Z' });
    bm(P1, PRE);
    bm(P2, PRE);
    bm(P3, PRE, { status: 'RESOLVED' });
    bm(P4, PRE, { severity: 'MINOR' });
    m.repaired = [P2];
  };
  const ctxOpen = { ...CTX, baselineConditionId: PRE };
  const stored = () => marksOf(CID).map((x) => ({ id: x.id, status: x.status, baseline_mark_id: x.baseline_mark_id }));

  it('flag on: adds the uncited pre-open marks as PRE_EXISTING, except those repaired in prep (Q11)', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    seedPreopen();
    const dto = await upsert(payload(), 'open', ctxOpen);
    expect(stored()).toEqual([
      { id: MA, status: 'NEW', baseline_mark_id: null },
      { id: carriedMarkId(CID, P1), status: 'PRE_EXISTING', baseline_mark_id: P1 },
      { id: carriedMarkId(CID, P4), status: 'PRE_EXISTING', baseline_mark_id: P4 },
    ]);
    expect(dto.marks.map((x) => x.baselineMarkId)).toEqual([null, P1, P4]);
    const carried = m.marks.get(carriedMarkId(CID, P1))!;
    expect(carried).toMatchObject({ view: 'FRONT', x: 0.3, y: 0.4, damage_type: 'DENT', severity: 'MAJOR', note: 'pre' });
  });

  it('reads the repaired set on the read pool BEFORE the condition tx; the tx never reads a fc_preopen_* row', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    seedPreopen();
    await upsert(payload(), 'open', ctxOpen);
    const pre = m.calls.findIndex((c) => c.sql.includes('FROM fc_preopen_actions'));
    expect(m.calls[pre]).toMatchObject({ tag: 'read', inputs: { condition_id: PRE } });
    expect(m.calls[pre].sql).toContain(`a.category = 'BODYWORK' AND a.status = 'DONE'`);
    expect(pre).toBeLessThan(callIdx('SET LOCK_TIMEOUT 5000;'));
    expect(m.calls.filter((c) => c.tag === 'tx' && c.sql.includes('fc_preopen_'))).toEqual([]);
  });

  it('is idempotent and never duplicates a mark the phone already cites (still there or repaired)', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    seedPreopen();
    await upsert(payload(), 'open', ctxOpen);
    await upsert(payload(), 'open', ctxOpen);
    expect(stored()).toHaveLength(3);
    const cited = [mark(MA), mark(MB, { status: 'RESOLVED', baselineMarkId: P1 })];
    await upsert(payload(cited), 'open', ctxOpen);
    expect(stored()).toEqual([
      { id: MA, status: 'NEW', baseline_mark_id: null },
      { id: carriedMarkId(CID, P4), status: 'PRE_EXISTING', baseline_mark_id: P4 },
      { id: MB, status: 'RESOLVED', baseline_mark_id: P1 },
    ]);
  });

  it('schema absent: no repaired lookup and nothing filtered beyond the baseline itself', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    seedPreopen();
    m.preopenSchema.mockResolvedValue(false);
    await upsert(payload(), 'open', ctxOpen);
    expect(count('FROM fc_preopen_actions')).toBe(0);
    expect(stored().map((x) => x.baseline_mark_id)).toEqual([null, P1, P2, P4]);
  });

  it('no baseline id: the open leg is unchanged (payload marks only, no pre-open read)', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    seedPreopen();
    await upsert(payload(), 'open', CTX);
    expect(stored()).toEqual([{ id: MA, status: 'NEW', baseline_mark_id: null }]);
    expect(count('fc_preopen_')).toBe(0);
    expect(m.preopenSchema).not.toHaveBeenCalled();
  });

  it('flag off: a CHECK_OUT never carries, even with a baseline id (byte-for-byte as before)', async () => {
    seedPreopen();
    await upsert(payload(), 'open', ctxOpen);
    expect(stored()).toEqual([{ id: MA, status: 'NEW', baseline_mark_id: null }]);
    expect(count('fc_preopen_')).toBe(0);
    expect(count(`m.status <> 'RESOLVED'`)).toBe(0);
    expect(m.preopenSchema).not.toHaveBeenCalled();
  });

  describe('kill switch: flag turned off mid-draft with carried pre-open marks', () => {
    const carried = () => [mark(MA), mark(carriedMarkId(CID, P1), { status: 'PRE_EXISTING', baselineMarkId: P1 })];
    const draftWithCarry = async () => {
      vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
      seedPreopen();
      await upsert(payload(), 'open', ctxOpen);
      expect(condOf(CID)?.baseline_condition_id).toBe(PRE);
      vi.stubEnv('PREOPEN_QC_ENABLED', '');
      m.calls.length = 0;
      m.preopenSchema.mockClear();
    };

    it('the next autosave (no baseline resolved, carried marks cited) keeps the stored baseline: no 400', async () => {
      await draftWithCarry();
      const dto = await upsert(payload(carried()), 'open', CTX);
      expect(dto.baselineConditionId).toBe(PRE);
      expect(stored()).toEqual([
        { id: MA, status: 'NEW', baseline_mark_id: null },
        { id: carriedMarkId(CID, P1), status: 'PRE_EXISTING', baseline_mark_id: P1 },
      ]);
      // Flag off: still no carry and no fc_preopen_* read.
      expect(count('fc_preopen_')).toBe(0);
      expect(m.preopenSchema).not.toHaveBeenCalled();
    });

    it('the stored baseline is still validated: a cited mark not in it is a 400', async () => {
      await draftWithCarry();
      const bad = [mark(MA), mark(MB, { status: 'PRE_EXISTING', baselineMarkId: MB })];
      expect(await err(upsert(payload(bad), 'open', CTX))).toMatchObject({ code: 'INVALID' });
    });

    it('nothing cited: the row behaves as before (baseline cleared)', async () => {
      await draftWithCarry();
      const dto = await upsert(payload(), 'open', CTX);
      expect(dto.baselineConditionId).toBeNull();
    });

    it('a CHECK_IN leg never falls back to a stored baseline', async () => {
      await draftWithCarry();
      const ctxIn = { ...CTX, sectionCondition: { role: 'CHECK_IN', vehicle: 'PRIMARY' } as const };
      expect(await err(upsert(payload(carried()), 'open', ctxIn))).toMatchObject({ code: 'INVALID' });
    });
  });

  it.each([
    ['pre-open flag off', ''],
    ['pre-open flag on', 'true'],
  ])('a check-out that names a section to carry (customer car out) adds its check-in’s marks as PRE_EXISTING, %s; no pre-open read', async (_label, flag) => {
    vi.stubEnv('PREOPEN_QC_ENABLED', flag);
    const IN = '66666666-6666-4666-8666-666666666666';
    m.conds.set(IN, { id: IN, voucher_id: 7, section_key: 'cust-in', role: 'CHECK_IN', vehicle_number: 'SNB4821K', locked_at: '2026-11-02T00:00:00Z' });
    bm(P1, IN);
    bm(P2, IN, { severity: 'MINOR' });
    bm(P3, IN, { status: 'RESOLVED' });
    m.repaired = [P2];
    const ctxOut = { ...CTX, sectionCondition: { role: 'CHECK_OUT', vehicle: 'PRIMARY', carryFrom: 'cust-in' } as const, baselineConditionId: IN };
    await upsert(payload(), 'cust-out', ctxOut);
    expect(stored()).toEqual([
      { id: MA, status: 'NEW', baseline_mark_id: null },
      { id: carriedMarkId(CID, P1), status: 'PRE_EXISTING', baseline_mark_id: P1 },
      { id: carriedMarkId(CID, P2), status: 'PRE_EXISTING', baseline_mark_id: P2 },
    ]);
    expect(count('fc_preopen_')).toBe(0);
    expect(m.preopenSchema).not.toHaveBeenCalled();
  });

  it('the close leg (baselineFrom open) carries the open leg\'s PRE_EXISTING marks as PRE_EXISTING; no pre-open read', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    const [O1, O2] = [carriedMarkId(OPEN, P1), MB];
    m.conds.set(OPEN, { id: OPEN, voucher_id: 7, section_key: 'open', role: 'CHECK_OUT', vehicle_number: 'SNB4821K', locked_at: '2026-11-02T00:00:00Z', baseline_condition_id: PRE });
    bm(O1, OPEN, { status: 'PRE_EXISTING', baseline_mark_id: P1 });
    bm(O2, OPEN, { status: 'NEW', damage_type: 'SCRATCH' });
    const ctxClose = { ...CTX, sectionCondition: { role: 'CHECK_IN', vehicle: 'PRIMARY', baselineFrom: 'open' } as const, baselineConditionId: OPEN };
    await upsert(payload([]), 'close', ctxClose);
    expect(stored()).toEqual([
      { id: carriedMarkId(CID, O1), status: 'PRE_EXISTING', baseline_mark_id: O1 },
      { id: carriedMarkId(CID, O2), status: 'PRE_EXISTING', baseline_mark_id: O2 },
    ]);
    expect(count('fc_preopen_')).toBe(0);
  });
});
