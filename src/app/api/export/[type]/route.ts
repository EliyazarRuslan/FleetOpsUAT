import { NextRequest, NextResponse } from 'next/server';
import type { Role } from '@/types/auth';
import { requireRole, AuthError } from '@/lib/auth';
import { db } from '@/server/db';
import { getReadPool } from '@/lib/db';
import { computeServicingAlertLevel } from '@/server/servicing/alertLevel';
import * as XLSX from 'xlsx';

type ExportType =
  | 'fleet'
  | 'jobs'
  | 'workshop'
  | 'servicing'
  | 'breakdowns'
  | 'incentives'
  | 'customer-bills'
  | 'customer-claims'
  | 'recovery'
  | 'traffic-productivity'
  | 'management';

async function exportFleet() {
  const vehicles = await db.vehicle.findMany({
    orderBy: { vehicleNumber: 'asc' },
    include: {
      statuses: { where: { isCurrent: true }, take: 1, select: { code: true, dateOut: true, workshopName: true } },
      override: { select: { cceOwner: true, location: true, workshopPreference: true, notes: true } },
    },
  });

  return vehicles.map((v) => ({
    'Vehicle Number': v.vehicleNumber,
    'Model': v.model,
    'Type': v.vehicleType ?? '',
    'Class': v.vehicleClass ?? '',
    'CCE Owner': v.override?.cceOwner ?? v.cceOwner ?? '',
    'Location': v.override?.location ?? v.location ?? '',
    'Workshop Pref': v.override?.workshopPreference ?? v.workshopPreference ?? '',
    'Status': v.statuses[0]?.code ?? 'No Status',
    'Workshop': v.statuses[0]?.workshopName ?? '',
    'Date Out': v.statuses[0]?.dateOut?.toISOString().slice(0, 10) ?? '',
    'Fleet Source': v.fleetSource,
    'Notes': v.override?.notes ?? '',
  }));
}

async function exportJobs() {
  const jobs = await db.job.findMany({
    orderBy: { scheduledStartAt: 'desc' },
    take: 5000,
    include: {
      sourceVehicle: { select: { vehicleNumber: true } },
      replacementVehicle: { select: { vehicleNumber: true } },
    },
  });

  return jobs.map((j) => ({
    'Title': j.title,
    'Type': j.jobType,
    'Status': j.status,
    'Priority': j.priority,
    'Vehicle': j.sourceVehicle?.vehicleNumber ?? '',
    'Replacement': j.replacementVehicle?.vehicleNumber ?? '',
    'PIC': j.coordinatorName ?? '',
    'Branch': j.branchCode ?? '',
    'Scheduled': j.scheduledStartAt?.toISOString().slice(0, 16) ?? '',
    'Created': j.createdAt.toISOString().slice(0, 16),
  }));
}

async function exportWorkshop() {
  const jobs = await db.workshopJob.findMany({
    orderBy: { checkedInAt: 'desc' },
    take: 1000,
    include: {
      vehicle: { select: { vehicleNumber: true, model: true } },
    },
  });

  const now = Date.now();
  return jobs.map((j) => ({
    'Vehicle': j.vehicle.vehicleNumber,
    'Model': j.vehicle.model,
    'Workshop': j.workshopName,
    'Repair Type': j.repairType,
    'Status': j.status,
    'Days In': Math.floor((now - j.checkedInAt.getTime()) / 86_400_000),
    'Mileage In': j.mileageIn ?? '',
    'Mileage Out': j.mileageOut ?? '',
    'Quote ($)': j.quotationAmount ?? '',
    'Quote Status': j.quotationStatus ?? '',
    'Est. Ready': j.estimatedReadyAt?.toISOString().slice(0, 10) ?? '',
    'Checked In': j.checkedInAt.toISOString().slice(0, 10),
    'Completed': j.completedAt?.toISOString().slice(0, 10) ?? '',
    'Notes': j.notes ?? '',
  }));
}

