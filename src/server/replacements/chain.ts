import type { ConnectionPool } from 'mssql';
import { sql } from '@/lib/db';

/**
 * Replacement chain helpers — one contract vehicle (root) is covered by a
 * sequence of replacement vehicles over time. fc_replacement_events is the
 * system of record: one row per hop, released_at NULL = currently active.
 *
 * Chain semantics: fc_replacement_pool.replacement_for ALWAYS points at the
 * ROOT contract vehicle, never at the previous cover. When a CCE assigns C
 * "for B" and B itself covers A, the assign endpoints resolve the root (A),
 * auto-release B, and record the hop as root=A, covering=C, replaced=B.
 */

const MAX_CHAIN_HOPS = 5;

export interface ActiveCover {
  eventId: number;
  coveringVehicle: string;
}

export interface RecordAssignmentParams {
  rootVehicle: string;
  coveringVehicle: string;
  /** The previous cover this hop takes over from (swap), if any. */
  replacedVehicle?: string | null;
  reason?: string | null;
  source: 'POOL' | 'AVAILABILITY' | 'SRT_FORM';
  breakdownCaseId?: string | null;
  assignedBy: string | null;
}

/**
 * Resolve the root contract vehicle for an assignment target. If the target
 * is itself a pool vehicle currently covering something, walk up the chain
 * (cycle-guarded) so the new cover is recorded against the true root.
 */
export async function resolveRootVehicle(pool: ConnectionPool, target: string): Promise<string> {
  let current = target.trim().toUpperCase();
  const seen = new Set<string>([current]);
  for (let hop = 0; hop < MAX_CHAIN_HOPS; hop++) {
    const res = await pool.request()
      .input('veh', sql.NVarChar(50), current)
      .query(`
        SELECT TOP 1 replacement_for FROM fc_replacement_pool
        WHERE UPPER(vehicle) = @veh
          AND replacement_for IS NOT NULL AND replacement_for <> ''
      `);
    const parent = res.recordset[0]?.replacement_for as string | undefined;
    if (!parent) return current;
    const next = String(parent).trim().toUpperCase();
    if (seen.has(next)) {
      console.error(`[replacement chain] cycle detected at ${next} (from ${target}) — stopping`);
      return current;
    }
    seen.add(next);
    current = next;
  }
  return current;
}

/** The currently-active cover event for a root vehicle, if any. */
export async function getActiveCover(pool: ConnectionPool, rootVehicle: string): Promise<ActiveCover | null> {
  const res = await pool.request()
    .input('root', sql.NVarChar(20), rootVehicle.trim().toUpperCase())
    .query(`
      SELECT TOP 1 id, covering_vehicle FROM fc_replacement_events
      WHERE root_vehicle = @root AND released_at IS NULL
      ORDER BY assigned_at DESC
    `);
  const row = res.recordset[0];
  return row ? { eventId: row.id, coveringVehicle: row.covering_vehicle } : null;
}

/** Close the active event row(s) for a covering vehicle (any root). */
export async function releaseCoverEvents(
  pool: ConnectionPool,
  coveringVehicle: string,
  releasedBy: string | null,
  releasedStatus: string | null,
): Promise<void> {
  await pool.request()
    .input('cover', sql.NVarChar(20), coveringVehicle.trim().toUpperCase())
    .input('by', sql.NVarChar(200), releasedBy)
    .input('st', sql.NVarChar(50), releasedStatus)
    .query(`
      UPDATE fc_replacement_events
      SET released_at = SYSUTCDATETIME(), released_by = @by, released_status = @st
      WHERE covering_vehicle = @cover AND released_at IS NULL
    `);
}

/**
 * Record a new hop: closes any still-open event for the same root (belt and
 * braces — the caller normally releases the previous cover explicitly first)
 * then inserts the new active row.
 */
