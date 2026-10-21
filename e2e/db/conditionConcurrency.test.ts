// Real-database suite for vehicle condition (plan Task 5.2, spec §7): lock vs
// PATCH races, offline-replay duplicates, baseline lookup, mark deletion with
// photos, busy-never-500. Runs only with RUN_DB_TESTS=1:
//   RUN_DB_TESTS=1 node_modules/.bin/vitest run -c vitest.db.config.ts e2e/db/condition
// against the dev DB (shared with UAT). Everything is created through the real
// mobile routes as an `e2e-cond-<run>-` mobile user and purged in afterAll.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { getPool, getReadPool } from '../../src/lib/db';
import {
  assertDevDatabase, CONDITION_UPLOADS_ROOT, condRunPrefix, countConditionRows, createMobileUser, freePlate, newRunId,
  purgeConditionRows, type FxMobileUser,
} from './conditionFixtures';
import {
  conditionBody, conditionRows, createVoucher, getConditions, mark, markIds, patchVoucher, photoRows, putCondition,
  signSlot, uploadConditionPhoto, uploadSignature, voucherRow, type Res,
} from './conditionApi';

const RUN = process.env.RUN_DB_TESTS === '1';
const run = newRunId();
let ccr: FxMobileUser;

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const after = <T>(ms: number, fn: () => Promise<T>) => (ms > 0 ? delay(ms).then(fn) : fn());
/** 5xx is only ever the retryable 503 BUSY (lock timeout / deadlock victim) — never a 500. */
const never500 = (...rs: Res[]) => {
  for (const r of rs) if (r.status >= 500) expect(r, 'only 503 BUSY may be a 5xx').toMatchObject({ status: 503, body: { code: 'BUSY' } });
};

type SectionView = { sectionKey: string; baseline: { id: string; marks: { id: string }[] } | null; compare: Record<string, unknown> | null };
const section = (r: Res, key: string) => (r.body.data as { sections: SectionView[] }).sections.find((s) => s.sectionKey === key)!;