async function exportServicing() {
  const records = await db.vehicleServicing.findMany({
    include: { vehicle: { select: { vehicleNumber: true, model: true, vehicleType: true, cceOwner: true } } },
    orderBy: { nextServiceDate: 'asc' },
  });

  const now = new Date();
  return records.reduce<Record<string, unknown>[]>((acc, r) => {
    if (!r.nextServiceDate) return acc;
    const alert = computeServicingAlertLevel(r.nextServiceDate!, now);
    acc.push({
      'Vehicle': r.vehicle.vehicleNumber,
      'Model': r.vehicle.model,
      'Type': r.vehicle.vehicleType ?? '',
      'CCE': r.vehicle.cceOwner ?? '',
      'Interval (Mo)': r.intervalMonths ?? '',
      'Interval (KM)': r.intervalKm ?? '',
      'Last Service': r.lastServiceDate?.toISOString().slice(0, 10) ?? '',
      'Last KM': r.lastServiceKm ?? '',
      'Next Service': r.nextServiceDate!.toISOString().slice(0, 10),
      'Next KM': r.nextServiceKm ?? '',
      'Days Until Due': alert.daysUntilDue,
      'Alert Level': alert.label,
      'Workshop': r.workshopName ?? '',
    });
    return acc;
  }, []);
}

async function exportBreakdowns() {
  const cases = await db.breakdownCase.findMany({
    orderBy: { reportedAt: 'desc' },
    take: 1000,
    include: { vehicle: { select: { vehicleNumber: true, model: true } } },
  });

  return cases.map((c) => ({
    'Vehicle': c.vehicle.vehicleNumber,
    'Model': c.vehicle.model,
    'Summary': c.summary,
    'Severity': c.severity,
    'Urgency': c.urgency ?? '',
    'Status': c.status,
    'Location': c.location ?? '',
    'Tow Required': c.towRequired ? 'Yes' : 'No',
    'Workshop': c.workshopName ?? '',
    'Recovery Team': c.recoveryTeam ?? '',
    'Tow Vendor': c.towVendor ?? '',
    'Recovery Status': c.recoveryStatus ?? '',
    'Claim Type': c.claimType ?? '',
    'Customer': c.customerName ?? '',
    'Reported': c.reportedAt.toISOString().slice(0, 16),
    'Resolved': c.resolvedAt?.toISOString().slice(0, 16) ?? '',
  }));
}

function toIso(value: unknown, len: 10 | 16 = 10): string {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value as string);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, len);
}

async function exportIncentives() {
  const pool = await getReadPool();
  const result = await pool.request().query(`
    SELECT TOP 5000 driver_name, role, job_type, amount, status,
           period_month, earned_at, approved_at, paid_at, source_ref
    FROM fc_incentives
    ORDER BY earned_at DESC
  `);

  return result.recordset.map((r: Record<string, unknown>) => ({
    'Driver': r.driver_name ? String(r.driver_name) : '',
    'Role': r.role ? String(r.role) : '',
    'Job Type': r.job_type ? String(r.job_type) : '',
    'Amount': r.amount != null ? Number(r.amount) : '',
    'Status': r.status ? String(r.status) : '',
    'Period': r.period_month ? String(r.period_month) : '',
    'Earned': toIso(r.earned_at),
    'Approved': toIso(r.approved_at),
    'Paid': toIso(r.paid_at),
    'Source Ref': r.source_ref ? String(r.source_ref) : '',
  }));
}

async function exportCustomerBills() {
  const bills = await db.customerBill.findMany({
    orderBy: { createdAt: 'desc' },
    take: 5000,
  });

  return bills.map((b) => ({
    'Bill Ref': b.billRef,
    'Customer Code': b.customerCode,
    'Customer': b.customerName,
    'Status': b.status,
    'Subtotal': Number(b.subtotal),
    'Tax': Number(b.taxAmount),
    'Total': Number(b.totalAmount),
    'Submitted': b.submittedAt?.toISOString().slice(0, 16) ?? '',
    'Approved': b.approvedAt?.toISOString().slice(0, 16) ?? '',
    'Billed': b.billedAt?.toISOString().slice(0, 16) ?? '',
    'Paid': b.paidAt?.toISOString().slice(0, 16) ?? '',
    'Created': b.createdAt.toISOString().slice(0, 16),
  }));
}

