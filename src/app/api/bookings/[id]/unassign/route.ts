import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';
import { composeBookingNotes, formatJobCodeLine, parseLimousineNotes } from '@/lib/limousineTrip';
import { limousineHeaderLines, loadEditableLimousineJob } from '@/server/limousineJobs';

/** Pre-v2 allowlist for booking writes (was login-only). */
const BOOKING_ROLES = ['super_admin', 'branch_manager', 'cce', 'customer_service'] as const;

/** Limousine "Unassign" — clears the Job type (driver / vehicle / source /
 *  vehicle type) and leaves every other field as stored, so the job reads
 *  Unassigned until the Job type is filled in again. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'bookings', 'edit', { legacyRoles: [...BOOKING_ROLES] });
    const { id } = await params;

    const loaded = await loadEditableLimousineJob(id);
    if ('error' in loaded) return NextResponse.json({ success: false, error: loaded.error }, { status: loaded.status });
    const { pool, job } = loaded;

    const p = parseLimousineNotes(job.notes);
    const notes = composeBookingNotes([
      ...(p.jobCode ? [formatJobCodeLine(p.jobCode)] : []),
      ...limousineHeaderLines({
        serviceType: p.serviceType ?? undefined, pickupTime: p.pickupTime ?? undefined, dropoffTime: p.dropoffTime ?? undefined, malaysiaDestination: p.malaysiaDestination ?? undefined, ...p.items, peakEvent: p.peakEvent,
        pickups: p.pickups, dropoffs: p.dropoffs, guestName: p.guestName, guestPhone: p.guestPhone,
      }),
    ], p.notes);

    const updated = await pool.request()
      .input('id', sql.UniqueIdentifier, id)
      .input('notes', sql.NVarChar, notes)
      .input('updated_by', sql.Int, user.userId)
      // An in-house vehicle was the booked asset — unassigned, there is none.
      .query(`UPDATE bookings SET notes = @notes, assetnum = '', updated_at = GETDATE(), updated_by = @updated_by WHERE id = @id AND status = 'PENDING'`);
    if (!updated.rowsAffected[0]) {
      return NextResponse.json({ success: false, error: 'The job changed status — reload and try again' }, { status: 409 });
    }

    logActionAudit(user, {
      action: 'UPDATE', module: 'bookings', recordTable: 'bookings', recordId: String(id),
      fieldName: 'bookingNotes', oldValue: job.notes ?? undefined, newValue: notes,
      summary: `Unassigned limousine job ${p.jobCode ? `#${p.jobCode}` : id}`,
    }).catch((e) => console.error('[bookings unassign] audit failed:', e));

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[bookings unassign] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to unassign job' }, { status: 500 });
  }
}
