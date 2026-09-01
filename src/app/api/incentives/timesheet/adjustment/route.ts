import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import {
  upsertAdjustment,
  upsertEmployeeProfile,
  saveIncentiveRows,
} from '@/server/timesheet/timesheet';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const MUTATE_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance'];

const clock = z.string().regex(/^\d{2}:\d{2}$/, 'Expected HH:mm');

const adjustmentSchema = z
  .object({
    kind: z.literal('adjustment'),
    email: z.string().trim().toLowerCase().email().max(255),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD')
      .refine((d) => {
        const parsed = new Date(`${d}T00:00:00Z`);
        return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === d;
      }, 'Not a real calendar date'),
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
  email: z.string().trim().toLowerCase().email().max(255),
  employeeCode: z.string().trim().max(50).nullable().optional(),
  department: z.string().trim().max(100).nullable().optional(),
  satGroup: z.string().trim().max(10).nullable().optional(),
});

const incentiveRowsSchema = z.object({
  kind: z.literal('incentive-rows'),
  email: z.string().trim().toLowerCase().email().max(255),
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

const bodySchema = z.discriminatedUnion('kind', [adjustmentSchema, profileSchema, incentiveRowsSchema]);

/**
 * PUT /api/incentives/timesheet/adjustment
 *
 * Upserts either a per-day manual adjustment (attach-out, limo, overrides) or
 * an employee payroll profile (code + department) — the figures the mobile
 * reports cannot supply.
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

    if (body.kind === 'profile') {
      await upsertEmployeeProfile({
        email: body.email,
        employeeCode: body.employeeCode ?? null,
        department: body.department ?? null,
        satGroup: body.satGroup ?? null,
        updatedByUserId: user.userId,
      });
    } else if (body.kind === 'incentive-rows') {
      await saveIncentiveRows({
        email: body.email,
        month: body.month,
        category: body.category,
        rows: body.rows,
        updatedByUserId: user.userId,
      });
    } else {
      await upsertAdjustment({ ...body, updatedByUserId: user.userId });
    }

    const auditTable =
      body.kind === 'profile'
        ? 'fc_employee_profiles'
        : body.kind === 'incentive-rows'
          ? 'fc_timesheet_incentive_rows'
          : 'fc_timesheet_adjustments';
    logActionAudit(user, {
      action: 'UPDATE',
      module: 'incentives',
      recordTable: auditTable,
      recordId:
        body.kind === 'profile'
          ? body.email
          : body.kind === 'incentive-rows'
            ? `${body.email}:${body.month}`
            : `${body.email}:${body.date}`,
      summary:
        body.kind === 'profile'
          ? `Updated employee profile for ${body.email}`
          : body.kind === 'incentive-rows'
            ? `Updated ${body.category.toLowerCase()} incentive rows for ${body.email} (${body.month})`
            : `Updated timesheet adjustment for ${body.email} on ${body.date}`,
    }).catch((e) => console.error('[timesheet adjustment] audit failed:', e));

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[incentives/timesheet/adjustment]', error);
    return NextResponse.json({ success: false, error: 'Failed to save adjustment' }, { status: 500 });
  }
}
