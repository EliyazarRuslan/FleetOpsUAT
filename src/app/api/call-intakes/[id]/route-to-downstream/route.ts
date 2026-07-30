import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';

const CCE_SIDE_ROLES = ['cce', 'customer_service', 'super_admin', 'branch_manager'] as const;

// Mirrors JOB_TYPES in src/app/api/jobs/route.ts. Kept locally to avoid cross-route import.
const JOB_TYPES = [
  'OPEN_RENTAL', 'CLOSE_RENTAL', 'REPLACEMENT_DELIVERY', 'WORKSHOP_SEND',
  'LTA_INSPECTION', 'SERVICING', 'BREAKDOWN_RESPONSE', 'RECOVERY',
  'WASH', 'EXCHANGE', 'TEST_DRIVE', 'AD_HOC', 'DETAILING', 'QC_INSPECTION',
  'COLLECTION', 'DELIVERY', 'REPLACEMENT',
  'OPEN_RENTAL_HANDOFF', 'SELF_COLLECT_PREP',
] as const;

const bodySchema = z.object({
  jobType: z.enum(JOB_TYPES).optional(),
  jobTitle: z.string().max(255).optional(),
  jobBranchCode: z.string().max(50).optional(),
  scheduledStartAt: z.iso.datetime().optional(),
  scheduledEndAt: z.iso.datetime().optional(),
  breakdownSummary: z.string().max(500).optional(),
  incidentType: z.enum(['ACCIDENT', 'BREAKDOWN']).optional(),
  towRequired: z.boolean().optional(),
});

type Intake = {
  id: string;
  status: string;
  classification: string | null;
  urgency: string | null;
  vehicle_id: string | null;
  customer_name: string | null;
  summary: string | null;
  outcome_job_id: string | null;
  outcome_breakdown_id: string | null;
};

