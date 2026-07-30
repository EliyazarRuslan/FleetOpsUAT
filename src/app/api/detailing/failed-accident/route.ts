import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/server/db';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';

/**
 * POST /api/detailing/failed-accident
 *
 * A workshop visit was marked FAILED because of an ACCIDENT — replicate the
 * detailing job into Recoveries as an OPEN accident case so the recovery
 * team picks it up. The case links back to the source job via
 * source_detailing_job_id; Recoveries renders the source job's details
 * read-only with an editable Workshop & Job Scope.
 *
 * Idempotent-ish: an OPEN accident case already linked to this job is
 * returned instead of creating a duplicate (repeat ACCIDENT clicks on other
 * pairs don't stack cases).
 */

const bodySchema = z.object({
  jobId: z.string().min(1).max(100),
  reason: z.string().min(3).max(400),
  workshop: z.string().max(255).optional().default(''),
  scope: z.string().max(500).optional().default(''),
});

type JobRow = {
  vehicle_number: string | null;
  vehicle_model: string | null;
  address: string | null;
  username: string | null;
  contact_number: string | null;
  company: string | null;
  job_pic: string | null;
  detail_id: string | null;
};

export async function POST(request: NextRequest) {
  try {
    await requireModuleAction(request, 'detailing', 'failed-accident');

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid body' },
        { status: 400 },
      );
    }
    const { jobId, reason, workshop, scope } = parsed.data;

    const pool = await getReadPool();
    const jobResult = await pool
      .request()
      .input('id', sql.NVarChar(100), jobId)
      .query<JobRow>(`
        SELECT TOP 1 vehicle_number, vehicle_model, address, username,
               contact_number, company, job_pic, detail_id
        FROM fc_detailing_jobs WHERE id = @id
      `);
    const job = jobResult.recordset[0];
    if (!job) {
      return NextResponse.json({ success: false, error: 'Detailing job not found' }, { status: 404 });
    }

    const plate = (job.vehicle_number ?? '').trim();
    if (!plate) {
      return NextResponse.json(
        { success: false, error: 'Detailing job has no vehicle number' },
        { status: 400 },
      );
    }

    // Resolve the Vehicle row — breakdown_cases.vehicle_id is a hard FK.
    const vehicle = await db.vehicle.findFirst({
      where: { vehicleNumber: plate },
      select: { id: true },
    });
    if (!vehicle) {
      return NextResponse.json(
        { success: false, error: `Vehicle ${plate} not found in the vehicle master` },
        { status: 404 },
      );
    }

    // One OPEN accident case per source job — return the existing one.
    const existing = await db.breakdownCase.findFirst({
      where: { sourceDetailingJobId: jobId, status: 'OPEN' },
      select: { id: true },
    });
    if (existing) {
      return NextResponse.json({ success: true, data: { id: existing.id, existed: true } });
    }

    const visitText = [workshop.trim(), scope.trim()].filter(Boolean).join(' — ');
    const created = await db.breakdownCase.create({
      data: {
        vehicleId: vehicle.id,
        status: 'OPEN',
        severity: 'HIGH',
        incidentType: 'ACCIDENT',
        urgency: 'URGENT',
        towRequired: false,
        summary: `Accident during detailing visit${visitText ? ` (${visitText})` : ''}: ${reason}`.slice(0, 500),
        location: job.address,
        customerName: job.username,
        customerPhone: job.contact_number,
        assignedCce: (job.job_pic ?? '').trim() || null,
        sourceDetailingJobId: jobId,
      },
      select: { id: true },
    });

    return NextResponse.json({ success: true, data: { id: created.id, existed: false } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[failed-accident] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to replicate the job into Recoveries' },
      { status: 500 },
    );
  }
}
