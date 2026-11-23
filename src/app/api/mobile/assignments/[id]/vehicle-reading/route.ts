import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, sql } from '@/lib/db';
import { formatKm, parseMileage } from '@/lib/mileage';
import { readingInputSchema, type ReadingInput } from '@/lib/vehicleReadings';
import { saveReading } from '@/server/vehicleReadings/store';
import { normalizeWorkshopScopes } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { pairIsMine } from '@/server/recoveries/recoveryStartGate';
import { bindJobAccessCaller, isCallerAssignedToJob, JOB_ACCESS_COLUMNS, type JobAccessRow } from '@/server/mobile/jobAccessRule';

/**
 * POST /api/mobile/assignments/[id]/vehicle-reading
 *
 * Mid-visit dashboard check — odometer + fuel/EV level (+ the photo, which
 * uploads separately tagged with the same `clientReadingId`):
 *   REPLACEMENT / HANDOVER  when the CCR hands the replacement to the customer
 *   REPLACEMENT / RETURN    when the CCR collects it back
 *   USER / COLLECTED        the customer vehicle, when the CCR takes it after
 *                           a Start that read the replacement instead
 *   USER / RETURN           the customer vehicle, when the CCR hands it back
 *                           (the Return press on the Ready To Return leg)
 * A Start-time check (either vehicle) rides on POST …/start instead.
 * Incomplete checks are rejected. Odometer floors: the vehicle's own last
 * servicing mileage, and for RETURN the replacement's HANDOVER reading.
 * A customer reading (COLLECTED or RETURN) also becomes the job's current mileage.
 * Only a caller on the job (jobAccessRule) may write; anyone else gets 404.
 * Specs: docs/superpowers/specs/2026-09-30-dashboard-readings-design.md,
 *        docs/superpowers/specs/2026-10-01-collected-delivered-readings-design.md
 */
const bodySchema = z.discriminatedUnion('role', [
  z.object({ role: z.literal('REPLACEMENT'), checkpoint: z.enum(['HANDOVER', 'RETURN']), reading: readingInputSchema }),
  z.object({
    role: z.literal('USER'),
    checkpoint: z.enum(['COLLECTED', 'RETURN']),
    reading: readingInputSchema,
    /** The visit the reading was taken for (device-captured; a queued item may replay after the pair closed). */
    visitSeq: z.number().int().min(1).nullish(),
  }),
]);

interface JobRow extends JobAccessRow {
  vehicle_number: string | null;
  replacement_vehicle: string | null;
  veh_last_servicing_mileage: string | null;
  rpl_last_servicing_mileage: string | null;
  handover_km: number | null;
}

const belowService = (km: number) =>
  NextResponse.json(
    { success: false, error: `Mileage cannot be less than the last servicing mileage (${formatKm(km)} km)`, code: 'MILEAGE_BELOW_SERVICE' },
    { status: 400 },
  );

type Pool = Awaited<ReturnType<typeof getPool>>;
type Who = { id: string; email: string; fullName?: string | null };

async function saveReplacement(pool: Pool, id: string, job: JobRow, checkpoint: 'HANDOVER' | 'RETURN', reading: ReadingInput, who: Who) {
  const plate = (job.replacement_vehicle ?? '').trim();
  if (!plate) {
    return NextResponse.json({ success: false, error: 'This job has no replacement vehicle', code: 'NO_REPLACEMENT' }, { status: 409 });
  }
  const lastServiceKm = parseMileage(job.rpl_last_servicing_mileage);
  if (lastServiceKm != null && reading.odometer < lastServiceKm) return belowService(lastServiceKm);
  if (checkpoint === 'RETURN' && job.handover_km != null && reading.odometer < job.handover_km) {
    return NextResponse.json(
      { success: false, error: `Mileage cannot be less than at handover (${formatKm(job.handover_km)} km)`, code: 'MILEAGE_BELOW_HANDOVER' },
      { status: 400 },
    );
  }
  const outcome = await saveReading(pool, {
    jobId: id, visitSeq: null, role: 'REPLACEMENT', checkpoint, vehicleNo: plate, input: reading,
    mobileUserId: who.id, capturedBy: who.fullName || who.email,
  });
  return NextResponse.json({ success: true, data: { saved: true, deduped: outcome === 'DUPLICATE' } });
}