describe.skipIf(!RUN)('vehicle condition — real-DB concurrency & replay', () => {
  beforeAll(async () => {
    assertDevDatabase();
    process.env.VEHICLE_CONDITION_ENABLED = '1';
    process.env.UPLOADS_ROOT = CONDITION_UPLOADS_ROOT;
    delete process.env.SHAREPOINT_ENABLED;
    ccr = await createMobileUser(run);
  });

  afterAll(async () => {
    await delay(1_500); // audit rows are written fire-and-forget after commit
    const left = await purgeConditionRows(condRunPrefix(run));
    expect(Object.values(left).every((n) => n === 0)).toBe(true);
    expect(await countConditionRows(condRunPrefix(run))).toEqual(left);
    await Promise.all([(await getPool()).close(), (await getReadPool()).close()]).catch(() => {});
  });

  it('a) sign completing the open leg vs a PATCH changing it → PATCH lands before (then locked) or is dropped / 409; never a changed locked value', async () => {
    const orders = new Set<string>();
    for (const [mode, patchDelay, signDelay] of [
      ['autosave', 0, 0], ['strict', 0, 0], ['autosave', 30, 0], ['strict', 30, 0], ['autosave', 0, 30], ['strict', 0, 30],
    ] as const) {
      const id = await createVoucher(ccr.token, await freePlate(), { 'open.hirer': 'Original', 'open.mileageOut': 1000 });
      const sig = await uploadSignature(ccr.token);
      const [patch, signed] = await Promise.all([
        after(patchDelay, () => patchVoucher(ccr.token, id, { 'open.hirer': 'Changed', 'open.mileageOut': 1000, 'close.mileageIn': 1200 }, mode)),
        after(signDelay, () => signSlot(ccr.token, id, 'open-hirer', sig)),
      ]);
      never500(patch, signed);
      expect(signed.status).toBe(200);
      const row = await voucherRow(id);
      expect(Object.keys(row.locks)).toContain('open');
      const dropped = (patch.body.data as { droppedSections?: string[] } | undefined)?.droppedSections ?? [];
      const landedBefore = patch.status === 200 && !dropped.includes('open');
      orders.add(landedBefore ? 'patch-first' : patch.status === 409 ? 'sign-first:409' : 'sign-first:dropped');
      if (landedBefore) {
        expect(row.formData['open.hirer']).toBe('Changed');
      } else {
        expect(row.formData['open.hirer']).toBe('Original');
        if (patch.status === 409) expect(patch.body.code).toBe('SECTION_LOCKED');
        else expect(patch.status === 200 && mode === 'autosave').toBe(true);
      }
      // After the lock the leg is immutable in both modes.
      const late = await patchVoucher(ccr.token, id, { 'open.hirer': 'Too late' }, 'strict');
      expect(late).toMatchObject({ status: 409, body: { code: 'SECTION_LOCKED' } });
      const lateAuto = await patchVoucher(ccr.token, id, { 'open.hirer': 'Too late', 'close.mileageIn': 1300 });
      expect(lateAuto.status).toBe(200);
      const final = await voucherRow(id);
      expect(final.formData['open.hirer']).toBe(row.formData['open.hirer']);
      expect(final.formData['close.mileageIn']).toBe(1300);
    }
    console.info('[5.2a] orders observed:', [...orders].join(', '));
  });

  it('b) condition PUT ×5 in parallel, same payload → one row, marks not duplicated', async () => {
    const id = await createVoucher(ccr.token, await freePlate());
    const cid = randomUUID();
    const body = conditionBody(cid, [mark(), mark({ view: 'FRONT', severity: 'MAJOR', damageType: 'DENT' }), mark({ view: 'REAR', x: 0.7 })]);
    const outs = await Promise.all(Array.from({ length: 5 }, () => putCondition(ccr.token, id, 'open', body)));
    never500(...outs);
    expect(outs.map((o) => o.status)).toEqual([200, 200, 200, 200, 200]);
    const rows = await conditionRows(id, 'open');
    expect(rows.map((r) => r.id)).toEqual([cid]);
    expect(await markIds(cid)).toEqual(body.marks.map((m) => m.id).sort());
  });

  it('c) condition photo upload replayed ×3 (parallel) + once more → one photo row, same url', async () => {
    const id = await createVoucher(ccr.token, await freePlate());
    const cid = randomUUID();
    const major = mark({ severity: 'MAJOR', damageType: 'CRACK' });
    expect((await putCondition(ccr.token, id, 'open', conditionBody(cid, [major]))).status).toBe(200);
    const photoId = randomUUID();
    const outs = await Promise.all([0, 1, 2].map(() => uploadConditionPhoto(ccr.token, cid, photoId, major.id)));
    never500(...outs);
    for (const o of outs) expect([200, 201]).toContain(o.status);
    const again = await uploadConditionPhoto(ccr.token, cid, photoId, major.id);
    expect(again.status).toBe(200);
    const urls = new Set([...outs, again].map((o) => o.body.data));
    expect(urls.size).toBe(1);
    const rows = await photoRows(cid);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: photoId, mark_id: major.id, url: [...urls][0] });
  });

  it('d) offline sign replay (same clientSignatureId ×3, the leg-completing sign) → one signature, all 200', async () => {
    const id = await createVoucher(ccr.token, await freePlate());
    const sig = await uploadSignature(ccr.token);
    const clientSignatureId = randomUUID();
    const outs = await Promise.all([0, 1, 2].map(() => signSlot(ccr.token, id, 'open-hirer', sig, clientSignatureId)));
    never500(...outs);
    expect(outs.map((o) => o.status)).toEqual([200, 200, 200]);
    const replay = await signSlot(ccr.token, id, 'open-hirer', sig, clientSignatureId); // after the leg locked
    expect(replay.status).toBe(200);
    const row = await voucherRow(id);
    expect(row.signatures.filter((s) => s.slotKey === 'open-hirer')).toHaveLength(1);
    expect(row.signatures[0].clientSignatureId).toBe(clientSignatureId);
    expect(Object.keys(row.locks)).toEqual(['open']);
    // A NEW sign of the locked slot (different id) is refused.
    expect(await signSlot(ccr.token, id, 'open-hirer', sig, randomUUID())).toMatchObject({ status: 409, body: { code: 'SECTION_LOCKED' } });
  });

  it('e) baseline: locked check-out of a plate → check-in of the same plate sees its marks as pre-existing; another plate does not', async () => {
    const plate = await freePlate();
    const other = await freePlate();
    const a = await createVoucher(ccr.token, plate);
    const openId = randomUUID();
    const marks = [mark({ view: 'LEFT' }), mark({ view: 'FRONT', severity: 'MAJOR', damageType: 'DENT', x: 0.2 })];
    expect((await putCondition(ccr.token, a, 'open', conditionBody(openId, marks, { fuelEighths: 8 }))).status).toBe(200);
    // Not locked yet → no baseline anywhere.
    const b = await createVoucher(ccr.token, plate);
    expect(section(await getConditions(ccr.token, b), 'close').baseline).toBeNull();
    expect((await signSlot(ccr.token, a, 'open-hirer', await uploadSignature(ccr.token))).status).toBe(200);
    expect((await conditionRows(a, 'open'))[0].locked_at).not.toBeNull();

    const bClose = section(await getConditions(ccr.token, b), 'close');
    expect(bClose.baseline?.id).toBe(openId);
    expect(bClose.baseline?.marks.map((m) => m.id).sort()).toEqual(marks.map((m) => m.id).sort());
    expect(section(await getConditions(ccr.token, b), 'open').baseline).toBeNull(); // CHECK_OUT never has one
    expect(section(await getConditions(ccr.token, a), 'close').baseline?.id).toBe(openId); // same-voucher leg

    // Check-in: one baseline mark still there, one repaired, one new; fuel 8 → 5.
    const closeId = randomUUID();
    const put = await putCondition(ccr.token, b, 'close', conditionBody(closeId, [
      mark({ ...marks[0], id: randomUUID(), status: 'PRE_EXISTING', baselineMarkId: marks[0].id }),
      mark({ ...marks[1], id: randomUUID(), status: 'RESOLVED', baselineMarkId: marks[1].id }),
      mark({ view: 'REAR', damageType: 'CHIP' }),
    ], { fuelEighths: 5, odometerKm: 12_250 }));
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    // Manual voucher (no job) → cross-voucher baseline is marks-only, so readings deltas stay hidden.
    expect((put.body.data as { compare: Record<string, unknown> }).compare).toMatchObject({
      newMarks: { minor: 1, major: 0 }, fuelShortfallEighths: null, kmDriven: null,
    });
    expect(bClose.baseline).toMatchObject({ odometerKm: null, fuelEighths: null, batteryPct: null });
    expect(bClose.baseline?.marks.map((m) => (m as { note?: string }).note ?? '')).toEqual(marks.map(() => ''));

    const c = await createVoucher(ccr.token, other);
    expect(section(await getConditions(ccr.token, c), 'close').baseline).toBeNull();
    // Citing another plate's baseline mark is refused.
    const cite = await putCondition(ccr.token, c, 'close', conditionBody(randomUUID(), [
      mark({ status: 'PRE_EXISTING', baselineMarkId: marks[0].id }),
    ]));
    expect(cite.status).toBe(400);
  });

  it('e2) a check-in autosaved (empty) before the check-out locked inherits its marks at lock time; ids round-trip', async () => {
    const id = await createVoucher(ccr.token, await freePlate());
    const closeId = randomUUID();
    expect((await putCondition(ccr.token, id, 'close', conditionBody(closeId, [], { odometerKm: null, energy: null, fuelEighths: null }))).status).toBe(200);
    const openMarks = [mark({ view: 'LEFT' }), mark({ view: 'FRONT', severity: 'MAJOR', damageType: 'DENT' }), mark({ view: 'TOP', status: 'NEW' })];
    expect((await putCondition(ccr.token, id, 'open', conditionBody(randomUUID(), openMarks))).status).toBe(200);
    expect((await signSlot(ccr.token, id, 'open-hirer', await uploadSignature(ccr.token))).status).toBe(200);

    type M = { id: string; status: string; baselineMarkId: string | null; view: string; x: number; y: number; damageType: string; severity: string; note: string };
    const close = (await getConditions(ccr.token, id)).body.data as { sections: { sectionKey: string; condition: { marks: M[]; baselineConditionId: string | null } | null }[] };
    const carried = close.sections.find((x) => x.sectionKey === 'close')!.condition!;
    expect(carried.marks.map((m) => m.baselineMarkId).sort()).toEqual(openMarks.map((m) => m.id).sort());
    expect(carried.marks.every((m) => m.status === 'PRE_EXISTING')).toBe(true);
    // The editor sends them back as-is (uuid v4 ids, baseline links) — accepted.
    const back = carried.marks.map(({ id: mid, view, x, y, damageType, severity, note, status, baselineMarkId }) =>
      ({ id: mid, view, x, y, damageType, severity, note, status, baselineMarkId })) as Parameters<typeof conditionBody>[1];
    back[0] = { ...back[0], status: 'RESOLVED' };
    const res = await putCondition(ccr.token, id, 'close', conditionBody(closeId, back));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((res.body.data as { compare: Record<string, unknown> }).compare).toMatchObject({ newMarks: { minor: 0, major: 0 } });
  });

  it('e3) a stale check-in card saving AFTER the check-out locked (marks: []) still carries the check-out damage', async () => {
    const id = await createVoucher(ccr.token, await freePlate());
    const openMarks = [mark({ view: 'LEFT' }), mark({ view: 'REAR', severity: 'MAJOR', damageType: 'CRACK' })];
    expect((await putCondition(ccr.token, id, 'open', conditionBody(randomUUID(), openMarks))).status).toBe(200);
    expect((await signSlot(ccr.token, id, 'open-hirer', await uploadSignature(ccr.token))).status).toBe(200);
    const closeId = randomUUID();
    const first = await putCondition(ccr.token, id, 'close', conditionBody(closeId, []));
    expect(first.status).toBe(200);
    const ids = (r: typeof first) => ((r.body.data as { condition: { marks: { id: string; baselineMarkId: string | null }[] } })
      .condition.marks.map((m) => `${m.id}<-${m.baselineMarkId}`).sort());
    expect(ids(first)).toHaveLength(2);
    const again = await putCondition(ccr.token, id, 'close', conditionBody(closeId, [], { odometerKm: 12_100 }));
    expect(ids(again)).toEqual(ids(first)); // same rows, no id churn
    expect(await markIds(closeId)).toHaveLength(2);
  });

  it('f) deleting a mark that has photos (FK NO ACTION path) succeeds and drops its photo rows', async () => {
    const id = await createVoucher(ccr.token, await freePlate());
    const cid = randomUUID();
    const m1 = mark({ severity: 'MAJOR', damageType: 'DENT' });
    const m2 = mark({ view: 'RIGHT' });
    expect((await putCondition(ccr.token, id, 'open', conditionBody(cid, [m1, m2]))).status).toBe(200);
    const p1 = randomUUID();
    const pw = randomUUID();
    expect((await uploadConditionPhoto(ccr.token, cid, p1, m1.id)).status).toBe(201);
    expect((await uploadConditionPhoto(ccr.token, cid, pw)).status).toBe(201); // walkaround, no mark
    const res = await putCondition(ccr.token, id, 'open', conditionBody(cid, [m2]));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await markIds(cid)).toEqual([m2.id]);
    expect((await photoRows(cid)).map((p) => p.id)).toEqual([pw]);
  });

  it('g) 8 vouchers × (condition PUT + PATCH + leg-completing sign) in parallel → 2xx or 503 BUSY, never 500', async () => {
    const fx = [];
    for (let i = 0; i < 8; i += 1) {
      fx.push({ id: await createVoucher(ccr.token, await freePlate()), sig: await uploadSignature(ccr.token), cid: randomUUID() });
    }
    const t0 = Date.now();
    const outs = await Promise.all(fx.flatMap((f) => [
      putCondition(ccr.token, f.id, 'open', conditionBody(f.cid, [mark(), mark({ view: 'TOP' })])),
      patchVoucher(ccr.token, f.id, { 'open.hirer': 'Parallel', 'close.mileageIn': 5 }),
      signSlot(ccr.token, f.id, 'open-hirer', f.sig),
    ]));
    const statuses = outs.map((o) => o.status);
    const bad = outs.filter((o) => o.status >= 500 && !(o.status === 503 && o.body.code === 'BUSY'));
    expect(bad, JSON.stringify(bad)).toEqual([]);
    // A PUT that lost to its voucher's sign is the only legitimate 409 (SECTION_LOCKED).
    for (const o of outs) if (o.status === 409) expect(o.body.code).toBe('SECTION_LOCKED');
    for (const s of statuses) expect([200, 409, 503]).toContain(s);
    console.info(`[5.2g] ${statuses.filter((s) => s === 200).length}/24 ok, ${statuses.filter((s) => s === 409).length} locked, ${statuses.filter((s) => s === 503).length} busy, ${Date.now() - t0} ms`);
  });
});
