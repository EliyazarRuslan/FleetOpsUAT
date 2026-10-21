/**
 * Voucher writes that honour per-leg locks (spec 2026-10-21 §6.4, Task 1.7).
 *
 * Once the vehicle-condition migration has run (`hasVehicleConditionSchema`,
 * which includes the `section_locks` COL_LENGTH check), signing and form
 * saves run in one write-pool transaction that takes the voucher row with
 * (UPDLOCK, HOLDLOCK) first — the global lock order is voucher row →
 * condition row — so a sign and a stale PATCH serialise: the PATCH re-reads
 * the locks the sign just committed. Without the schema both functions behave
 * exactly as before the feature (plain read-modify-write / replace).
 *
 * Leg locks follow SCHEMA PRESENCE only, independently of
 * VEHICLE_CONDITION_ENABLED: once the migration has run, a signed leg is
 * immutable even with condition capture switched off — that is the bug fix
 * (a signed rental Open leg, the check-out baseline, used to stay editable).
 *
 * Side effects (audit rows) fire only after commit and never fail the write.
 */
import { getPool, sql } from '@/lib/db';
import {
  completedSignatureSections,
  lockedSectionChanges,
  mergeLockedValues,
  sectionOfSlot,
  SECTION_LOCKED_MESSAGE,
  type SectionLocks,
} from '@/lib/vehicleVouchers/sectionLocks';
import type { VehicleVoucherForm, VoucherFormData, VoucherSignature, VoucherStatus } from '@/lib/vehicleVouchers/types';
import { logAudit } from '@/server/audit';
import { auditCondition } from '@/server/vehicleCondition/audit';
import { hasVehicleConditionSchema } from '@/server/vehicleCondition/schema';
import { lockSection, parseSectionLocks } from '@/server/vehicleCondition/store.write';
import { inConditionTransaction, txExec, type Exec } from '@/server/vehicleCondition/txn';
import { findTemplate, mapRow, RETURNING, UPLOAD_PATH, type VoucherRow } from './voucherRows';

/** A write touched a signed (locked) leg. Routes answer 409 SECTION_LOCKED with `sections`. */
export class SectionLockedError extends Error {
  readonly sections: string[];
  constructor(sections: string[]) {
    super(SECTION_LOCKED_MESSAGE);
    this.name = 'SectionLockedError';
    this.sections = sections;
  }
}

export interface AddSignatureInput {
  slotKey: string;
  name: string;
  url: string;
  signedAt?: string;
}

export interface SignatureActor {
  mobileUserId: string;
  name: string;
}

function mergeSignature(existing: readonly VoucherSignature[], input: AddSignatureInput): VoucherSignature[] {
  const signature: VoucherSignature = {
    slotKey: input.slotKey,
    name: input.name,
    url: input.url,
    signedAt: input.signedAt ?? new Date().toISOString(),
  };
  return [...existing.filter((s) => s.slotKey !== input.slotKey), signature];
}

function templateFor(form: VehicleVoucherForm) {
  const template = findTemplate(form.voucherType);
  if (!template) throw new Error(`Unknown voucher type: ${form.voucherType}`);
  return template;
}

function assertSlot(form: VehicleVoucherForm, slotKey: string): string {
  const section = sectionOfSlot(templateFor(form), slotKey);
  if (!section) throw new Error(`Unknown signature slot: ${slotKey}`);
  return section;
}

/**
 * Append a signature (replacing any existing one for the same slot while its
 * leg is still open). Returns null when the voucher is missing or not DRAFT;
 * throws when `slotKey` is not on the template or `url` is not an /uploads/
 * path; throws {@link SectionLockedError} when re-signing a slot of a locked
 * leg. With the condition schema, every section whose required slots are now
 * all signed is added to `section_locks` and its condition row locked, in the
 * same transaction.
 */
export async function addSignature(
  id: number,
  input: AddSignatureInput,
  actor: SignatureActor | null = null,
): Promise<VehicleVoucherForm | null> {
  if (!UPLOAD_PATH.test(input.url)) {
    throw new Error('Signature URL must be an /uploads/ path');
  }
  const pool = await getPool();
  if (!(await hasVehicleConditionSchema(pool))) return addSignatureLegacy(id, input);

  const out = await inConditionTransaction((tx) => signLocked(txExec(tx), id, input), 'sign');
  if (!out) return null;
  auditLocks(out.form.id, out.newlyLocked, out.lockedConditions, actor);
  return out.form;
}

