// Consumption and lapse of the pre-open QC pass (spec 2026-11-02 §7, E1; plan
// Task 4.3). One sign-off covers one handover: the rental check-out, the
// exchange-out or the Open Rental Delivered consumes it; any physical return
// of the plate (owner decision Q1: CHECK_IN, EXCHANGE_IN, PICKUP) lapses an
// unconsumed pass.
//
// Both run straight AFTER the booking write (the rental routes are autocommit;
// open question 2), so neither ever throws: a failure is logged and, for a
// consume, recorded as a best-effort CONSUME_FAILED event. The guard's
// defence-in-depth query stops a stale pass from being reused regardless.
//
// Flag off: an immediate no-op with no pool call. Schema absent or no plate:
// a no-op with no write.
//
// Lock order (HARD RULE 9, system write): the plate's latest check row
// `TOP 1 … ORDER BY submitted_at DESC WITH (UPDLOCK, HOLDLOCK)` (a range lock on
// IX_fc_preopen_checks_plate, so a concurrent create for the plate waits), then
// the UPDATE re-checking the status predicate with @@ROWCOUNT = 1, then the
// event insert. Same transaction for all three.
import { getPool, getReadPool, sql } from '@/lib/db';
import { preopenQcEnabled } from '@/lib/preopen/flag';
import type { PreopenKind } from '@/lib/preopen/guard';
import { isConsumable } from '@/lib/preopen/lifecycle';
import type { CheckStatus, ConsumedKind } from '@/lib/preopen/types';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import { normalizePlate } from '@/server/vehicleCondition/rows';
import { recordPreopenEvent, type PreopenActor } from './events';
import { hasPreopenQcSchema } from './schema';
import { inPreopenTransaction, type Exec } from './txn';

/** fc_preopen_checks.consumed_ref NVARCHAR(100). */
const CONSUMED_REF_MAX = 100;

/** Open question 13: an overridden handover also closes a check still in prep, so it cannot be signed and reused later. */
const OVERRIDE_CONSUMABLE = ['SUBMITTED', 'IN_PREP', 'READY_FOR_QC', 'QC_FAILED', 'QC_PASSED'] as const satisfies readonly CheckStatus[];

const statusPredicate = (kind: ConsumedKind): string =>
  kind === 'OVERRIDE' ? `status IN (${OVERRIDE_CONSUMABLE.map((s) => `'${s}'`).join(',')})` : "status = 'QC_PASSED'";

export interface ConsumePreOpenInput {
  plate: string | null;
  kind: ConsumedKind;
  /** `job:<id>` (verified job), `event:<eventId>` or `exchange:<exchangeRef>`. */
  ref: string;
  actor?: PreopenActor;
  /** The guard's classification for this handover; VALID makes a check found not consumable an uncovered handover. */
  guardKind?: PreopenKind | null;
}

export type ConsumePreOpenResult =
  | { consumed: true; checkId: string }
  | { consumed: false; already?: true; uncovered?: true; error?: true };

export interface LapsePreOpenInput {
  plate: string | null;
  /** The return that lapses the pass, e.g. `event:<eventId>`; stored as the LAPSED event's note. */
  ref: string;
  actor?: PreopenActor;
}

export type LapsePreOpenResult = { lapsed: true; checkId: string } | { lapsed: false; error?: true };

interface LatestRow {
  id: string;
  ref: string | null;
  status: CheckStatus;
  consumed_at: Date | null;
  lapsed_at: Date | null;
  consumed_ref: string | null;
}

const NOT_CONSUMED: ConsumePreOpenResult = Object.freeze({ consumed: false }) as ConsumePreOpenResult;
const NOT_LAPSED: LapsePreOpenResult = Object.freeze({ lapsed: false }) as LapsePreOpenResult;

/** Flag, then plate: null = nothing applies (no read made). */
function applicablePlate(raw: string | null): string | null {
  if (!preopenQcEnabled()) return null;
  return normalizePlate(normalizeVehiclePlate(raw ?? '')) || null;
}

const schemaReady = async (): Promise<boolean> => hasPreopenQcSchema(await getReadPool());

async function lockLatest(exec: Exec, plate: string): Promise<LatestRow | null> {
  const r = await exec()
    .input('plate', sql.NVarChar(50), plate)
    .query<LatestRow>(`
      SELECT TOP 1 id, ref, status, consumed_at, lapsed_at, consumed_ref
      FROM fc_preopen_checks WITH (UPDLOCK, HOLDLOCK)
      WHERE vehicle_number = @plate
      ORDER BY submitted_at DESC, created_at DESC`);
  return r.recordset[0] ?? null;
}

function requireOneRow(recordset: readonly { n?: unknown }[] | undefined, what: string): void {
  const n = Number(recordset?.[0]?.n ?? 0);
  if (n !== 1) throw new Error(`${what}: expected 1 row, updated ${n}`);
}

const unconsumed = (row: LatestRow): boolean => row.consumed_at == null && row.lapsed_at == null;

function consumableFor(row: LatestRow, kind: ConsumedKind): boolean {
  if (kind === 'OVERRIDE') return (OVERRIDE_CONSUMABLE as readonly string[]).includes(row.status) && unconsumed(row);
  return isConsumable({ status: row.status, consumedAt: row.consumed_at, lapsedAt: row.lapsed_at });
}

type ConsumePlan =
  | { act: 'consume'; row: LatestRow }
  | { act: 'already' }
  | { act: 'uncovered'; row: LatestRow; note: string }
  | { act: 'skip' };

