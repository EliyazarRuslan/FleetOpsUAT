// History trail for the Open Rental ⇄ Close Rental flip.
//
// The STATE itself is derived, never stored — see @/lib/rentalState. Nothing
// here decides what a job's rental state is; the replacement plate already
// does. This module exists only so the flip leaves a line in the job's
// History modal and Job Journey, the same way a status change does.
import type { ConnectionPool } from 'mssql';
import { sql } from '@/lib/db';
import { RENTAL_LANE_SLOT, RENTAL_STATE_LABEL, type RentalState } from '@/lib/rentalState';
import { recordJobAction, resolveActorName } from './jobActions';

/**
 * Rental-lane jobs currently showing `plate` as their replacement vehicle.
 *
 * Call it BEFORE clearing the plate on an unassign (afterwards the link is
 * gone) and AFTER setting it on an assign. Jobs outside the rental lane are
 * excluded here, which is what keeps the flip from touching timed-slot or
 * Wait List jobs. Never throws — a failed lookup means no history line, not a
 * failed assign.
 */
export async function findRentalLaneJobsByCover(
  pool: ConnectionPool,
  plate: string,
): Promise<string[]> {
  const normalized = plate.trim().toUpperCase();
  if (!normalized) return [];
  try {
    const result = await pool
      .request()
      .input('rv', sql.NVarChar(50), normalized)
      .input('lane', sql.NVarChar(30), RENTAL_LANE_SLOT)
      .query(`
        SELECT id FROM fc_detailing_jobs
        WHERE time_slot = @lane
          AND UPPER(LTRIM(RTRIM(replacement_vehicle))) = @rv
      `);
    return (result.recordset ?? []).map((r: { id: string }) => String(r.id));
  } catch (err) {
    console.error('[rentalState] rental-lane lookup failed:', err);
    return [];
  }
}

/**
 * Write one history row per job for a rental-state flip. Best-effort in every
 * direction: an empty job list is a no-op, and a write failure is logged and
 * swallowed so it can never fail the assign/unassign that triggered it.
 */
export async function recordRentalStateFlip(params: {
  jobIds: string[];
  to: RentalState;
  plate: string;
  actorUserId: number;
  actorEmail: string;
}): Promise<void> {
  const { jobIds, to, plate, actorUserId, actorEmail } = params;
  if (jobIds.length === 0) return;

  const from: RentalState = to === 'CLOSE_RENTAL' ? 'OPEN_RENTAL' : 'CLOSE_RENTAL';
  const reason =
    to === 'CLOSE_RENTAL'
      ? `Replacement ${plate.trim().toUpperCase()} assigned`
      : `Replacement ${plate.trim().toUpperCase()} removed`;

  try {
    const actorName = await resolveActorName(actorUserId, actorEmail);
    await Promise.all(
      jobIds.map((jobId) =>
        recordJobAction({
          jobId,
          action: 'RENTAL_STATE_CHANGED',
          reason,
          detail: `${RENTAL_STATE_LABEL[from]} → ${RENTAL_STATE_LABEL[to]}`,
          actorEmail,
          actorName,
        }),
      ),
    );
  } catch (err) {
    console.error('[rentalState] flip history write failed:', err);
  }
}