async function exportCustomerClaims() {
  const claims = await db.customerClaim.findMany({
    orderBy: { createdAt: 'desc' },
    take: 5000,
  });

  return claims.map((c) => ({
    'Claim Ref': c.claimRef,
    'Category': c.category,
    'Customer': c.customerName ?? '',
    'Claimant': c.claimantName ?? '',
    'Amount': Number(c.amount),
    'Status': c.status,
    'Source': c.source,
    'Vehicle': c.vehicleId ?? '',
    'Reviewed': c.reviewedAt?.toISOString().slice(0, 16) ?? '',
    'Created': c.createdAt.toISOString().slice(0, 16),
  }));
}

async function exportRecovery() {
  const cases = await db.breakdownCase.findMany({
    orderBy: { reportedAt: 'desc' },
    take: 1000,
    include: { vehicle: { select: { vehicleNumber: true } } },
  });

  return cases.map((c) => {
    const hrsToRecover =
      c.resolvedAt && c.reportedAt
        ? Math.round(((c.resolvedAt.getTime() - c.reportedAt.getTime()) / 3_600_000) * 10) / 10
        : '';
    return {
      'Vehicle': c.vehicle.vehicleNumber,
      'Incident Type': c.incidentType ?? '',
      'Urgency': c.urgency ?? '',
      'Recovery Team': c.recoveryTeam ?? '',
      'Tow Vendor': c.towVendor ?? '',
      'Recovery Status': c.recoveryStatus ?? '',
      'Severity': c.severity,
      'Reported': c.reportedAt.toISOString().slice(0, 16),
      'Resolved': c.resolvedAt?.toISOString().slice(0, 16) ?? '',
      'Hrs to Recover': hrsToRecover,
    };
  });
}

async function exportTrafficProductivity() {
  const pool = await getReadPool();
  const result = await pool.request().query(`
    SELECT TOP 1000
           j.coordinator_name AS driver,
           COUNT(*) AS total_jobs,
           SUM(CASE WHEN j.status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed,
           ISNULL(inc.earned, 0) AS incentive_earned
    FROM jobs j
    LEFT JOIN (
      SELECT driver_name, SUM(amount) AS earned
      FROM fc_incentives
      GROUP BY driver_name
    ) inc ON inc.driver_name = j.coordinator_name
    WHERE j.coordinator_name IS NOT NULL AND j.coordinator_name <> ''
    GROUP BY j.coordinator_name, inc.earned
    ORDER BY total_jobs DESC
  `);

  return result.recordset.map((r: Record<string, unknown>) => {
    const total = Number(r.total_jobs ?? 0);
    const completed = Number(r.completed ?? 0);
    return {
      'Driver': r.driver ? String(r.driver) : '',
      'Total Jobs': total,
      'Completed': completed,
      'Completion %': total > 0 ? Math.round((completed / total) * 1000) / 10 : 0,
      'Incentive Earned': Number(r.incentive_earned ?? 0),
    };
  });
}

