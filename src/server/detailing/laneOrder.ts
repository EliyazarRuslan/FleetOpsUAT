// Persisted run order of the planner's cross-day sections
// (fc_detailing_jobs.lane_rank). The board reads it through j.* and sorts
// client-side (sortByLaneRank); the CCE sets it from a section
// (PATCH /api/detailing/reorder { section }); every write that moves a job
// into or out of a section clears it, so the job lands at the bottom of the
// unranked block.
import type { ConnectionPool } from 'mssql';
import { sql } from '@/lib/db';
import { mergeSubsetOrder } from '@/lib/slotReorder';
import type { LaneSection } from '@/lib/laneOrder';
import { SLOT_ORDER_BY, SlotOrderConflictError } from './slotOrder';
import { ensureLaneRankColumn, laneRankColumnKnown } from './laneRankColumn';

const TABLE = 'fc_detailing_jobs';

/** Jobs a board slot list shows (the GET's status rule). Alias `j`. */
const ON_BOARD = "(j.status IS NULL OR j.status NOT IN ('COMPLETED', 'READY_RETURN', 'CANCELLED'))";

/** Wait List membership — GET /api/detailing/waitlist. Alias `j`. */
export const WAITLIST_SECTION_WHERE =
  "j.time_slot = 'WAITLIST' AND (j.status IS NULL OR j.status NOT IN ('CANCELLED', 'COMPLETED'))";

/** Ready to return membership on the @date board — GET /api/detailing's
 *  `returned` list. Alias `j`; needs the @date parameter. */
export const READY_RETURN_SECTION_WHERE = `(
    -- Still awaiting return: stays in the section for 60 days from the
    -- RTR stamp, then drops off.
    (j.ready_return_at IS NOT NULL
      AND j.status = 'READY_RETURN'
      AND CAST(j.ready_return_at AS date) <= @date
      AND j.ready_return_at >= DATEADD(day, -60, CAST(@date AS datetime2)))
    -- Returned today (no completed_at column: updated_at is the completion
    -- time). Recovery-lane completions live on Recovery Completed instead.
    OR (j.status = 'COMPLETED' AND CAST(j.updated_at AS date) = @date
        AND (j.time_slot IS NULL OR j.time_slot <> 'BREAKDOWN'))
    -- Legacy rows from before the ready_return_at column.
    OR (j.ready_return_at IS NULL AND j.status = 'READY_RETURN' AND j.job_date <= @date)
  )`;

/** Legacy merged RETURNS rows fold into Open / Close by their plate. */
const NO_PLATE = "LTRIM(RTRIM(ISNULL(j.replacement_vehicle, ''))) = ''";

/**
 * How one section is read. `base` is every job that belongs to the section
 * on any board (the ranks are global); `inView` narrows it to the @date board
 * the CCE is looking at — the ids a reorder may name. `order` is the
 * section's default order for unranked rows (what the board showed before
 * run order existed).
 */
interface SectionSpec {
  base: string;
  inView: string;
  order: string;
}

const crossDayLane = (slot: string): SectionSpec => ({
  base: `${ON_BOARD} AND j.time_slot = '${slot}'`,
  inView: 'j.job_date <= @date',
  order: SLOT_ORDER_BY,
});

const rentalLane = (slot: 'OPEN_RENTAL' | 'CLOSE_RENTAL', legacyPlateRule: string): SectionSpec => ({
  base: `${ON_BOARD} AND (j.time_slot = '${slot}' OR (j.time_slot = 'RETURNS' AND ${legacyPlateRule}))`,
  inView: 'j.job_date <= @date',
  // The board lists the lane's own rows first, then the folded RETURNS rows.
  order: `CASE WHEN j.time_slot = 'RETURNS' THEN 1 ELSE 0 END, ${SLOT_ORDER_BY}`,
});

/** Constants only — never user input. */
export const SECTION_SPECS: Record<LaneSection, SectionSpec> = {
  READY_RETURN: { base: READY_RETURN_SECTION_WHERE, inView: '1 = 1', order: 'j.updated_at DESC, j.id' },
  // The Wait List shows oldest first; same-day rows keep the API order.
  WAITLIST: { base: WAITLIST_SECTION_WHERE, inView: '1 = 1', order: 'j.job_date, j.slot_order, j.created_at, j.id' },
  OPEN_RENTAL: rentalLane('OPEN_RENTAL', NO_PLATE),
  CLOSE_RENTAL: rentalLane('CLOSE_RENTAL', `NOT (${NO_PLATE})`),
  SAFEKEEPING: crossDayLane('SAFEKEEPING'),
  TEST_DRIVE: crossDayLane('TEST_DRIVE'),
  BREAKDOWN: crossDayLane('BREAKDOWN'),
};

/** Section order: ranked rows first by lane_rank, then the default order. */
export function laneOrderBy(section: LaneSection): string {
  return `CASE WHEN j.lane_rank IS NULL THEN 1 ELSE 0 END, j.lane_rank, ${SECTION_SPECS[section].order}`;
}

/** The section a job is listed in, as SQL — only a change of it clears the rank. */
function sectionKeySql(slotExpr: string, statusExpr: string): string {
  const status = `UPPER(ISNULL(${statusExpr}, ''))`;
  return `CASE WHEN ${status} IN ('READY_RETURN', 'COMPLETED') THEN 'RTR' WHEN ${status} = 'CANCELLED' THEN 'CANCELLED' ELSE ISNULL(${slotExpr}, '') END`;
}

/**
 * SET clause for a write that may move a job between sections: when its new
 * slot / status puts it in another section, its rank is cleared (it lands at
 * the bottom of the new section's unranked block); otherwise it is kept.
 * `slot` / `status` are SQL expressions for the NEW values (a bound
 * parameter like '@p3' or a constant literal like "'WAITLIST'") — never user
 * input. Omitted = unchanged.
 */
