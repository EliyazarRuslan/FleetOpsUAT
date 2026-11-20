// Photo linking (Task 2.1). Same global lock order as upsertCondition:
// voucher row → condition row → photos. Idempotent by photo id (= the
// client's clientPhotoId), so an offline replay of an already-linked photo is
// a no-op even after the section locked or the voucher was signed.
import { getPool, getReadPool, sql } from '@/lib/db';
import { isWalkaroundAngle } from '@/lib/damageBilling/walkaround';
import { walkaroundSetEnabled } from '@/lib/preopen/walkaroundFlag';
import { photoBudget, type PhotoBudget } from '@/lib/vehicleCondition/schemas';
import type { PhotoKind } from '@/lib/vehicleCondition/types';
import { rows } from '@/server/vendorPortal/sqlRows';
import { ConditionError, MSG } from './errors';
import { hasVehicleConditionSchema } from './schema';
import { LOCK_PREFIX, inConditionTransaction, isUniqueViolation, txExec, type Exec } from './txn';
import { callerIdOf, callerMayUseVoucher, VOUCHER_ACCESS_COLUMNS, type VoucherAccessRow, type VoucherCallerRef } from './voucherAccess';

/** Same stored-XSS guard as the voucher store. */
const UPLOAD_PATH = /^\/(api\/)?uploads\//;

export interface LinkPhotoInput {
  photoId: string;
  conditionId: string;
  markId: string | null;
  kind: PhotoKind;
  angle: string | null;
  url: string;
  originalUrl: string | null;
  takenAt: string | null;
  gpsLat: number | null;
  gpsLng: number | null;
}

/**
 * Who links: a mobile user (the condition's voucher must be theirs, else 404)
 * or staff (no ownership check — the staff route's RBAC gate is the guard).
 */
export type PhotoAccess = { kind: 'MOBILE'; caller: VoucherCallerRef } | { kind: 'STAFF' };

export interface LinkPhotoResult {
  /** false = the photo id was already linked to this condition (replay or retake). */
  created: boolean;
  /** true = a walk-around retake replaced the stored image of an existing id. */
  replaced?: boolean;
}

/**
 * The walk-around set (damage billing spec 2026-10-26 §4, pre-open QC spec
 * 2026-11-02 §3): one photo per angle, a retake replaces it. Both flags off →
 * WALKAROUND photos behave exactly as before.
 */
const walkaroundSet = (input: Pick<LinkPhotoInput, 'kind'>): boolean =>
  input.kind === 'WALKAROUND' && walkaroundSetEnabled();

function assertWalkaroundShape(input: LinkPhotoInput): void {
  if (!walkaroundSet(input)) return;
  if (!isWalkaroundAngle(input.angle) || input.markId) throw new ConditionError('INVALID', MSG.badAngle);
}

/**
 * Link a stored photo on the caller's transaction. Statements here carry a
 * statement-scoped LOCK_PREFIX because the caller's tx may not have set one.
 */