async function exportManagement(): Promise<{ name: string; rows: Record<string, unknown>[] }[]> {
  const pool = await getReadPool();

  const [runRateResult, costResult, jobStatusResult, vehicleStatusResult] = await Promise.all([
    pool.request().query(`
      SELECT FORMAT(created_at, 'yyyy-MM') AS month, COUNT(*) AS jobs
      FROM jobs
      WHERE created_at >= DATEADD(month, -12, GETDATE())
      GROUP BY FORMAT(created_at, 'yyyy-MM')
      ORDER BY month ASC
    `),
    pool.request().query(`
      SELECT
        (SELECT ISNULL(SUM(amount), 0) FROM fc_customer_charges) AS charges_total,
        (SELECT ISNULL(SUM(cost_amount), 0) FROM fc_tow_dispatches) AS tow_total,
        (SELECT ISNULL(SUM(quotation_amount), 0) FROM workshop_jobs) AS workshop_total
    `),
    pool.request().query(`
      SELECT status, COUNT(*) AS count
      FROM jobs
      GROUP BY status
      ORDER BY count DESC
    `),
    pool.request().query(`
      SELECT code AS status, COUNT(*) AS count
      FROM vehicle_statuses
      WHERE is_current = 1
      GROUP BY code
      ORDER BY count DESC
    `),
  ]);

  const runRate = runRateResult.recordset.map((r: Record<string, unknown>) => ({
    'Month': r.month ? String(r.month) : '',
    'Jobs': Number(r.jobs ?? 0),
  }));

  const cost = (() => {
    const c = costResult.recordset[0] ?? {};
    return [
      { 'Category': 'Customer Charges', 'Total': Number(c.charges_total ?? 0) },
      { 'Category': 'Tow Dispatches', 'Total': Number(c.tow_total ?? 0) },
      { 'Category': 'Workshop Quotations', 'Total': Number(c.workshop_total ?? 0) },
    ];
  })();

  const status = [
    ...jobStatusResult.recordset.map((r: Record<string, unknown>) => ({
      'Domain': 'Job',
      'Status': r.status ? String(r.status) : '',
      'Count': Number(r.count ?? 0),
    })),
    ...vehicleStatusResult.recordset.map((r: Record<string, unknown>) => ({
      'Domain': 'Vehicle',
      'Status': r.status ? String(r.status) : '',
      'Count': Number(r.count ?? 0),
    })),
  ];

  return [
    { name: 'RunRate', rows: runRate },
    { name: 'Cost', rows: cost },
    { name: 'Status', rows: status },
  ];
}

const EXPORTERS: Record<
  Exclude<ExportType, 'management'>,
  () => Promise<Record<string, unknown>[]>
> = {
  fleet: exportFleet,
  jobs: exportJobs,
  workshop: exportWorkshop,
  servicing: exportServicing,
  breakdowns: exportBreakdowns,
  incentives: exportIncentives,
  'customer-bills': exportCustomerBills,
  'customer-claims': exportCustomerClaims,
  recovery: exportRecovery,
  'traffic-productivity': exportTrafficProductivity,
};

/** Per-type allowed roles. Finance-flavored exports add 'finance'. */
const BASE_ROLES: Role[] = ['super_admin', 'branch_manager'];
const FINANCE_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance'];
const TYPE_ROLES: Record<ExportType, Role[]> = {
  fleet: BASE_ROLES,
  jobs: BASE_ROLES,
  workshop: BASE_ROLES,
  servicing: BASE_ROLES,
  breakdowns: BASE_ROLES,
  recovery: BASE_ROLES,
  'traffic-productivity': BASE_ROLES,
  incentives: FINANCE_ROLES,
  'customer-bills': FINANCE_ROLES,
  'customer-claims': FINANCE_ROLES,
  management: FINANCE_ROLES,
};

function sheetName(name: string): string {
  // Excel sheet names: max 31 chars, no special chars; keep it readable.
  return name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ type: string }> },
) {
  try {
    const { type } = await params;
    const exportType = type as ExportType;
    const allowedRoles = TYPE_ROLES[exportType];
    if (!allowedRoles) {
      return NextResponse.json({ success: false, error: `Unknown export type: ${type}` }, { status: 400 });
    }

    await requireRole(request, allowedRoles);

    const wb = XLSX.utils.book_new();

    if (exportType === 'management') {
      const sheets = await exportManagement();
      for (const sheet of sheets) {
        const ws = XLSX.utils.json_to_sheet(sheet.rows);
        XLSX.utils.book_append_sheet(wb, ws, sheetName(sheet.name));
      }
    } else {
      const rows = await EXPORTERS[exportType]();
      const ws = XLSX.utils.json_to_sheet(rows);
      XLSX.utils.book_append_sheet(
        wb,
        ws,
        sheetName(type.charAt(0).toUpperCase() + type.slice(1)),
      );
    }

    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    const filename = `fleetops_${type}_${new Date().toISOString().slice(0, 10)}.xlsx`;

    return new NextResponse(buffer, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Export failed' }, { status: 500 });
  }
}