/** Pre-migration path — unchanged read-modify-write (one device signs at a time). */
async function addSignatureLegacy(id: number, input: AddSignatureInput): Promise<VehicleVoucherForm | null> {
  const pool = await getPool();
  const read = await pool
    .request()
    .input('id', sql.Int, id)
    .query<VoucherRow>(`SELECT * FROM fc_vehicle_voucher_forms WHERE id = @id`);
  const row = read.recordset[0];
  if (!row) return null;
  const form = mapRow(row);
  if (form.status !== 'DRAFT') return null;
  assertSlot(form, input.slotKey);

  const result = await pool
    .request()
    .input('id', sql.Int, id)
    .input('signatures', sql.NVarChar(sql.MAX), JSON.stringify(mergeSignature(form.signatures, input)))
    .query<VoucherRow>(`
      ${RETURNING.declare}
      UPDATE fc_vehicle_voucher_forms
      SET signatures = @signatures, updated_at = GETDATE()
      ${RETURNING.output}
      WHERE id = @id AND status = 'DRAFT';
      ${RETURNING.select}
    `);
  const updated = result.recordset[0];
  return updated ? mapRow(updated) : null;
}

/** Step 1 of the global lock order: the voucher row, held to commit. */
async function lockVoucherRow(exec: Exec, id: number): Promise<VoucherRow | null> {
  const r = await exec()
    .input('id', sql.Int, id)
    .query<VoucherRow>(`SELECT * FROM fc_vehicle_voucher_forms WITH (UPDLOCK, HOLDLOCK) WHERE id = @id`);
  return r.recordset[0] ?? null;
}

interface SignOutcome {
  form: VehicleVoucherForm;
  newlyLocked: string[];
  lockedConditions: { sectionKey: string; conditionId: string }[];
}

async function signLocked(exec: Exec, id: number, input: AddSignatureInput): Promise<SignOutcome | null> {
  const row = await lockVoucherRow(exec, id);
  if (!row) return null;
  const form = mapRow(row);
  if (form.status !== 'DRAFT') return null;
  const sectionKey = assertSlot(form, input.slotKey);
  const locks: SectionLocks = parseSectionLocks(row.section_locks);
  const alreadySigned = form.signatures.some((s) => s.slotKey === input.slotKey);
  if (Object.hasOwn(locks, sectionKey) && alreadySigned) throw new SectionLockedError([sectionKey]);

  const merged = mergeSignature(form.signatures, input);
  const newlyLocked = completedSignatureSections(templateFor(form), merged).filter((k) => !Object.hasOwn(locks, k));
  const lockedAt = new Date().toISOString();
  const nextLocks: SectionLocks = { ...locks, ...Object.fromEntries(newlyLocked.map((k) => [k, lockedAt])) };

  const lockedConditions: SignOutcome['lockedConditions'] = [];
  for (const key of newlyLocked) {
    if (await lockSection(exec(), id, key)) {
      lockedConditions.push({ sectionKey: key, conditionId: await conditionIdOf(exec, id, key) });
    }
  }

  const result = await exec()
    .input('id', sql.Int, id)
    .input('signatures', sql.NVarChar(sql.MAX), JSON.stringify(merged))
    .input('section_locks', sql.NVarChar(sql.MAX), JSON.stringify(nextLocks))
    .query<VoucherRow>(`
      ${RETURNING.declare}
      UPDATE fc_vehicle_voucher_forms
      SET signatures = @signatures, section_locks = @section_locks, updated_at = GETDATE()
      ${RETURNING.output}
      WHERE id = @id AND status = 'DRAFT';
      ${RETURNING.select}
    `);
  const updated = result.recordset[0];
  if (!updated) throw new Error(`voucher ${id} left DRAFT under its own row lock`);
  return { form: mapRow(updated), newlyLocked, lockedConditions };
}

async function conditionIdOf(exec: Exec, voucherId: number, sectionKey: string): Promise<string> {
  const r = await exec()
    .input('voucher_id', sql.Int, voucherId)
    .input('section_key', sql.NVarChar(60), sectionKey)
    .query<{ id: string }>(
      `SELECT id FROM fc_vehicle_conditions WHERE voucher_id = @voucher_id AND section_key = @section_key`,
    );
  return String(r.recordset[0]?.id ?? '');
}