export async function linkPhoto(tx: sql.Transaction, input: LinkPhotoInput, access: PhotoAccess): Promise<LinkPhotoResult> {
  if (access.kind === 'MOBILE' && !callerIdOf(access.caller)) throw new ConditionError('INVALID', MSG.owner);
  if (!UPLOAD_PATH.test(input.url) || (input.originalUrl !== null && !UPLOAD_PATH.test(input.originalUrl))) {
    throw new ConditionError('INVALID', MSG.badUrl);
  }
  assertWalkaroundShape(input);
  const exec = txExec(tx);
  const voucherId = await conditionVoucherId(exec, input.conditionId, access);
  const voucherStatus = await lockVoucher(exec, voucherId, access.kind === 'MOBILE' ? access.caller : null);
  const locked = await lockCondition(exec, input.conditionId, voucherId);

  const prior = rows(await exec().input('id', sql.NVarChar(100), input.photoId).query(
    `SELECT condition_id FROM fc_vehicle_condition_photos WHERE id = @id`,
  ))[0];
  const open = voucherStatus === 'DRAFT' && !locked;
  if (prior) {
    if (String(prior.condition_id) !== input.conditionId) throw new ConditionError('ID_CONFLICT', MSG.idConflict);
    // A retake of a walk-around angle replaces the image while the leg is open;
    // anything else (and any replay after the lock) is a no-op.
    if (!walkaroundSet(input) || !open) return { created: false };
    await replacePhoto(exec, input);
    return { created: false, replaced: true };
  }
  if (voucherStatus !== 'DRAFT') throw new ConditionError('NOT_DRAFT', MSG.notDraft);
  if (locked) throw new ConditionError('SECTION_LOCKED', MSG.locked);
  if (input.markId) await assertMarkOnCondition(exec, input.markId, input.conditionId);
  if (walkaroundSet(input)) await dropOtherShotsOfAngle(exec, input);
  await assertRoomForPhoto(exec, input.conditionId, photoBudget(input.kind, walkaroundSetEnabled()));
  await insertPhoto(exec, input);
  return { created: true };
}

async function linkInOwnTx(input: LinkPhotoInput, access: PhotoAccess): Promise<LinkPhotoResult> {
  if (!(await hasVehicleConditionSchema(await getPool()))) throw new ConditionError('SCHEMA', MSG.schema);
  return inConditionTransaction((tx) => linkPhoto(tx, input, access), 'link-photo');
}

/** Mobile: link in its own write tx; the caller must have the condition's voucher (voucherAccess.ts). */
export function linkConditionPhoto(caller: VoucherCallerRef, input: LinkPhotoInput): Promise<LinkPhotoResult> {
  return linkInOwnTx(input, { kind: 'MOBILE', caller });
}

/** Staff: link WITHOUT an ownership check — call only behind a staff RBAC gate. */
export function linkConditionPhotoAsStaff(input: LinkPhotoInput): Promise<LinkPhotoResult> {
  return linkInOwnTx(input, { kind: 'STAFF' });
}

/** Unlocked PK read to learn which voucher to lock first (re-verified under the condition lock). */
async function conditionVoucherId(exec: Exec, conditionId: string, access: PhotoAccess): Promise<number> {
  const r = rows(await exec().input('id', sql.NVarChar(100), conditionId).query(
    `SELECT voucher_id FROM fc_vehicle_conditions WHERE id = @id`,
  ))[0];
  // Mobile: no such row yet — the condition's first autosave is still on its
  // way (see getConditionPhotoContext). Staff never races an autosave: 404.
  if (!r) throw access.kind === 'MOBILE' ? new ConditionError('PENDING', MSG.pending) : new ConditionError('NOT_FOUND', MSG.notFound);
  return Number(r.voucher_id);
}

async function lockVoucher(exec: Exec, voucherId: number, caller: VoucherCallerRef | null): Promise<string> {
  const v = rows(await exec().input('voucher_id', sql.Int, voucherId).query(
    `${LOCK_PREFIX}
     SELECT status, ${VOUCHER_ACCESS_COLUMNS} FROM fc_vehicle_voucher_forms WITH (UPDLOCK, HOLDLOCK)
     WHERE id = @voucher_id`,
  ))[0];
  if (!v) throw new ConditionError('NOT_FOUND', MSG.notFound);
  if (caller !== null && !(await callerMayUseVoucher(exec, v as unknown as VoucherAccessRow, caller))) {
    throw new ConditionError('NOT_FOUND', MSG.notFound);
  }
  return String(v.status);
}

async function lockCondition(exec: Exec, conditionId: string, voucherId: number): Promise<boolean> {
  const c = rows(await exec().input('id', sql.NVarChar(100), conditionId).query(
    `${LOCK_PREFIX}
     SELECT voucher_id, locked_at FROM fc_vehicle_conditions WITH (UPDLOCK, HOLDLOCK) WHERE id = @id`,
  ))[0];
  if (!c || Number(c.voucher_id) !== voucherId) throw new ConditionError('NOT_FOUND', MSG.notFound);
  return c.locked_at != null;
}