function priorityFromUrgency(urgency: string | null): 'URGENT' | 'HIGH' | 'NORMAL' {
  if (urgency === 'URGENT') return 'URGENT';
  return 'NORMAL';
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'call-intakes', 'route-downstream', { legacyRoles: [...CCE_SIDE_ROLES] });
    const { id } = await params;

    const body = (await request.json().catch(() => ({}))) ?? {};
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const data = parsed.data;

    const pool = await getPool();
    const intakeRes = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        SELECT id, status, classification, urgency, vehicle_id, customer_name,
               summary, outcome_job_id, outcome_breakdown_id
        FROM fc_call_intakes WHERE id = @id
      `);
    const intake = intakeRes.recordset[0] as Intake | undefined;
    if (!intake) {
      return NextResponse.json({ success: false, error: 'Call intake not found' }, { status: 404 });
    }
    if (!intake.classification) {
      return NextResponse.json({ success: false, error: 'Intake must be classified first' }, { status: 400 });
    }

    // Idempotent: return existing downstream reference.
    if (intake.outcome_job_id) {
      return NextResponse.json({
        success: true,
        data: { intakeId: intake.id, downstream: { type: 'JOB', id: intake.outcome_job_id, existing: true } },
      });
    }
    if (intake.outcome_breakdown_id) {
      return NextResponse.json({
        success: true,
        data: { intakeId: intake.id, downstream: { type: 'BREAKDOWN', id: intake.outcome_breakdown_id, existing: true } },
      });
    }

    if (intake.classification === 'RECOVERY') {
      if (!intake.vehicle_id) {
        return NextResponse.json({ success: false, error: 'RECOVERY requires intake.vehicleId' }, { status: 400 });
      }
      const breakdownId = randomUUID();
      const summary = (data.breakdownSummary ?? intake.summary ?? '').toString().slice(0, 500) || 'Breakdown reported via call intake';
      const urgency = intake.urgency ?? 'URGENT';
      const severity = urgency === 'URGENT' ? 'HIGH' : 'NORMAL';
      const incidentType = data.incidentType ?? 'BREAKDOWN';
      const towRequired = data.towRequired ?? false;

      await pool.request()
        .input('id', sql.NVarChar(100), breakdownId)
        .input('vehicleId', sql.NVarChar(100), intake.vehicle_id)
        .input('reportedBy', sql.Int, user.userId)
        .input('summary', sql.NVarChar(500), summary)
        .input('severity', sql.NVarChar(32), severity)
        .input('towRequired', sql.Bit, towRequired ? 1 : 0)
        .input('incidentType', sql.NVarChar(32), incidentType)
        .input('urgency', sql.NVarChar(32), urgency)
        .input('assignedTo', sql.Int, user.userId)
        .input('assignedCce', sql.NVarChar(100), user.email)
        .query(`
          INSERT INTO breakdown_cases (
            id, vehicle_id, reported_by_user_id, status, severity, summary,
            tow_required, reported_at, incident_type, urgency, assigned_to, assigned_cce,
            created_at, updated_at
          ) VALUES (
            @id, @vehicleId, @reportedBy, 'OPEN', @severity, @summary,
            @towRequired, GETDATE(), @incidentType, @urgency, @assignedTo, @assignedCce,
            GETDATE(), GETDATE()
          )
        `);

      const updated = await pool.request()
        .input('id', sql.NVarChar(100), intake.id)
        .input('breakdownId', sql.NVarChar(100), breakdownId)
        .query(`
          UPDATE fc_call_intakes
          SET outcome_breakdown_id = @breakdownId, status = 'ROUTED', updated_at = GETDATE()
          OUTPUT INSERTED.*
          WHERE id = @id
        `);

      logActionAudit(user, {
        action: 'UPDATE', module: 'call-intakes', recordTable: 'fc_call_intakes', recordId: intake.id,
        summary: `Routed to BREAKDOWN ${breakdownId} (${severity} severity)`,
      }).catch((e) => console.error('[call-intakes route-to-downstream] audit failed:', e));

      return NextResponse.json({
        success: true,
        data: {
          intakeId: intake.id,
          downstream: { type: 'BREAKDOWN', id: breakdownId },
          intake: updated.recordset[0],
        },
      });
    }

    // Job-style classifications.
    const jobId = randomUUID();
    let jobType: (typeof JOB_TYPES)[number];
    let priority: 'URGENT' | 'HIGH' | 'NORMAL';
    let title: string;
    let isSelfCollect = 0;

    if (intake.classification === 'NON_RECOVERY') {
      if (!data.jobType) {
        return NextResponse.json({ success: false, error: 'jobType is required for NON_RECOVERY' }, { status: 400 });
      }
      jobType = data.jobType;
      priority = priorityFromUrgency(intake.urgency);
      title = data.jobTitle ?? intake.summary ?? `Call intake ${intake.id}`;
    } else if (intake.classification === 'OPEN_RENTAL') {
      jobType = 'OPEN_RENTAL_HANDOFF';
      priority = 'HIGH';
      title = `Open Rental: ${intake.customer_name ?? 'Unknown customer'}`;
    } else if (intake.classification === 'SELF_COLLECT') {
      jobType = 'SELF_COLLECT_PREP';
      priority = 'NORMAL';
      title = data.jobTitle ?? `Self-Collect: ${intake.customer_name ?? 'Unknown customer'}`;
      isSelfCollect = 1;
    } else {
      return NextResponse.json({ success: false, error: `Unsupported classification: ${intake.classification}` }, { status: 400 });
    }

    await pool.request()
      .input('id', sql.NVarChar(100), jobId)
      .input('jobType', sql.NVarChar(50), jobType)
      .input('priority', sql.NVarChar(32), priority)
      .input('title', sql.NVarChar(255), title.slice(0, 255))
      .input('branchCode', sql.NVarChar(50), data.jobBranchCode ?? null)
      .input('scheduledStartAt', sql.DateTime2, data.scheduledStartAt ? new Date(data.scheduledStartAt) : null)
      .input('scheduledEndAt', sql.DateTime2, data.scheduledEndAt ? new Date(data.scheduledEndAt) : null)
      .input('sourceVehicleId', sql.NVarChar(100), intake.vehicle_id)
      .input('createdBy', sql.Int, user.userId)
      .input('isSelfCollect', sql.Bit, isSelfCollect)
      .query(`
        INSERT INTO jobs (
          id, job_type, status, priority, title, scheduled_start_at, scheduled_end_at,
          branch_code, source_vehicle_id, created_by_user_id, is_self_collect,
          created_at, updated_at
        ) VALUES (
          @id, @jobType, 'PENDING', @priority, @title, @scheduledStartAt, @scheduledEndAt,
          @branchCode, @sourceVehicleId, @createdBy, @isSelfCollect,
          GETDATE(), GETDATE()
        )
      `);

    const updated = await pool.request()
      .input('id', sql.NVarChar(100), intake.id)
      .input('jobId', sql.NVarChar(100), jobId)
      .query(`
        UPDATE fc_call_intakes
        SET outcome_job_id = @jobId, status = 'ROUTED', updated_at = GETDATE()
        OUTPUT INSERTED.*
        WHERE id = @id
      `);

    logActionAudit(user, {
      action: 'UPDATE', module: 'call-intakes', recordTable: 'fc_call_intakes', recordId: intake.id,
      summary: `Routed to JOB ${jobId} (${jobType})`,
    }).catch((e) => console.error('[call-intakes route-to-downstream] audit failed:', e));

    return NextResponse.json({
      success: true,
      data: {
        intakeId: intake.id,
        downstream: { type: 'JOB', id: jobId, jobType, priority },
        intake: updated.recordset[0],
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[call-intakes] route-to-downstream error', error);
    return NextResponse.json({ success: false, error: 'Failed to route intake' }, { status: 500 });
  }
}
