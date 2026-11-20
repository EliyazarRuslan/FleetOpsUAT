// The rental open leg's baseline (spec §8, plan Task 4.14): the plate's
// QC-passed pre-open condition, so damage found and accepted at the pre-open
// is "already there" on the open leg.
//
// Stability (open question 9): once the open leg has stored a
// baseline_condition_id, that baseline is returned regardless of the check's
// current status — consumption between two autosaves never yields a 400 from
// assertBaselineRefs. Only when nothing is stored is the plate's LATEST check
// (TOP 1 by submitted_at, the same order the guard reads) used, and only when
// it is QC_PASSED, unconsumed, unlapsed, not used since the pass (the guard's
// own rule, usedSince.ts) and has a condition.
//
// Owner decision Q11: marks repaired in prep (their BODYWORK action ended DONE)
// are not part of the baseline; WAIVED or action-less marks are.
//
// Read pool only, no lock hints: this runs outside any transaction (before
// upsertCondition), and assertBaselineRefs re-validates the id inside it.
import { getReadPool, sql } from '@/lib/db';
import { rows } from '@/server/vendorPortal/sqlRows';
import { normalizePlate, type ConditionDto } from '@/server/vehicleCondition/rows';
import { conditionBaselineById } from '@/server/vehicleCondition/store.read';
import type { Exec } from '@/server/vehicleCondition/txn';
import { parseMarkIds } from './rows';
import { hasPreopenQcSchema } from './schema';
import { INSPECTED_AT, usedSincePassSql } from './usedSince';

export interface PreopenBaselineInput {
  /** The rental voucher and its open-leg section. */
  voucherId: number;
  sectionKey: string;
  /** The open leg's server-resolved plate. */
  plate: string;
}

export async function findPreopenBaseline(input: PreopenBaselineInput): Promise<ConditionDto | null> {
  const plate = normalizePlate(input.plate);
  if (!plate) return null;
  const pool = await getReadPool();
  if (!(await hasPreopenQcSchema(pool))) return null;
  const exec: Exec = () => pool.request();
  const base = (await storedBaseline(exec, input, plate)) ?? (await passedCheckBaseline(exec, plate));
  if (!base) return null;
  return withoutRepairedMarks(base, await repairedPreopenMarkIds(exec, base.id));
}

/**
 * Owner decision Q11: a pre-open mark is carried onto the open leg (and shown
 * as its baseline) unless prep repaired it. WAIVED or action-less marks carry.
 */
export function carryBaselineMark(mark: { id: string }, repaired: ReadonlySet<string>): boolean {
  return !repaired.has(mark.id);
}

/** The baseline minus the repaired marks (input untouched; same object when nothing is dropped). */
export function withoutRepairedMarks(base: ConditionDto, repaired: ReadonlySet<string>): ConditionDto {
  if (repaired.size === 0) return base;
  return { ...base, marks: base.marks.filter((mk) => carryBaselineMark(mk, repaired)) };
}

/**
 * The open-leg carry's repaired set (Task 4.15), read on the READ pool BEFORE
 * the condition transaction starts, so that transaction never reads a
 * fc_preopen_* row (HARD RULE 9). The pre-open is QC-passed (or already
 * consumed), so its actions are final and the read cannot go stale. Empty when
 * the schema is absent.
 */
export async function repairedPreopenMarkIdsForCarry(conditionId: string): Promise<Set<string>> {
  const pool = await getReadPool();
  if (!(await hasPreopenQcSchema(pool))) return new Set();
  return repairedPreopenMarkIds(() => pool.request(), conditionId);
}

/** Mark ids of `conditionId` that a pre-open BODYWORK action repaired (status DONE). Empty for any other condition. */
export async function repairedPreopenMarkIds(exec: Exec, conditionId: string): Promise<Set<string>> {
  const found = rows(await exec().input('condition_id', sql.NVarChar(100), conditionId).query(`
    SELECT a.mark_ids
    FROM fc_preopen_actions a
    JOIN fc_preopen_checks p ON p.id = a.check_id
    WHERE p.condition_id = @condition_id AND a.category = 'BODYWORK' AND a.status = 'DONE'`));
  return new Set(found.flatMap((r) => parseMarkIds(r.mark_ids)));
}

const onPlate = (c: ConditionDto | null, plate: string): ConditionDto | null =>
  (c && c.vehicleNumber === plate ? c : null);

async function storedBaseline(exec: Exec, input: PreopenBaselineInput, plate: string): Promise<ConditionDto | null> {
  const r = rows(await exec()
    .input('voucher_id', sql.Int, input.voucherId)
    .input('section_key', sql.NVarChar(60), input.sectionKey)
    .query(`SELECT baseline_condition_id FROM fc_vehicle_conditions
            WHERE voucher_id = @voucher_id AND section_key = @section_key`))[0];
  const id = r?.baseline_condition_id == null ? '' : String(r.baseline_condition_id);
  return id ? onPlate(await conditionBaselineById(id, exec), plate) : null;
}

async function passedCheckBaseline(exec: Exec, plate: string): Promise<ConditionDto | null> {
  const latest = rows(await exec().input('plate', sql.NVarChar(50), plate).query(`
    SELECT TOP 1 p.status, p.condition_id, p.consumed_at, p.lapsed_at,
      CASE WHEN p.qc_signed_at IS NOT NULL AND ${usedSincePassSql()} THEN 1 ELSE 0 END AS used_since_pass
    FROM fc_preopen_checks p${INSPECTED_AT}
    WHERE p.vehicle_number = @plate
    ORDER BY p.submitted_at DESC, p.created_at DESC`))[0];
  // A pass the guard already reads as used (a hand-over or return since) is no baseline either.
  const usable = latest && latest.status === 'QC_PASSED' && latest.consumed_at == null
    && latest.lapsed_at == null && latest.condition_id != null && !Number(latest.used_since_pass);
  return usable ? onPlate(await conditionBaselineById(String(latest.condition_id), exec), plate) : null;
}