/**
 * The mark is on this (already ownership-checked) condition. An unknown mark
 * id = the mark was just drawn and the condition autosave carrying it has
 * not landed yet (the photo uploads the moment it is picked) — PENDING (503,
 * the phone retries). A mark of ANOTHER condition never will be → 404.
 */
async function assertMarkOnCondition(exec: Exec, markId: string, conditionId: string): Promise<void> {
  const r = rows(await exec()
    .input('id', sql.NVarChar(100), markId)
    .query(`SELECT condition_id FROM fc_vehicle_condition_marks WHERE id = @id`))[0];
  if (!r) throw new ConditionError('PENDING', MSG.pending);
  if (String(r.condition_id) !== conditionId) throw new ConditionError('NOT_FOUND', MSG.notFound);
}

const BUDGET_FILTER: Readonly<Record<PhotoBudget['scope'], string>> = {
  ALL: '',
  WALKAROUND: ` AND kind = 'WALKAROUND'`,
  NOT_WALKAROUND: ` AND kind <> 'WALKAROUND'`,
};

/** The condition row lock serialises inserts per condition, so a plain count is exact. */
async function assertRoomForPhoto(exec: Exec, conditionId: string, budget: PhotoBudget): Promise<void> {
  const r = rows(await exec().input('condition_id', sql.NVarChar(100), conditionId).query(
    `SELECT COUNT(*) AS n FROM fc_vehicle_condition_photos WHERE condition_id = @condition_id${BUDGET_FILTER[budget.scope]}`,
  ))[0];
  if (Number(r?.n ?? 0) + 1 > budget.max) {
    throw new ConditionError('LIMIT', `Too many photos (max ${budget.max})`);
  }
}

/**
 * One photo per walk-around angle: a shot of the same angle under another id
 * (a second phone, a cleared queue) is superseded by this one. Photo rows have
 * no dependants, and the leg is open (checked by the caller under its locks).
 */
async function dropOtherShotsOfAngle(exec: Exec, p: LinkPhotoInput): Promise<void> {
  await exec()
    .input('condition_id', sql.NVarChar(100), p.conditionId)
    .input('angle', sql.NVarChar(30), p.angle)
    .input('id', sql.NVarChar(100), p.photoId)
    .query(`DELETE FROM fc_vehicle_condition_photos
      WHERE condition_id = @condition_id AND kind = 'WALKAROUND' AND angle = @angle AND id <> @id`);
}

/** A walk-around retake: the same id now points at the new stamped image. */
async function replacePhoto(exec: Exec, p: LinkPhotoInput): Promise<void> {
  await exec()
    .input('id', sql.NVarChar(100), p.photoId)
    .input('condition_id', sql.NVarChar(100), p.conditionId)
    .input('angle', sql.NVarChar(30), p.angle)
    .input('url', sql.NVarChar(500), p.url)
    .input('original_url', sql.NVarChar(500), p.originalUrl)
    .input('taken_at', sql.DateTime2, p.takenAt ? new Date(p.takenAt) : null)
    .input('gps_lat', sql.Decimal(9, 6), p.gpsLat)
    .input('gps_lng', sql.Decimal(9, 6), p.gpsLng)
    .query(`UPDATE fc_vehicle_condition_photos
      SET angle = @angle, url = @url, original_url = @original_url, taken_at = @taken_at,
          gps_lat = @gps_lat, gps_lng = @gps_lng
      WHERE id = @id AND condition_id = @condition_id AND kind = 'WALKAROUND'`);
}

