import type { ConnectionPool } from 'mssql';
import { sql } from '@/lib/db';
import { parseReplacementReason } from '@/lib/replacementReasons';
import { normalizeRootPlates, deriveReplacementInfo, type ChainSummary, type CoverLoad } from '@/lib/replacementChain';
import { coverDays } from './duration';

export type { ChainHop, ChainSummary } from '@/lib/replacementChain';

/** A pool or a transaction — the write helpers below also run inside a caller's transaction. */
type Executor = Pick<ConnectionPool, 'request'>;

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

/** Upper bound on roots per getChainSummaries() call — one page of rows. */
export const MAX_CHAIN_SUMMARY_ROOTS = 200;
/** Defensive cap on hops rendered for one root; real chains are far shorter. */
const MAX_SUMMARY_HOPS = 40;

export interface ActiveCover {
  eventId: number;
  coveringVehicle: string;
}

export interface RecordAssignmentParams {
  rootVehicle: string;
  coveringVehicle: string;
  /** The previous cover this hop takes over from (swap), if any. */
  replacedVehicle?: string | null;
  /** Encoded by encodeReplacementReason() — a bare code, or `OTHER: <text>`. */
  reason?: string | null;
  source: 'POOL' | 'AVAILABILITY' | 'SRT_FORM' | 'BACK_TO_BACK';
  breakdownCaseId?: string | null;
  assignedBy: string | null;
}

export interface OpenCover {
  eventId: number;
  rootVehicle: string;
  assignedAt: Date | string | null;
}

/** Every root a cover vehicle currently holds (open events), oldest first. */
export async function getOpenCoversOf(pool: Executor, coveringVehicle: string): Promise<OpenCover[]> {
  const res = await pool.request()
    .input('cover', sql.NVarChar(20), coveringVehicle.trim().toUpperCase())
    .query(`
      SELECT id, root_vehicle, assigned_at FROM fc_replacement_events
      WHERE covering_vehicle = @cover AND released_at IS NULL
      ORDER BY assigned_at ASC, id ASC
    `);
  return (res.recordset as Array<{ id: number; root_vehicle: string; assigned_at: Date | string | null }>)
    .map((r) => ({ eventId: r.id, rootVehicle: String(r.root_vehicle ?? '').trim().toUpperCase(), assignedAt: r.assigned_at }))
    .filter((r) => r.rootVehicle.length > 0);
}

export type RootResolution =
  | { kind: 'root'; root: string }
  | { kind: 'ambiguous'; roots: string[] };

/**
 * Resolve the root contract vehicle for an assignment target — open events
 * first (system of record), the pool column as the legacy fallback. A target
 * that itself covers more than one root is ambiguous: the caller must be told
 * which root the new cover is for. Cycle-guarded.
 */
export async function resolveRoot(pool: ConnectionPool, target: string): Promise<RootResolution> {
  let current = target.trim().toUpperCase();
  const seen = new Set<string>([current]);
  for (let hop = 0; hop < MAX_CHAIN_HOPS; hop++) {
    const open = await getOpenCoversOf(pool, current);
    if (open.length > 1) return { kind: 'ambiguous', roots: open.map((o) => o.rootVehicle) };
    let parent: string | null = open[0]?.rootVehicle ?? null;
    if (!parent) {
      const res = await pool.request()
        .input('veh', sql.NVarChar(50), current)
        .query(`
          SELECT TOP 1 replacement_for FROM fc_replacement_pool
          WHERE UPPER(vehicle) = @veh
            AND replacement_for IS NOT NULL AND replacement_for <> ''
        `);
      const legacy = res.recordset[0]?.replacement_for as string | undefined;
      parent = legacy ? String(legacy).trim().toUpperCase() : null;
    }
    if (!parent) return { kind: 'root', root: current };
    if (seen.has(parent)) {
      console.error(`[replacement chain] cycle detected at ${parent} (from ${target}) — stopping`);
      return { kind: 'root', root: current };
    }
    seen.add(parent);
    current = parent;
  }
  return { kind: 'root', root: current };
}

/** String-only view of resolveRoot(); an ambiguous target resolves to its primary (earliest) root. */
export async function resolveRootVehicle(pool: ConnectionPool, target: string): Promise<string> {
  const r = await resolveRoot(pool, target);
  return r.kind === 'root' ? r.root : r.roots[0];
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

const toIsoOrNull = (v: Date | string | null): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString();
};

interface ChainEventRow {
  id: number;
  root_vehicle: string;
  covering_vehicle: string;
  replaced_vehicle: string | null;
  reason: string | null;
  source: string | null;
  breakdown_case_id: string | null;
  assigned_at: Date | string | null;
  released_at: Date | string | null;
}

