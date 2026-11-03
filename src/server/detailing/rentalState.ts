// Automatic Open Rental ⇄ Close Rental lane move (2026-09-30 split).
//
// The lane IS the rental state now (@/lib/rentalState). One automatic move
// remains from the old derived rule: assigning a replacement moves a job from
// Open Rental to Close Rental, removing it moves a Close Rental job back.
// Safekeeping jobs and every non-rental lane are never touched. Each move
// leaves a RENTAL_STATE_CHANGED line in the job's History / Journey.
import type { ConnectionPool } from 'mssql';
import { getPool, sql } from '@/lib/db';
import {
  CLOSE_RENTAL_SLOT,
  LEGACY_RENTAL_SLOT,
  OPEN_RENTAL_SLOT,
  RENTAL_STATE_LABEL,
  type RentalState,
} from '@/lib/rentalState';
import { recordJobAction, resolveActorName } from './jobActions';
import { laneRankMoveSet } from './laneOrder';

/**
 * Open / Close Rental jobs (and legacy RETURNS) currently showing `plate` as
 * their replacement vehicle. Call it BEFORE clearing the plate on an unassign
 * (afterwards the link is gone) and AFTER setting it on an assign.
 * Never throws — a failed lookup means no move, not a failed assign.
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
      .input('open', sql.NVarChar(30), OPEN_RENTAL_SLOT)
      .input('close', sql.NVarChar(30), CLOSE_RENTAL_SLOT)
      .input('legacy', sql.NVarChar(30), LEGACY_RENTAL_SLOT)
      .query(`
        SELECT id FROM fc_detailing_jobs
        WHERE time_slot IN (@open, @close, @legacy)
          AND UPPER(LTRIM(RTRIM(replacement_vehicle))) = @rv
      `);
    return (result.recordset ?? []).map((r: { id: string }) => String(r.id));
  } catch (err) {
    console.error('[rentalState] rental-lane lookup failed:', err);
    return [];
  }
}

/**
 * Move the jobs to `to` (Close Rental on assign, Open Rental on unassign) and
 * write one history row per job actually moved. Only jobs still in the
 * opposite lane (or legacy RETURNS) move, so a re-run is a no-op.
 * Best-effort: logged and swallowed so it never fails the assign/unassign.
 */
export async function recordRentalStateFlip(params: {
  jobIds: string[];
  to: Exclude<RentalState, 'SAFEKEEPING'>;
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
    const pool = await getPool();
    const req = pool
      .request()
      .input('to', sql.NVarChar(30), to)
      .input('from', sql.NVarChar(30), from)
      .input('legacy', sql.NVarChar(30), LEGACY_RENTAL_SLOT);
    const idParams = jobIds.map((id, i) => {
      req.input(`id${i}`, sql.NVarChar(100), id);
      return `@id${i}`;
    });
    // A flipped job lands at the bottom of its new lane's unranked block.
    const rankSet = await laneRankMoveSet({ slot: '@to' });
    const moved = await req.query<{ id: string }>(`
      UPDATE fc_detailing_jobs
      SET time_slot = @to${rankSet}, updated_at = GETDATE()
      OUTPUT INSERTED.id
      WHERE id IN (${idParams.join(', ')})
        AND time_slot IN (@from, @legacy)
    `);
    const movedIds = (moved.recordset ?? []).map((r) => String(r.id));
    if (movedIds.length === 0) return;

    const actorName = await resolveActorName(actorUserId, actorEmail);
    await Promise.all(
      movedIds.map((jobId) =>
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
    console.error('[rentalState] rental lane move failed:', err);
  }
}