async function insertPhoto(exec: Exec, p: LinkPhotoInput): Promise<void> {
  try {
    await exec()
      .input('id', sql.NVarChar(100), p.photoId)
      .input('condition_id', sql.NVarChar(100), p.conditionId)
      .input('mark_id', sql.NVarChar(100), p.markId)
      .input('kind', sql.VarChar(16), p.kind)
      .input('angle', sql.NVarChar(30), p.angle)
      .input('url', sql.NVarChar(500), p.url)
      .input('original_url', sql.NVarChar(500), p.originalUrl)
      .input('taken_at', sql.DateTime2, p.takenAt ? new Date(p.takenAt) : null)
      .input('gps_lat', sql.Decimal(9, 6), p.gpsLat)
      .input('gps_lng', sql.Decimal(9, 6), p.gpsLng)
      .query(`
        INSERT INTO fc_vehicle_condition_photos
          (id, condition_id, mark_id, kind, angle, url, original_url, taken_at, gps_lat, gps_lng)
        VALUES (@id, @condition_id, @mark_id, @kind, @angle, @url, @original_url, @taken_at, @gps_lat, @gps_lng)`);
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConditionError('ID_CONFLICT', MSG.idConflict);
    throw error;
  }
}

export interface ConditionPhotoContext {
  vehicleNumber: string;
  inspectorName: string | null;
  locked: boolean;
  voucherStatus: string;
  gps: { status: string; lat: number | null; lng: number | null; accuracyM: number | null };
  /** The photo id's existing link (an offline replay), or null. */
  existing: { conditionId: string; url: string; originalUrl: string | null } | null;
}

const numOrNull = (v: unknown): number | null => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * Upload pre-check (read pool, no locks — linkConditionPhoto re-verifies under
 * locks). 404 when the condition belongs to another CCR's voucher; PENDING
 * (503, retryable) when no condition has this id YET — a photo picked for a
 * freshly drawn mark races the condition's first autosave. Ids are client
 * UUID v4s, so "unknown" vs "someone else's" reveals nothing guessable.
 */
export async function getConditionPhotoContext(
  caller: VoucherCallerRef, conditionId: string, photoId: string,
): Promise<ConditionPhotoContext> {
  if (!callerIdOf(caller)) throw new ConditionError('INVALID', MSG.owner);
  const pool = await getReadPool();
  if (!(await hasVehicleConditionSchema(pool))) throw new ConditionError('SCHEMA', MSG.schema);
  const c = rows(await pool.request().input('id', sql.NVarChar(100), conditionId).query(
    `SELECT c.vehicle_number, c.inspector_name, c.locked_at, c.gps_status, c.gps_lat, c.gps_lng, c.gps_accuracy_m,
            v.status AS voucher_status, v.created_by_mobile_user, v.job_id
     FROM fc_vehicle_conditions c JOIN fc_vehicle_voucher_forms v ON v.id = c.voucher_id
     WHERE c.id = @id`,
  ))[0];
  if (!c) throw new ConditionError('PENDING', MSG.pending);
  if (!(await callerMayUseVoucher(() => pool.request(), c as unknown as VoucherAccessRow, caller))) throw new ConditionError('NOT_FOUND', MSG.notFound);
  const p = rows(await pool.request().input('id', sql.NVarChar(100), photoId).query(
    `SELECT condition_id, url, original_url FROM fc_vehicle_condition_photos WHERE id = @id`,
  ))[0];
  return {
    vehicleNumber: String(c.vehicle_number ?? ''),
    inspectorName: c.inspector_name == null ? null : String(c.inspector_name),
    locked: c.locked_at != null,
    voucherStatus: String(c.voucher_status),
    gps: {
      status: String(c.gps_status ?? ''),
      lat: numOrNull(c.gps_lat),
      lng: numOrNull(c.gps_lng),
      accuracyM: numOrNull(c.gps_accuracy_m),
    },
    existing: p
      ? { conditionId: String(p.condition_id), url: String(p.url), originalUrl: p.original_url == null ? null : String(p.original_url) }
      : null,
  };
}
