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
import { stripServerOnlyKeys, withStoredOpenLink } from '@/lib/vehicleVouchers/rentalLegs';
import {
  lockedSectionsFor,
  lockedSectionChanges,
  mergeLockedValues,
  sectionOfSlot,
  SECTION_LOCKED_MESSAGE,
  type SectionLocks,
} from '@/lib/vehicleVouchers/sectionLocks';
import type { VehicleVoucherForm, VoucherFormData, VoucherSignature, VoucherStatus } from '@/lib/vehicleVouchers/types';
import { auditLocks, type LockedCondition, type SignatureActor } from './lockAudit';
import { hasVehicleConditionSchema } from '@/server/vehicleCondition/schema';
import { carryBaselineMarks, lockSection, parseSectionLocks } from '@/server/vehicleCondition/store.write';
import { inConditionTransaction, txExec, type Exec } from '@/server/vehicleCondition/txn';
import { findTemplate, mapRow, RETURNING, UPLOAD_PATH, type VoucherRow } from './voucherRows';
import { assertWalkaroundComplete } from './walkaroundGate';
import { assertAnswersComplete, assertStageSignable, conditionReadingsOf } from './stageSignGate';
import { writeCleanlinessThrough } from './cleanlinessThrough';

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
  /** Offline idempotency: a sign whose id is already on the voucher returns it unchanged. */
  clientSignatureId?: string;
  /** SHA-256 of the stored PNG, recorded so a later swap of the file is detectable. */
  sha256?: string;
}

export type { SignatureActor } from './lockAudit';

function mergeSignature(existing: readonly VoucherSignature[], input: AddSignatureInput): VoucherSignature[] {
  const signature: VoucherSignature = {
    slotKey: input.slotKey,
    name: input.name,
    url: input.url,
    signedAt: input.signedAt ?? new Date().toISOString(),
    ...(input.clientSignatureId ? { clientSignatureId: input.clientSignatureId } : {}),
    ...(input.sha256 ? { sha256: input.sha256 } : {}),
  };
  return [...existing.filter((s) => s.slotKey !== input.slotKey), signature];
}

/** A replay of a sign that already landed (same clientSignatureId) — answered with the voucher as it is. */
function isReplay(form: VehicleVoucherForm, input: AddSignatureInput): boolean {
  // A device-minted idempotency id, not a secret — a plain lookup is right here.
  const id = input.clientSignatureId;
  return Boolean(id) && form.signatures.map((s) => s.clientSignatureId).includes(id);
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
  if (isReplay(form, input)) return form;
  if (form.status !== 'DRAFT') return null;
  const sectionKey = assertSlot(form, input.slotKey);
  // No condition schema → no readings could exist; the answers are still required.
  if (!form.signatures.some((s) => s.slotKey === input.slotKey)) {
    assertAnswersComplete(templateFor(form), sectionKey, form.formData, new Set());
  }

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
  lockedConditions: LockedCondition[];
}

async function signLocked(exec: Exec, id: number, input: AddSignatureInput): Promise<SignOutcome | null> {
  const row = await lockVoucherRow(exec, id);
  if (!row) return null;
  const form = mapRow(row);
  if (isReplay(form, input)) return { form, newlyLocked: [], lockedConditions: [] };
  if (form.status !== 'DRAFT') return null;
  const sectionKey = assertSlot(form, input.slotKey);
  const locks: SectionLocks = parseSectionLocks(row.section_locks);
  const alreadySigned = form.signatures.some((s) => s.slotKey === input.slotKey);
  if (Object.hasOwn(locks, sectionKey) && alreadySigned) throw new SectionLockedError([sectionKey]);
  if (!Object.hasOwn(locks, sectionKey)) {
    // The stage gate first (answers, then readings), then the walk-around set — a 409 stores nothing.
    const locked = new Set(Object.keys(locks));
    await assertStageSignable(exec, templateFor(form), id, sectionKey, form.formData, locked);
    await assertWalkaroundComplete(exec, templateFor(form), id, sectionKey);
  }

  const merged = mergeSignature(form.signatures, input);
  const newlyLocked = lockedSectionsFor(templateFor(form), merged).filter((k) => !Object.hasOwn(locks, k));
  const lockedAt = new Date().toISOString();
  const nextLocks: SectionLocks = { ...locks, ...Object.fromEntries(newlyLocked.map((k) => [k, lockedAt])) };

  // Only signing stages carry a condition capture; `details` locks with them but has none.
  const signingKeys = new Set(templateFor(form).sections.filter((s) => s.signatures.length > 0).map((s) => s.key));
  const lockedConditions = await lockConditionsInOrder(exec, id, newlyLocked.filter((k) => signingKeys.has(k)));
  await carryIntoNextLegs(exec, form, newlyLocked, nextLocks);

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

/**
 * Lock each section's condition row, one after another in `keys` order — they
 * share the sign's mssql transaction connection and the global lock order, so
 * they never run concurrently. Stops at the first failure (the transaction
 * rolls back). Returns the rows this call actually locked.
 */
async function lockConditionsInOrder(exec: Exec, id: number, keys: readonly string[]): Promise<LockedCondition[]> {
  if (keys.length === 0) return [];
  const [key, ...rest] = keys;
  const head: LockedCondition[] = (await lockSection(exec(), id, key))
    ? [{ sectionKey: key, conditionId: await conditionIdOf(exec, id, key) }]
    : [];
  return [...head, ...(await lockConditionsInOrder(exec, id, rest))];
}

/** The next leg's check-in (already autosaved, still empty) inherits each newly locked leg's damage. */
async function carryIntoNextLegs(exec: Exec, form: VehicleVoucherForm, newlyLocked: readonly string[], locks: SectionLocks) {
  for (const key of newlyLocked) {
    for (const next of templateFor(form).sections) {
      if (next.condition?.baselineFrom === key && !Object.hasOwn(locks, next.key)) {
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- runs on the sign's mssql transaction connection (serialized), in lock order
        await carryBaselineMarks(exec, form.id, next.key, key);
      }
    }
  }
}

async function conditionIdOf(exec: Exec, voucherId: number, sectionKey: string): Promise<string> {
  return String((await conditionReadingsOf(exec, voucherId, sectionKey))?.id ?? '');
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
  clientFormData: VoucherFormData,
  mode: FormSaveMode = 'autosave',
): Promise<GuardedUpdateResult> {
  // Server-only keys (close.closedOn) never come from a client; a stored one survives via its locked section.
  const stripped = stripServerOnlyKeys(clientFormData);
  if (!(await hasVehicleConditionSchema(await getPool()))) {
    // No Close leg exists here: creating one needs the vehicle-condition schema (both create routes).
    const form = await replaceFormDataUnguarded(id, stripped);
    return form ? { status: 'ok', form, droppedSections: [] } : { status: 'not-draft' };
  }
  return inConditionTransaction(async (tx) => {
    const exec = txExec(tx);
    const row = await lockVoucherRow(exec, id);
    if (!row) return { status: 'not-draft' } as const;
    const form = mapRow(row);
    if (form.status !== 'DRAFT') return { status: 'not-draft' } as const;
    // A Close's link to its Open is the server's (set at create); the client's copy is ignored.
    const formData = withStoredOpenLink(form.voucherType, form.formData, stripped);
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
    if (!updated) return { status: 'not-draft' } as const;
    const saved = mapRow(updated);
    await writeCleanlinessThrough(exec, templateFor(saved), saved.id, saved.formData);
    return { status: 'ok', form: saved, droppedSections: changed } as const;
  }, 'form-data');
}