/** What the locked latest check means for this handover (pure). */
function planConsume(row: LatestRow | null, input: ConsumePreOpenInput, ref: string): ConsumePlan {
  if (!row) return { act: 'skip' };
  if (row.status === 'CONSUMED' && row.consumed_ref === ref) return { act: 'already' };
  if (consumableFor(row, input.kind)) return { act: 'consume', row };
  if (input.kind === 'OVERRIDE') return { act: 'skip' };
  if (row.status === 'CONSUMED') {
    return { act: 'uncovered', row, note: `handover ${ref} not covered: already consumed by ${row.consumed_ref ?? 'an unknown handover'}` };
  }
  if (input.guardKind === 'VALID') {
    return { act: 'uncovered', row, note: `handover ${ref} not covered: pre-open ${row.ref ?? row.id} is ${row.status}` };
  }
  return { act: 'skip' };
}

async function writeConsume(exec: Exec, row: LatestRow, input: ConsumePreOpenInput, plate: string, ref: string): Promise<void> {
  const r = await exec()
    .input('id', sql.NVarChar(100), row.id)
    .input('kind', sql.VarChar(20), input.kind)
    .input('ref', sql.NVarChar(CONSUMED_REF_MAX), ref)
    .query<{ n: number }>(`
      UPDATE fc_preopen_checks
      SET status = 'CONSUMED', consumed_by_kind = @kind, consumed_ref = @ref, consumed_at = GETDATE(), updated_at = GETDATE()
      WHERE id = @id AND ${statusPredicate(input.kind)} AND consumed_at IS NULL AND lapsed_at IS NULL;
      SELECT @@ROWCOUNT AS n;`);
  requireOneRow(r.recordset, 'consume');
  await recordPreopenEvent(exec, {
    checkId: row.id, plate, kind: 'CONSUMED', from: row.status, to: 'CONSUMED', note: `${input.kind} · ${ref}`,
  }, input.actor ?? {});
}

async function consumeLocked(exec: Exec, plate: string, input: ConsumePreOpenInput, ref: string): Promise<ConsumePreOpenResult> {
  const plan = planConsume(await lockLatest(exec, plate), input, ref);
  switch (plan.act) {
    case 'consume':
      await writeConsume(exec, plan.row, input, plate, ref);
      return { consumed: true, checkId: plan.row.id };
    case 'already':
      return { consumed: false, already: true };
    case 'uncovered':
      await recordPreopenEvent(exec, {
        checkId: plan.row.id, plate, kind: 'CONSUME_FAILED', from: plan.row.status, note: plan.note,
      }, input.actor ?? {});
      return { consumed: false, uncovered: true };
    default:
      return NOT_CONSUMED;
  }
}

/** Autocommit, best effort: the failed consume stays visible in the plate's trail. */
async function recordConsumeFailure(plate: string, input: ConsumePreOpenInput, ref: string): Promise<void> {
  try {
    const pool = await getPool();
    await recordPreopenEvent(() => pool.request(), {
      checkId: null, plate, kind: 'CONSUME_FAILED', note: `handover ${ref} (${input.kind}) could not be recorded as consumed`,
    }, input.actor ?? {});
  } catch (error) {
    console.error(`[preopen] CONSUME_FAILED event failed (${input.kind} ${ref}):`, error);
  }
}

/**
 * Mark the plate's latest QC pass as used by this handover. Idempotent on `ref`;
 * an uncovered second handover is recorded as CONSUME_FAILED. Never throws.
 */
export async function consumePreOpen(input: ConsumePreOpenInput): Promise<ConsumePreOpenResult> {
  const plate = applicablePlate(input.plate);
  if (!plate) return NOT_CONSUMED;
  const ref = input.ref.trim().slice(0, CONSUMED_REF_MAX);
  try {
    if (!(await schemaReady())) return NOT_CONSUMED;
    return await inPreopenTransaction((exec) => consumeLocked(exec, plate, input, ref), 'consume');
  } catch (error) {
    console.error(`[preopen] consume failed (${input.kind} ${ref}):`, error);
    await recordConsumeFailure(plate, input, ref);
    return { consumed: false, error: true };
  }
}

async function lapseLocked(exec: Exec, plate: string, input: LapsePreOpenInput): Promise<LapsePreOpenResult> {
  const row = await lockLatest(exec, plate);
  if (!row || !consumableFor(row, 'RENTAL_CHECK_OUT')) return NOT_LAPSED;
  const r = await exec()
    .input('id', sql.NVarChar(100), row.id)
    .query<{ n: number }>(`
      UPDATE fc_preopen_checks
      SET status = 'LAPSED', lapsed_at = GETDATE(), updated_at = GETDATE()
      WHERE id = @id AND status = 'QC_PASSED' AND consumed_at IS NULL AND lapsed_at IS NULL;
      SELECT @@ROWCOUNT AS n;`);
  requireOneRow(r.recordset, 'lapse');
  await recordPreopenEvent(exec, {
    checkId: row.id, plate, kind: 'LAPSED', from: row.status, to: 'LAPSED', note: input.ref,
  }, input.actor ?? {});
  return { lapsed: true, checkId: row.id };
}

/** A physical return of the plate lapses its unconsumed QC pass. Otherwise a no-op. Never throws. */
export async function lapsePreOpen(input: LapsePreOpenInput): Promise<LapsePreOpenResult> {
  const plate = applicablePlate(input.plate);
  if (!plate) return NOT_LAPSED;
  try {
    if (!(await schemaReady())) return NOT_LAPSED;
    return await inPreopenTransaction((exec) => lapseLocked(exec, plate, input), 'lapse');
  } catch (error) {
    console.error(`[preopen] lapse failed (${input.ref}):`, error);
    return { lapsed: false, error: true };
  }
}
