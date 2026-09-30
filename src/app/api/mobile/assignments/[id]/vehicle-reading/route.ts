import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, sql } from '@/lib/db';
import { formatKm, parseMileage } from '@/lib/mileage';
import { readingInputSchema } from '@/lib/vehicleReadings';
import { saveReading } from '@/server/vehicleReadings/store';

/**
 * POST /api/mobile/assignments/[id]/vehicle-reading
 *
 * Replacement vehicle dashboard check — odometer + fuel/EV level (+ the photo,
 * which uploads separately tagged with the same `clientReadingId`):
 *   HANDOVER  when the CCR hands the replacement to the customer
 *   RETURN    when the CCR collects it back
 * The customer vehicle's START check rides on POST …/start instead.
 * Incomplete checks are rejected; odometer floors: the replacement's last
 * servicing mileage, and for RETURN its HANDOVER reading.
 * Spec: docs/superpowers/specs/2026-09-30-dashboard-readings-design.md
 */
const bodySchema = z.object({
  role: z.literal('REPLACEMENT'),
  checkpoint: z.enum(['HANDOVER', 'RETURN']),
  reading: readingInputSchema,
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    const { id } = await params;

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Incomplete dashboard check', code: 'READING_INVALID' },
        { status: 400 },
      );
    }
    const { checkpoint, reading } = parsed.data;

    const pool = await getPool();
    const jobRes = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query<{ replacement_vehicle: string | null; last_servicing_mileage: string | null; handover_km: number | null }>(`
        SELECT j.replacement_vehicle, fl.last_servicing_mileage,
               (SELECT TOP 1 r.odometer_km FROM fc_vehicle_readings r
                WHERE r.job_id = j.id AND r.role = 'REPLACEMENT' AND r.stage = 'HANDOVER'
                ORDER BY r.captured_at DESC) AS handover_km
        FROM fc_detailing_jobs j
        LEFT JOIN fc_fleet_listing fl ON fl.vehicle_no = j.replacement_vehicle
        WHERE j.id = @id
      `);
    const job = jobRes.recordset[0];
    if (!job) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    const plate = (job.replacement_vehicle ?? '').trim();
    if (!plate) {
      return NextResponse.json(
        { success: false, error: 'This job has no replacement vehicle', code: 'NO_REPLACEMENT' },
        { status: 409 },
      );
    }

    const lastServiceKm = parseMileage(job.last_servicing_mileage);
    if (lastServiceKm != null && reading.odometer < lastServiceKm) {
      return NextResponse.json(
        {
          success: false,
          error: `Mileage cannot be less than the last servicing mileage (${formatKm(lastServiceKm)} km)`,
          code: 'MILEAGE_BELOW_SERVICE',
        },
        { status: 400 },
      );
    }
    if (checkpoint === 'RETURN' && job.handover_km != null && reading.odometer < job.handover_km) {
      return NextResponse.json(
        {
          success: false,
          error: `Mileage cannot be less than at handover (${formatKm(job.handover_km)} km)`,
          code: 'MILEAGE_BELOW_HANDOVER',
        },
        { status: 400 },
      );
    }

    const outcome = await saveReading(pool, {
      jobId: id,
      visitSeq: null,
      role: 'REPLACEMENT',
      checkpoint,
      vehicleNo: plate,
      input: reading,
      mobileUserId: mobileUser.id,
      capturedBy: mobileUser.fullName || mobileUser.email,
    });
    return NextResponse.json({ success: true, data: { saved: true, deduped: outcome === 'DUPLICATE' } });
  } catch (error) {
    console.error('[mobile vehicle-reading] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to save the dashboard check' }, { status: 500 });
  }
}