/** After commit: one CONDITION_LOCK per locked condition row + one voucher-level row per locked leg. */
function auditLocks(
  voucherId: number,
  sections: readonly string[],
  conditions: SignOutcome['lockedConditions'],
  actor: SignatureActor | null,
): void {
  for (const c of conditions) {
    auditCondition('CONDITION_LOCK', actor, { conditionId: c.conditionId, voucherId, sectionKey: c.sectionKey });
  }
  for (const sectionKey of sections) {
    void logAudit({
      userId: 0,
      userEmail: actor ? `mobile:${actor.mobileUserId}` : 'system',
      userName: actor?.name ?? 'System',
      action: 'UPDATE',
      module: 'vehicle-vouchers',
      recordTable: 'fc_vehicle_voucher_forms',
      recordId: String(voucherId),
      fieldName: 'VOUCHER_SECTION_LOCKED',
      summary: `VOUCHER_SECTION_LOCKED voucher ${voucherId} section ${sectionKey}`,
    }).catch((e) => console.error('[voucher-forms] audit VOUCHER_SECTION_LOCKED failed:', e));
  }
}

/**
 * Replace the whole form_data map — the pre-migration path of
 * {@link updateVoucherFormDataGuarded} only (no lock check). Returns null when
 * the voucher is missing or no longer DRAFT.
 */
async function replaceFormDataUnguarded(
  id: number,
  formData: VoucherFormData,
  opts: { expectStatus: VoucherStatus } = { expectStatus: 'DRAFT' },
): Promise<VehicleVoucherForm | null> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.Int, id)
    .input('status', sql.NVarChar(10), opts.expectStatus)
    .input('form_data', sql.NVarChar(sql.MAX), JSON.stringify(formData))
    .query<VoucherRow>(`
      ${RETURNING.declare}
      UPDATE fc_vehicle_voucher_forms
      SET form_data = @form_data, updated_at = GETDATE()
      ${RETURNING.output}
      WHERE id = @id AND status = @status;
      ${RETURNING.select}
    `);

  const row = result.recordset[0];
  return row ? mapRow(row) : null;
}

export type GuardedUpdateResult =
  /** `droppedSections`: locked legs whose changed values an autosave sent and the server ignored. */
  | { status: 'ok'; form: VehicleVoucherForm; droppedSections: string[] }
  | { status: 'not-draft' }
  | { status: 'section-locked'; sections: string[] };

/**
 * How a form save treats changes to a locked leg:
 *  - `autosave` (default — the editor's debounced save and every queued
 *    `voucher-draft` replay, including items queued before this flag
 *    existed): drop those changes, keep the stored values, save the rest and
 *    report the dropped legs. A replay landing after a sign never loses the
 *    unlocked edits it carries.
 *  - `strict` (an explicit user save): refuse the whole save (SECTION_LOCKED).
 */
export type FormSaveMode = 'autosave' | 'strict';

/**
 * Replace form_data while DRAFT, honouring locked legs per {@link FormSaveMode}.
 * Keys of locked legs the payload omits keep their stored values; unchanged
 * locked keys in the payload are accepted in both modes.
 */
export async function updateVoucherFormDataGuarded(
  id: number,
  formData: VoucherFormData,
  mode: FormSaveMode = 'autosave',
): Promise<GuardedUpdateResult> {
  if (!(await hasVehicleConditionSchema(await getPool()))) {
    const form = await replaceFormDataUnguarded(id, formData);
    return form ? { status: 'ok', form, droppedSections: [] } : { status: 'not-draft' };
  }
  return inConditionTransaction(async (tx) => {
    const exec = txExec(tx);
    const row = await lockVoucherRow(exec, id);
    if (!row) return { status: 'not-draft' } as const;
    const form = mapRow(row);
    if (form.status !== 'DRAFT') return { status: 'not-draft' } as const;
    const locks = form.sectionLocks ?? {};
    const changed = lockedSectionChanges(form.formData, formData, locks);
    if (changed.length > 0 && mode === 'strict') return { status: 'section-locked', sections: changed } as const;

    const result = await exec()
      .input('id', sql.Int, id)
      .input('form_data', sql.NVarChar(sql.MAX), JSON.stringify(mergeLockedValues(form.formData, formData, locks)))
      .query<VoucherRow>(`
        ${RETURNING.declare}
        UPDATE fc_vehicle_voucher_forms
        SET form_data = @form_data, updated_at = GETDATE()
        ${RETURNING.output}
        WHERE id = @id AND status = 'DRAFT';
        ${RETURNING.select}
      `);
    const updated = result.recordset[0];
    return updated
      ? ({ status: 'ok', form: mapRow(updated), droppedSections: changed } as const)
      : ({ status: 'not-draft' } as const);
  }, 'form-data');
}