export async function recordAssignment(pool: ConnectionPool, p: RecordAssignmentParams): Promise<void> {
  const root = p.rootVehicle.trim().toUpperCase();
  const cover = p.coveringVehicle.trim().toUpperCase();
  await pool.request()
    .input('root', sql.NVarChar(20), root)
    .input('by', sql.NVarChar(200), p.assignedBy)
    .query(`
      UPDATE fc_replacement_events
      SET released_at = SYSUTCDATETIME(), released_by = @by
      WHERE root_vehicle = @root AND released_at IS NULL
    `);
  await pool.request()
    .input('root', sql.NVarChar(20), root)
    .input('cover', sql.NVarChar(20), cover)
    .input('repl', sql.NVarChar(20), p.replacedVehicle ? p.replacedVehicle.trim().toUpperCase() : null)
    .input('reason', sql.NVarChar(200), p.reason ?? null)
    .input('source', sql.NVarChar(20), p.source)
    .input('case', sql.NVarChar(100), p.breakdownCaseId ?? null)
    .input('by', sql.NVarChar(200), p.assignedBy)
    .query(`
      INSERT INTO fc_replacement_events
        (root_vehicle, covering_vehicle, replaced_vehicle, reason, source, breakdown_case_id, assigned_by)
      VALUES (@root, @cover, @repl, @reason, @source, @case, @by)
    `);
}

/**
 * Guarantee one active cover per root: clear replacement_for on every OTHER
 * pool row still pointing at the root (covers rows whose assignment predates
 * the events table or slipped past it). Status is only touched when the row
 * still says Replacement/Reserved; their events, if any, are closed. Never
 * throws.
 */
export async function releaseOtherCovers(
  pool: ConnectionPool,
  rootVehicle: string,
  keepVehicle: string,
  releasedBy: string | null,
  releasedStatus?: string | null,
): Promise<void> {
  const root = rootVehicle.trim().toUpperCase();
  const keep = keepVehicle.trim().toUpperCase();
  const status = releasedStatus?.trim() || 'Workshop';
  try {
    const others = await pool.request()
      .input('root', sql.NVarChar(50), root)
      .input('keep', sql.NVarChar(50), keep)
      .query(`
        SELECT vehicle FROM fc_replacement_pool
        WHERE UPPER(replacement_for) = @root AND UPPER(vehicle) <> @keep
      `);
    for (const r of others.recordset as Array<{ vehicle: string }>) {
      await pool.request()
        .input('veh', sql.NVarChar(50), r.vehicle)
        .input('st', sql.NVarChar(100), status)
        .query(`
          UPDATE fc_replacement_pool
          SET replacement_for = NULL,
              status = CASE WHEN status IN ('Replacement', 'Reserved For Replacement') THEN @st ELSE status END,
              updated_at = GETDATE()
          WHERE vehicle = @veh
        `);
      await releaseCoverEvents(pool, r.vehicle, releasedBy, status);
      await pool.request()
        .input('veh', sql.NVarChar(20), String(r.vehicle).toUpperCase())
        .input('st', sql.NVarChar(60), status)
        .query(`
          UPDATE fc_vehicle_availability
          SET status = @st, replacement_info = NULL, updated_at = SYSUTCDATETIME()
          WHERE vehicle_no = @veh AND status = 'Replacement'
        `);
    }
  } catch (err) {
    console.error(`[replacement chain] releaseOtherCovers for ${root} failed:`, err);
  }
}

/**
 * Release a previous covering vehicle as part of a swap: clear its pool
 * assignment, set its status (default Workshop — swaps usually mean the cover
 * broke), close its event rows, and best-effort sync the availability
 * register. Never throws — a failed release must not block the new assign.
 */
export async function releasePreviousCover(
  pool: ConnectionPool,
  coveringVehicle: string,
  opts: { releasedBy: string | null; releasedStatus?: string | null },
): Promise<void> {
  const cover = coveringVehicle.trim().toUpperCase();
  const status = opts.releasedStatus?.trim() || 'Workshop';
  try {
    await pool.request()
      .input('cover', sql.NVarChar(50), cover)
      .input('st', sql.NVarChar(100), status)
      .query(`
        UPDATE fc_replacement_pool
        SET replacement_for = NULL, status = @st, updated_at = GETDATE()
        WHERE UPPER(vehicle) = @cover
      `);
    await releaseCoverEvents(pool, cover, opts.releasedBy, status);
    // Availability register mirror — update only, never insert.
    await pool.request()
      .input('cover', sql.NVarChar(20), cover)
      .input('st', sql.NVarChar(60), status)
      .query(`
        UPDATE fc_vehicle_availability
        SET status = @st, replacement_info = NULL, updated_at = SYSUTCDATETIME()
        WHERE vehicle_no = @cover AND status = 'Replacement'
      `);
  } catch (err) {
    console.error(`[replacement chain] release of ${cover} failed:`, err);
  }
}