export function laneRankOnMoveSql(next: { slot?: string; status?: string }): string {
  const before = sectionKeySql(`${TABLE}.time_slot`, `${TABLE}.status`);
  const after = sectionKeySql(next.slot ?? `${TABLE}.time_slot`, next.status ?? `${TABLE}.status`);
  return `lane_rank = CASE WHEN ${before} = ${after} THEN ${TABLE}.lane_rank ELSE NULL END`;
}

/** laneRankOnMoveSql for a PATCH — pass the bound parameter NAMES (without @). */
export function laneRankOnMoveClause(slotParam?: string, statusParam?: string): string {
  return laneRankOnMoveSql({
    slot: slotParam ? `@${slotParam}` : undefined,
    status: statusParam ? `@${statusParam}` : undefined,
  });
}

/**
 * `, lane_rank = CASE …` for appending to an UPDATE's SET list on a write
 * path that moves a job (see laneRankOnMoveSql), or '' while the column
 * cannot exist — the write itself must never fail over the run order.
 */
export async function laneRankMoveSet(next: { slot?: string; status?: string }): Promise<string> {
  return (await ensureLaneRankColumn()) ? `, ${laneRankOnMoveSql(next)}` : '';
}

/** laneRankMoveSet without the DDL: for a caller inside a transaction or a
 *  held job lock, where an ALTER from another connection could wait on it.
 *  '' until this process has seen the column. */
export function laneRankMoveSetIfKnown(next: { slot?: string; status?: string }): string {
  return laneRankColumnKnown() ? `, ${laneRankOnMoveSql(next)}` : '';
}

/** Some ids are not (or no longer) in this section — the board is stale. */
export class LaneOrderConflictError extends SlotOrderConflictError {
  constructor(unknownIds: string[]) {
    super(unknownIds);
    this.message =
      unknownIds.length === 1
        ? 'One of these jobs is no longer in this section — refresh the board and try again.'
        : `${unknownIds.length} of these jobs are no longer in this section — refresh the board and try again.`;
    this.name = 'LaneOrderConflictError';
  }
}

/** The lane_rank column could not be created — nothing to write into. */
export class LaneRankUnavailableError extends Error {
  constructor() {
    super('Run order is not available yet — ask an admin to run scripts/add-lane-rank-columns.ts');
    this.name = 'LaneRankUnavailableError';
  }
}

export interface LaneReorderInput {
  section: LaneSection;
  /** Board date (YYYY-MM-DD) — decides which jobs the CCE can see. */
  date: string;
  orderedIds: string[];
}

export interface LaneReorderResult {
  /** Every job of the section (all boards), in its new order (ranks 1..n). */
  order: string[];
  /** The same jobs in the order they had before this write. */
  previous: string[];
}

type Tx = InstanceType<typeof sql.Transaction>;

/** Lock and read the whole section in its order, flagging the @date board's rows. */
async function lockSection(tx: Tx, section: LaneSection, date: string): Promise<{ all: string[]; inView: Set<string> }> {
  const spec = SECTION_SPECS[section];
  const res = await new sql.Request(tx)
    .input('date', sql.VarChar(10), date)
    .query<{ id: string; in_view: number }>(`
      SELECT j.id, CASE WHEN ${spec.inView} THEN 1 ELSE 0 END AS in_view
      FROM ${TABLE} j WITH (UPDLOCK, HOLDLOCK)
      WHERE ${spec.base}
      ORDER BY ${laneOrderBy(section)}
    `);
  const all = res.recordset.map((r) => String(r.id));
  const inView = new Set(res.recordset.filter((r) => Number(r.in_view) === 1).map((r) => String(r.id)));
  return { all, inView };
}

/** Rows per UPDATE — keeps each statement far below the 2100-parameter cap. */
const WRITE_CHUNK = 400;

/** Write ranks 1..n, a chunk of rows per statement. */
async function writeRanks(tx: Tx, order: string[]): Promise<void> {
  for (let start = 0; start < order.length; start += WRITE_CHUNK) {
    const req = new sql.Request(tx);
    const rows = order.slice(start, start + WRITE_CHUNK).map((id, i) => {
      req.input(`id${i}`, sql.VarChar(100), id);
      return `(@id${i}, ${start + i + 1})`;
    });
    await req.query(`
      UPDATE j SET j.lane_rank = v.ord
      FROM ${TABLE} j
      JOIN (VALUES ${rows.join(', ')}) AS v(id, ord) ON v.id = j.id
    `);
  }
}

/**
 * Re-sequence one section in a single transaction. `orderedIds` may be a
 * subset (a page of the Wait List): its members take the positions they
 * already hold, in the new order, and the whole section is ranked 1..n.
 * Throws LaneOrderConflictError when an id is not in the section on the
 * @date board, LaneRankUnavailableError when the column cannot be created.
 */
export async function reorderLaneSection(pool: ConnectionPool, input: LaneReorderInput): Promise<LaneReorderResult> {
  if (!(await ensureLaneRankColumn())) throw new LaneRankUnavailableError();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const { all, inView } = await lockSection(tx, input.section, input.date);
    const unknownIds = input.orderedIds.filter((id) => !inView.has(id));
    if (unknownIds.length > 0) throw new LaneOrderConflictError(unknownIds);
    const order = mergeSubsetOrder(all, input.orderedIds);
    if (order.length > 0) await writeRanks(tx, order);
    await tx.commit();
    return { order, previous: all };
  } catch (err) {
    await tx.rollback().catch((rbErr) => console.error('[lane reorder] rollback failed:', rbErr));
    throw err;
  }
}
