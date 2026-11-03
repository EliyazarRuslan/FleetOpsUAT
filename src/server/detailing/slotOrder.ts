// Persisted run order of the jobs inside one planner slot (fc_detailing_jobs.slot_order).
// The board reads it (ORDER BY SLOT_ORDER_BY), the CCE sets it from the slot
// panel (PATCH /api/detailing/reorder), and every write that moves a job INTO
// a slot appends it at the end instead of colliding with an existing position.
import type { ConnectionPool } from 'mssql';
import { sql } from '@/lib/db';
import { mergeSubsetOrder } from '@/lib/slotReorder';

/** Board order inside a slot — slot_order, then a stable tiebreak so legacy
 *  rows sharing a number never shuffle between refreshes. Alias `j`. */
export const SLOT_ORDER_BY = 'j.slot_order, j.created_at, j.id';

/** Jobs the slot panel shows — the GET board's own status rule. Alias `j`. */
const ON_BOARD = "(j.status IS NULL OR j.status NOT IN ('COMPLETED', 'READY_RETURN', 'CANCELLED'))";

const TABLE = 'fc_detailing_jobs';

/**
 * `MAX(slot_order) + 1` of the target date/slot, excluding the row being
 * written. Correlates to the outer `UPDATE fc_detailing_jobs` row by table
 * name (the inner scan is aliased `o`). Expressions come from constants or
 * bound parameter names only — never user input.
 */
export function appendSlotOrderSql(dateExpr: string, slotExpr: string): string {
  return `(SELECT ISNULL(MAX(o.slot_order), 0) + 1 FROM ${TABLE} o WHERE o.job_date = ${dateExpr} AND o.time_slot = ${slotExpr} AND o.id <> ${TABLE}.id)`;
}

/**
 * SET clause for a PATCH that may move a job: when the date or slot really
 * changes, the job lands at the end of its new slot; otherwise it keeps its
 * position. Pass the bound parameter NAMES (without @) of the new values.
 */
export function slotOrderOnMoveClause(dateParam?: string, slotParam?: string): string {
  const newDate = dateParam ? `CONVERT(date, @${dateParam})` : `${TABLE}.job_date`;
  const newSlot = slotParam ? `@${slotParam}` : `${TABLE}.time_slot`;
  const unchanged = `${TABLE}.job_date = ${newDate} AND ISNULL(${TABLE}.time_slot, '') = ISNULL(${newSlot}, '')`;
  return `slot_order = CASE WHEN ${unchanged} THEN ${TABLE}.slot_order ELSE ${appendSlotOrderSql(newDate, newSlot)} END`;
}

/** Some ids are not (or no longer) on this date's slot — the board is stale. */
export class SlotOrderConflictError extends Error {
  constructor(public readonly unknownIds: string[]) {
    super(
      unknownIds.length === 1
        ? 'One of these jobs is no longer in this slot — refresh the board and try again.'
        : `${unknownIds.length} of these jobs are no longer in this slot — refresh the board and try again.`,
    );
    this.name = 'SlotOrderConflictError';
  }
}

export interface ReorderInput {
  date: string;
  slot: string;
  orderedIds: string[];
  /** The job the CCE moved — the caller audits it; unused here. */
  movedId?: string;
}

export interface ReorderResult {
  /** Every on-board job of the slot, in its new order (positions 1..n). */
  order: string[];
  /** The same jobs in the order they had before this write. */
  previous: string[];
}

/** Lock and read the slot's on-board jobs in board order. */
async function lockSlotIds(tx: InstanceType<typeof sql.Transaction>, date: string, slot: string): Promise<string[]> {
  const res = await new sql.Request(tx)
    .input('date', sql.VarChar(10), date)
    .input('slot', sql.VarChar(30), slot)
    .query<{ id: string }>(`
      SELECT j.id FROM ${TABLE} j WITH (UPDLOCK, HOLDLOCK)
      WHERE j.job_date = @date AND j.time_slot = @slot AND ${ON_BOARD}
      ORDER BY ${SLOT_ORDER_BY}
    `);
  return res.recordset.map((r) => String(r.id));
}

/** Write positions 1..n in one statement. */
async function writeOrder(tx: InstanceType<typeof sql.Transaction>, date: string, slot: string, order: string[]): Promise<void> {
  const req = new sql.Request(tx)
    .input('date', sql.VarChar(10), date)
    .input('slot', sql.VarChar(30), slot);
  const rows = order.map((id, i) => {
    req.input(`id${i}`, sql.VarChar(100), id);
    return `(@id${i}, ${i + 1})`;
  });
  await req.query(`
    UPDATE j SET j.slot_order = v.ord
    FROM ${TABLE} j
    JOIN (VALUES ${rows.join(', ')}) AS v(id, ord) ON v.id = j.id
    WHERE j.job_date = @date AND j.time_slot = @slot
  `);
}

/**
 * Re-sequence one slot in a single transaction. `orderedIds` may be a subset
 * (a filtered board): its members take the positions they already hold, in
 * the new order, and the whole slot is renumbered 1..n. Throws
 * SlotOrderConflictError when an id is not an on-board job of that slot.
 */
export async function reorderSlotJobs(pool: ConnectionPool, input: ReorderInput): Promise<ReorderResult> {
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const previous = await lockSlotIds(tx, input.date, input.slot);
    const onBoard = new Set(previous);
    const unknownIds = input.orderedIds.filter((id) => !onBoard.has(id));
    if (unknownIds.length > 0) throw new SlotOrderConflictError(unknownIds);
    const order = mergeSubsetOrder(previous, input.orderedIds);
    if (order.length > 0) await writeOrder(tx, input.date, input.slot, order);
    await tx.commit();
    return { order, previous };
  } catch (err) {
    await tx.rollback().catch((rbErr) => console.error('[slot reorder] rollback failed:', rbErr));
    throw err;
  }
}