/**
 * Which visit the reading belongs to: the device-captured `visitSeq` when it
 * is one of the caller's pairs (open or since completed — a queued reading
 * may replay after Completed Job); else the caller's first outstanding pair
 * (same rule as /start); null on a legacy job with no pairs.
 */
function resolveVisitSeq(scopes: string | null, who: Who, requested: number | null | undefined): number | null {
  const name = (who.fullName ?? '').trim().toLowerCase();
  const email = who.email.trim().toLowerCase();
  const mine = normalizeWorkshopScopes(scopes).filter((p) => pairIsMine(p, name, email));
  if (requested != null && mine.some((p) => p.seq === requested)) return requested;
  return mine.find((p) => p.completed !== true && p.unsuccessful !== true)?.seq ?? null;
}

async function saveCustomer(
  pool: Pool, id: string, job: JobRow, checkpoint: 'COLLECTED' | 'RETURN', reading: ReadingInput, visitSeq: number | null | undefined, who: Who,
) {
  const lastServiceKm = parseMileage(job.veh_last_servicing_mileage);
  if (lastServiceKm != null && reading.odometer < lastServiceKm) return belowService(lastServiceKm);
  const capturedBy = who.fullName || who.email;
  const outcome = await saveReading(pool, {
    jobId: id, visitSeq: resolveVisitSeq(job.workshop_scopes, who, visitSeq), role: 'USER', checkpoint,
    vehicleNo: job.vehicle_number, input: reading, mobileUserId: who.id, capturedBy,
  });
  if (outcome === 'SAVED') {
    // The customer vehicle's odometer is the job's current mileage (same as a Start reading).
    await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .input('km', sql.Int, reading.odometer)
      .input('by', sql.NVarChar(255), capturedBy.slice(0, 255))
      .query(`UPDATE fc_detailing_jobs SET current_mileage = @km, current_mileage_at = GETDATE(), current_mileage_by = @by, updated_at = GETDATE() WHERE id = @id`);
  }
  return NextResponse.json({ success: true, data: { saved: true, deduped: outcome === 'DUPLICATE' } });
}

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

    const pool = await getPool();
    const jobRes = await bindJobAccessCaller(pool.request(), mobileUser)
      .input('id', sql.NVarChar(100), id)
      .query<JobRow>(`
        SELECT j.vehicle_number, j.replacement_vehicle, ${JOB_ACCESS_COLUMNS},
               flv.last_servicing_mileage AS veh_last_servicing_mileage,
               flr.last_servicing_mileage AS rpl_last_servicing_mileage,
               (SELECT TOP 1 r.odometer_km FROM fc_vehicle_readings r
                WHERE r.job_id = j.id AND r.role = 'REPLACEMENT' AND r.stage = 'HANDOVER'
                ORDER BY r.captured_at DESC) AS handover_km
        FROM fc_detailing_jobs j
        LEFT JOIN fc_fleet_listing flv ON flv.vehicle_no = j.vehicle_number
        LEFT JOIN fc_fleet_listing flr ON flr.vehicle_no = j.replacement_vehicle
        WHERE j.id = @id
      `);
    const job = jobRes.recordset[0];
    if (!job || !isCallerAssignedToJob(job, mobileUser)) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }

    const body = parsed.data;
    return body.role === 'USER'
      ? saveCustomer(pool, id, job, body.checkpoint, body.reading, body.visitSeq, mobileUser)
      : saveReplacement(pool, id, job, body.checkpoint, body.reading, mobileUser);
  } catch (error) {
    console.error('[mobile vehicle-reading] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to save the dashboard check' }, { status: 500 });
  }
}
