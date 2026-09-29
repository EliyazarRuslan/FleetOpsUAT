import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import {
  upsertAdjustment,
  upsertEmployeeProfile,
  saveIncentiveRows,
} from '@/server/timesheet/timesheet';
import {
  addDeduction,
  deleteDeduction,
  DeductionInputError,
  LEDGER_TARGET_KINDS,
} from '@/server/timesheet/deductions';
import { markFailureReviewed } from '@/server/timesheet/failureReview';
import { pushTimesheetUpdated } from '@/server/events';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const MUTATE_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance'];

const clock = z.string().regex(/^\d{2}:\d{2}$/, 'Expected HH:mm');
const email = z.string().trim().toLowerCase().email().max(255);
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD')
  .refine((d) => {
    const parsed = new Date(`${d}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === d;
  }, 'Not a real calendar date');

const adjustmentSchema = z
  .object({
    kind: z.literal('adjustment'),
    email,
    date: isoDate,
    attachOutAmount: z.number().min(0).max(10000).optional(),
    limoAmount: z.number().min(0).max(10000).optional(),
    tripsAmountOverride: z.number().min(0).max(100000).nullable().optional(),
    lessStandbyHours: z.number().min(0).max(24).optional(),
    startOverride: clock.nullable().optional(),
    endOverride: clock.nullable().optional(),
    remarks: z.string().trim().max(500).nullable().optional(),
    incentiveDeduction: z.number().min(0).max(100000).nullable().optional(),
    deductionRemarks: z.string().trim().max(500).nullable().optional(),
  })
  .refine(
    (b) => !b.startOverride || !b.endOverride || b.startOverride < b.endOverride,
    { message: 'Start override must be before end override', path: ['endOverride'] },
  );

const profileSchema = z.object({
  kind: z.literal('profile'),
  email,
  employeeCode: z.string().trim().max(50).nullable().optional(),
  department: z.string().trim().max(100).nullable().optional(),
  satGroup: z.string().trim().max(10).nullable().optional(),
});

const incentiveRowsSchema = z.object({
  kind: z.literal('incentive-rows'),
  email,
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Expected YYYY-MM'),
  category: z.enum(['DETAILING', 'RECOVERY']),
  rows: z
    .array(
      z.object({
        incentiveType: z.string().trim().min(1).max(100),
        amountCcr: z.number().min(0).max(100000).nullable(),
        amountAdmin: z.number().min(0).max(100000).nullable(),
      }),
    )
    .max(30),
});

/** Add a deduction against one receipt line (Earnings Ledger). */
const deductionSchema = z.object({
  kind: z.literal('deduction'),
  email,
  date: isoDate,
  // 'DAY' rows only come from the legacy migration — new deductions must name a line.
  targetKind: z.enum(LEDGER_TARGET_KINDS.filter((k) => k !== 'DAY') as [string, ...string[]]),
  /** report id for JOB, DETAILING/RECOVERY for DAILY_WD/SATURDAY, omitted otherwise. */
  targetRef: z.string().trim().min(1).max(120).nullable().optional(),
  amount: z.number().positive().max(100000),
  remarks: z.string().trim().min(1, 'A reason is required').max(500),
});

const deductionDeleteSchema = z.object({
  kind: z.literal('deduction-delete'),
  email,
  id: z.number().int().positive(),
});

/** CCE reviewed a failed visit's pay line and let it stand (paid unless deducted). */
const failureReviewSchema = z.object({
  kind: z.literal('failure-review'),
  email,
  reportId: z.string().trim().min(1).max(100),
});

const bodySchema = z.discriminatedUnion('kind', [
  adjustmentSchema,
  profileSchema,
  incentiveRowsSchema,
  deductionSchema,
  deductionDeleteSchema,
  failureReviewSchema,
]);

type Body = z.infer<typeof bodySchema>;
type Actor = { userId: number; email: string; fullName?: string };

/** What the audit log and the socket event need to know about one mutation. */
interface Outcome {
  action: 'CREATE' | 'UPDATE' | 'DELETE';
  table: string;
  recordId: string;
  summary: string;
  month: string;
  fieldName?: string;
  oldValue?: string;
  newValue?: string;
}

class NotFound extends Error {}

async function applyMutation(body: Body, user: Actor): Promise<Outcome> {
  switch (body.kind) {
    case 'profile':
      await upsertEmployeeProfile({
        email: body.email,
        employeeCode: body.employeeCode ?? null,
        department: body.department ?? null,
        satGroup: body.satGroup ?? null,
        updatedByUserId: user.userId,
      });
      return {
        action: 'UPDATE', table: 'fc_employee_profiles', recordId: body.email, month: '',
        summary: `Updated employee profile for ${body.email}`,
      };
    case 'incentive-rows':
      await saveIncentiveRows({ ...body, updatedByUserId: user.userId });
      return {
        action: 'UPDATE', table: 'fc_timesheet_incentive_rows', recordId: `${body.email}:${body.month}`,
        month: body.month,
        summary: `Updated ${body.category.toLowerCase()} incentive rows for ${body.email} (${body.month})`,
      };
    case 'deduction': {
      const row = await addDeduction({
        email: body.email,
        date: body.date,
        targetKind: body.targetKind as (typeof LEDGER_TARGET_KINDS)[number],
        targetRef: body.targetRef ?? null,
        amount: body.amount,
        remarks: body.remarks,
        byUserId: user.userId,
        byName: user.fullName || user.email,
      });
      return {
        action: 'CREATE', table: 'fc_timesheet_deductions', recordId: String(row.id), month: body.date.slice(0, 7),
        fieldName: 'deduction',
        newValue: `${row.amount.toFixed(2)} ${row.remarks}`,
        summary: `Deducted $${row.amount.toFixed(2)} from ${row.targetKind}${row.targetRef ? ` ${row.targetRef}` : ''} for ${body.email} on ${body.date}`,
      };
    }
    case 'deduction-delete': {
      const removed = await deleteDeduction(body.id, body.email);
      if (!removed) throw new NotFound('Deduction not found');
      return {
        action: 'DELETE', table: 'fc_timesheet_deductions', recordId: String(removed.id), month: removed.date.slice(0, 7),
        fieldName: 'deduction',
        oldValue: `${removed.amount.toFixed(2)} ${removed.remarks}`,
        summary: `Removed $${removed.amount.toFixed(2)} deduction (${removed.targetKind}) for ${body.email} on ${removed.date}`,
      };
    }
    case 'failure-review': {
      const reviewed = await markFailureReviewed(body.reportId, body.email, user.fullName || user.email);
      if (!reviewed) throw new NotFound('Failed visit not found or already reviewed');
      return {
        action: 'UPDATE', table: 'detailing_reports', recordId: reviewed.reportId, month: reviewed.date.slice(0, 7),
        fieldName: 'failure_reviewed',
        newValue: 'OK',
        summary: `Reviewed failed visit pay line ${reviewed.reportId} for ${body.email} on ${reviewed.date} — kept`,
      };
    }
    default:
      await upsertAdjustment({ ...body, updatedByUserId: user.userId });
      return {
        action: 'UPDATE', table: 'fc_timesheet_adjustments', recordId: `${body.email}:${body.date}`,
        month: body.date.slice(0, 7),
        summary: `Updated timesheet adjustment for ${body.email} on ${body.date}`,
      };
  }
}

/**
 * PUT /api/incentives/timesheet/adjustment
 *
 * Upserts a per-day manual adjustment (attach-out, limo, overrides), an
 * employee payroll profile, one table's incentive rows, or adds / removes a
 * per-line deduction. Every mutation is audited and pushes
 * `timesheet:updated` so an open time record refreshes.
 */
export async function PUT(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'incentives', 'timesheet-edit', {
      legacyRoles: MUTATE_ROLES,
    });

    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid body' },
        { status: 400 },
      );
    }
    const body = parsed.data;
    const outcome = await applyMutation(body, user);

    logActionAudit(user, {
      action: outcome.action,
      module: 'incentives',
      recordTable: outcome.table,
      recordId: outcome.recordId,
      fieldName: outcome.fieldName,
      oldValue: outcome.oldValue,
      newValue: outcome.newValue,
      summary: outcome.summary,
    }).catch((e) => console.error('[timesheet adjustment] audit failed:', e));

    if (outcome.month) pushTimesheetUpdated({ email: body.email, month: outcome.month });

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    if (error instanceof DeductionInputError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    if (error instanceof NotFound) {
      return NextResponse.json({ success: false, error: error.message }, { status: 404 });
    }
    console.error('[incentives/timesheet/adjustment]', error);
    return NextResponse.json({ success: false, error: 'Failed to save adjustment' }, { status: 500 });
  }
}