/**
 * Batched chain history for a page of rows: ONE query for every root, so a
 * table can show "3rd replacement" per row without an N+1.
 *
 * Keyed by UPPERCASE root plate. Roots with no recorded events are absent from
 * the map — callers render no chip rather than an empty chain. Degenerate rows
 * (a vehicle recorded as covering itself) are dropped.
 */
export async function getChainSummaries(
  pool: ConnectionPool,
  rootVehicles: readonly string[],
): Promise<Map<string, ChainSummary>> {
  const roots = normalizeRootPlates(rootVehicles).slice(0, MAX_CHAIN_SUMMARY_ROOTS);

  const summaries = new Map<string, ChainSummary>();
  if (roots.length === 0) return summaries;

  const req = pool.request();
  const placeholders = roots
    .map((v, i) => {
      req.input(`r${i}`, sql.NVarChar(20), v);
      return `@r${i}`;
    })
    .join(',');

  const res = await req.query(`
    SELECT id, root_vehicle, covering_vehicle, replaced_vehicle, reason, source,
           breakdown_case_id, assigned_at, released_at
    FROM fc_replacement_events
    WHERE root_vehicle IN (${placeholders})
    ORDER BY root_vehicle, assigned_at ASC, id ASC
  `);

  // One clock for the whole batch, so two open hops on the same page can never
  // disagree about how long "still on cover" has been.
  const now = new Date();

  for (const row of res.recordset as ChainEventRow[]) {
    const root = String(row.root_vehicle ?? '').trim().toUpperCase();
    const covering = String(row.covering_vehicle ?? '').trim().toUpperCase();
    if (!root || !covering || covering === root) continue;

    let summary = summaries.get(root);
    if (!summary) {
      summary = { rootVehicle: root, hopCount: 0, hops: [], totalDaysCovered: 0, currentCover: null };
      summaries.set(root, summary);
    }
    if (summary.hops.length >= MAX_SUMMARY_HOPS) continue;

    const assignedAt = toIsoOrNull(row.assigned_at);
    const releasedAt = toIsoOrNull(row.released_at);
    const isActive = row.released_at == null;
    // Singapore calendar days — shared with Vehicle History so the same hop
    // never reads as a different length in two places.
    const days = coverDays(row.assigned_at, row.released_at, now);
    const parsed = parseReplacementReason(row.reason);

    summary.hops.push({
      eventId: row.id,
      coveringVehicle: covering,
      replacedVehicle: row.replaced_vehicle ? String(row.replaced_vehicle).trim().toUpperCase() : null,
      assignedAt,
      releasedAt,
      days,
      isActive,
      reason: row.reason,
      reasonCode: parsed.code,
      reasonNote: parsed.note,
      reasonLabel: parsed.label,
      source: row.source,
      breakdownCaseId: row.breakdown_case_id,
    });
    summary.hopCount = summary.hops.length;
    summary.totalDaysCovered += days ?? 0;
    if (isActive) summary.currentCover = covering;
  }

  return summaries;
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
      SET released_at = GETDATE(), released_by = @by, released_status = @st
      WHERE covering_vehicle = @cover AND released_at IS NULL
    `);
}

/** Close the open events for specific roots of a cover — no pool / mirror side effects. */
export async function closeCoverEvents(
  pool: Executor,
  coveringVehicle: string,
  roots: readonly string[],
  releasedBy: string | null,
  releasedStatus: string | null,
): Promise<void> {
  const cover = coveringVehicle.trim().toUpperCase();
  for (const root of normalizeRootPlates(roots)) {
    await pool.request()
      .input('cover', sql.NVarChar(20), cover)
      .input('root', sql.NVarChar(20), root)
      .input('by', sql.NVarChar(200), releasedBy)
      .input('st', sql.NVarChar(50), releasedStatus)
      .query(`
        UPDATE fc_replacement_events
        SET released_at = GETDATE(), released_by = @by, released_status = @st
        WHERE covering_vehicle = @cover AND root_vehicle = @root AND released_at IS NULL
      `);
  }
}

/**
 * Re-derive the cover's pool primary root (earliest open) and the availability
 * register's replacement_info from its open events. No-op when nothing is
 * open — full release is releasePreviousCover's job. Never throws.
 */
export async function reconcileCoverRow(pool: ConnectionPool, coveringVehicle: string): Promise<string[]> {
  const cover = coveringVehicle.trim().toUpperCase();
  try {
    const roots = (await getOpenCoversOf(pool, cover)).map((o) => o.rootVehicle);
    if (roots.length === 0) return [];
    await pool.request()
      .input('cover', sql.NVarChar(50), cover)
      .input('primary', sql.NVarChar(20), roots[0])
      .query(`
        UPDATE fc_replacement_pool
        SET replacement_for = @primary, updated_at = GETDATE()
        WHERE UPPER(vehicle) = @cover
      `);
    await pool.request()
      .input('cover', sql.NVarChar(20), cover)
      .input('info', sql.NVarChar(255), deriveReplacementInfo(roots))
      .query(`
        UPDATE fc_vehicle_availability
        SET replacement_info = @info, updated_at = GETDATE()
        WHERE vehicle_no = @cover AND status IN ('Replacement', 'Reserved For Replacement')
      `);
    return roots;
  } catch (err) {
    console.error(`[replacement chain] reconcile of ${cover} failed:`, err);
    return [];
  }
}

/**
 * Release one root from a cover. Other roots stay open and the cover stays
 * out; when the last root closes this is a full release (releasePreviousCover).
 * Never throws.
 */
export async function releaseCoverForRoot(
  pool: ConnectionPool,
  coveringVehicle: string,
  rootVehicle: string,
  opts: { releasedBy: string | null; releasedStatus?: string | null },
): Promise<{ remainingRoots: string[] }> {
  const cover = coveringVehicle.trim().toUpperCase();
  const root = rootVehicle.trim().toUpperCase();
  const status = opts.releasedStatus?.trim() || 'Workshop';
  try {
    await closeCoverEvents(pool, cover, [root], opts.releasedBy, status);
    const remaining = await getOpenCoversOf(pool, cover);
    if (remaining.length === 0) {
      await releasePreviousCover(pool, cover, { releasedBy: opts.releasedBy, releasedStatus: status });
      return { remainingRoots: [] };
    }
    return { remainingRoots: await reconcileCoverRow(pool, cover) };
  } catch (err) {
    console.error(`[replacement chain] release of ${cover} for ${root} failed:`, err);
    return { remainingRoots: [] };
  }
}

/** Open roots per cover for a page of plates — one query. Covers holding nothing are absent. */
export async function getCoverLoads(
  pool: ConnectionPool,
  coveringVehicles: readonly string[],
): Promise<Map<string, CoverLoad>> {
  const covers = normalizeRootPlates(coveringVehicles).slice(0, MAX_CHAIN_SUMMARY_ROOTS);
  const loads = new Map<string, CoverLoad>();
  if (covers.length === 0) return loads;

  const req = pool.request();
  const placeholders = covers
    .map((v, i) => {
      req.input(`c${i}`, sql.NVarChar(20), v);
      return `@c${i}`;
    })
    .join(',');
  const res = await req.query(`
    SELECT id, covering_vehicle, root_vehicle, assigned_at
    FROM fc_replacement_events
    WHERE released_at IS NULL AND covering_vehicle IN (${placeholders})
    ORDER BY covering_vehicle, assigned_at ASC, id ASC
  `);
  const now = new Date();
  for (const row of res.recordset as Array<{ id: number; covering_vehicle: string; root_vehicle: string; assigned_at: Date | string | null }>) {
    const cover = String(row.covering_vehicle ?? '').trim().toUpperCase();
    const root = String(row.root_vehicle ?? '').trim().toUpperCase();
    if (!cover || !root || cover === root) continue;
    let load = loads.get(cover);
    if (!load) {
      load = { coveringVehicle: cover, roots: [] };
      loads.set(cover, load);
    }
    load.roots.push({
      eventId: row.id,
      rootVehicle: root,
      assignedAt: toIsoOrNull(row.assigned_at),
      days: coverDays(row.assigned_at, null, now),
    });
  }
  return loads;
}

/**
 * Record a new hop: closes any still-open event for the same root (belt and
 * braces — the caller normally releases the previous cover explicitly first)
 * then inserts the new active row.
 */
export async function recordAssignment(pool: Executor, p: RecordAssignmentParams): Promise<void> {
  const root = p.rootVehicle.trim().toUpperCase();
  const cover = p.coveringVehicle.trim().toUpperCase();
  await pool.request()
    .input('root', sql.NVarChar(20), root)
    .input('by', sql.NVarChar(200), p.assignedBy)
    .query(`
      UPDATE fc_replacement_events
      SET released_at = GETDATE(), released_by = @by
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
          SET status = @st, replacement_info = NULL, updated_at = GETDATE()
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
        SET status = @st, replacement_info = NULL, updated_at = GETDATE()
        WHERE vehicle_no = @cover AND status = 'Replacement'
      `);
  } catch (err) {
    console.error(`[replacement chain] release of ${cover} failed:`, err);
  }
}
