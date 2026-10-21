import { describe, it, expect, vi, beforeEach } from 'vitest';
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
  failOn: null as { frag: string; error: unknown } | null,
  voucher: null as R | null,
  conds: new Map<string, R>(),
  marks: new Map<string, R>(),
  photos: new Map<string, R>(),
}));

const dup = () => Object.assign(new Error('Violation of PRIMARY KEY constraint'), { number: 2627 });
const kept = (i: Inputs) => Object.entries(i).filter(([k]) => /^k\d+$/.test(k)).map(([, v]) => String(v));
const condOf = (id: unknown) => m.conds.get(String(id));
const marksOf = (cid: unknown) => [...m.marks.values()].filter((x) => x.condition_id === cid);

function respond(q: string, i: Inputs): { recordset: R[]; rowsAffected: number[] } {
  const out = (recordset: R[] = [], n = 1) => ({ recordset, rowsAffected: [n] });
  if (q.includes('FROM fc_vehicle_voucher_forms')) return out(m.voucher && m.voucher.id === i.voucher_id || m.voucher?.id === i.id ? [m.voucher!] : []);
  if (q.includes('SELECT id, locked_at FROM fc_vehicle_conditions WITH')) {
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
  if (q.includes('SELECT id FROM fc_vehicle_condition_marks WHERE id')) {
    return out(m.marks.get(String(i.id))?.condition_id === i.condition_id ? [{ id: i.id }] : []);
  }
  if (q.includes('COUNT(*) AS n FROM fc_vehicle_condition_photos')) {
    return out([{ n: [...m.photos.values()].filter((p) => p.condition_id === i.condition_id).length }]);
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
  if (q.includes('c.section_key = @section_key AND c.locked_at IS NOT NULL')) {
    return out([...m.conds.values()].filter((c) => c.voucher_id === i.voucher_id && c.section_key === i.section_key && c.locked_at != null));
  }
  if (q.includes('FROM fc_vehicle_conditions c WHERE c.voucher_id')) return out([...m.conds.values()].filter((c) => c.voucher_id === i.voucher_id));
  if (q.includes('FROM fc_vehicle_conditions c WHERE c.id')) return out(condOf(i.id) ? [condOf(i.id)!] : []);
  if (q.includes('IF OBJECT_ID')) {
    const c = [...m.conds.values()].find((x) => x.voucher_id === i.voucher_id && x.section_key === i.section_key && x.locked_at == null);
    if (c) c.locked_at = '2026-10-21T10:00:00.000Z';
    return out([], c ? 1 : 0);
  }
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

import { sql } from '@/lib/db';
import {
  ConditionError, conditionSpecFor, findBaseline, getConditionsForVoucher, getConditionsForVoucherStaff,
  linkConditionPhoto, lockSection, parseSectionLocks, upsertCondition, type LinkPhotoInput,
} from './store';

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
  m.voucher = { id: 7, status: 'DRAFT', created_by_mobile_user: 'u1', section_locks: null };
  m.conds.clear();
  m.marks.clear();
  m.photos.clear();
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

  it('maps deadlock 1205 / lock timeout 1222 to BUSY 409 and rolls back', async () => {
    m.failOn = { frag: 'fc_vehicle_voucher_forms WITH (UPDLOCK', error: Object.assign(new Error('deadlock'), { number: 1205 }) };
    expect(await err(upsert())).toMatchObject({ code: 'BUSY', status: 409 });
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
    expect(v).toBe(0);
    expect(c).toBe(1);
    expect(m.calls[c].sql).toContain('WHERE voucher_id = @voucher_id AND section_key = @section_key');
    for (const i of [v, c]) expect(m.calls[i].sql).toContain('SET LOCK_TIMEOUT');
    expect(m.calls.every((x) => x.tag === 'tx')).toBe(true);
    expect(m.commit).toHaveBeenCalledTimes(1);
  });

  it('inserts the condition with server-side identity and a normalised plate, returns the DTO', async () => {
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
});

describe('linkConditionPhoto', () => {
  const photo = (extra: Partial<LinkPhotoInput> = {}): LinkPhotoInput => ({
    photoId: 'ph-1', conditionId: CID, markId: MA, kind: 'MARK', angle: null, url: '/uploads/s.jpg',
    originalUrl: '/uploads/o.jpg', takenAt: null, gpsLat: null, gpsLng: null, mobileUserId: 'u1', ...extra,
  });
  beforeEach(async () => { await upsert(); m.calls = []; });

  it('locks voucher before condition, inserts once and replays as a no-op', async () => {
    expect(await linkConditionPhoto(photo())).toEqual({ created: true });
    expect(callIdx('fc_vehicle_voucher_forms WITH (UPDLOCK')).toBeLessThan(callIdx('fc_vehicle_conditions WITH (UPDLOCK'));
    expect(await linkConditionPhoto(photo())).toEqual({ created: false });
    expect(count('INSERT INTO fc_vehicle_condition_photos')).toBe(1);
  });

  it('a replay stays a no-op after the section locked; a new photo is SECTION_LOCKED', async () => {
    await linkConditionPhoto(photo());
    m.conds.get(CID)!.locked_at = '2026-10-21T03:00:00Z';
    expect(await linkConditionPhoto(photo())).toEqual({ created: false });
    expect(await err(linkConditionPhoto(photo({ photoId: 'ph-2' })))).toMatchObject({ code: 'SECTION_LOCKED' });
  });

  it('ID_CONFLICT when the photo id is linked to another condition', async () => {
    m.photos.set('ph-1', { id: 'ph-1', condition_id: OTHER });
    expect(await err(linkConditionPhoto(photo()))).toMatchObject({ code: 'ID_CONFLICT' });
  });

  it(`enforces MAX_PHOTOS (${LIMITS.MAX_PHOTOS})`, async () => {
    for (let n = 0; n < LIMITS.MAX_PHOTOS; n++) m.photos.set(`x${n}`, { id: `x${n}`, condition_id: CID });
    expect(await err(linkConditionPhoto(photo()))).toMatchObject({ code: 'LIMIT', status: 409 });
  });

  it('404 for a foreign owner, unknown condition or a mark of another condition; 400 for a non-upload URL', async () => {
    expect(await err(linkConditionPhoto(photo({ mobileUserId: 'intruder' })))).toMatchObject({ code: 'NOT_FOUND' });
    expect(await err(linkConditionPhoto(photo({ conditionId: OTHER })))).toMatchObject({ code: 'NOT_FOUND' });
    expect(await err(linkConditionPhoto(photo({ markId: MB })))).toMatchObject({ code: 'NOT_FOUND' });
    expect(await err(linkConditionPhoto(photo({ url: 'javascript:alert(1)' })))).toMatchObject({ code: 'INVALID', status: 400 });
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
