import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, getReadPool, sql } from '@/lib/db';

/**
 * POST /api/mobile/assignments/[id]/start
 *
 * The CCR/SRT taps Start inside the mobile job form. Stamps the attender's
 * name + time onto fc_detailing_jobs (attended_by / attended_at) so the
 * Command Center planner shows who attended the job beside its hour.
 * Re-pressing Start (or a different runner starting) overwrites with the
 * latest attender.
 *
 * Also starts the job clock: date_of_actual_detail (Detail Date) and
 * job_time (Start Time) are stamped with the SGT wall clock — the mobile
 * form shows both read-only, driven by this stamp.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 },
      );
    }

    const { id } = await params;

    const readPool = await getReadPool();
    const userResult = await readPool
      .request()
      .input('email', sql.VarChar(256), mobileUser.email.toLowerCase())
      .query<{ full_name: string | null }>(
        `SELECT TOP 1 full_name FROM users WHERE LOWER(email) = @email`,
      );
    const attendedBy =
      userResult.recordset[0]?.full_name || mobileUser.fullName || mobileUser.email;

    // SGT wall clock — the job clock the CCE sees on the planner.
    const now = new Date();
    const detailDate = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Singapore' }); // YYYY-MM-DD
    const startTime = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Singapore' }); // HH:mm

    const pool = await getPool();
    const result = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .input('attendedBy', sql.NVarChar(255), attendedBy)
      .input('detailDate', sql.VarChar(10), detailDate)
      .input('startTime', sql.NVarChar(20), startTime)
      .query(`
        UPDATE fc_detailing_jobs
        SET attended_by = @attendedBy, attended_at = GETDATE(),
            date_of_actual_detail = @detailDate, job_time = @startTime,
            updated_at = GETDATE()
        WHERE id = @id
      `);

    if (result.rowsAffected[0] === 0) {
      return NextResponse.json(
        { success: false, error: 'Job not found' },
        { status: 404 },
      );
    }

    return NextResponse.json({ success: true, data: { attendedBy, detailDate, startTime } });
  } catch (error) {
    console.error('[mobile start] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to start job' },
      { status: 500 },
    );
  }
}
