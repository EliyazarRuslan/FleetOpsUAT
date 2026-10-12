import { NextRequest, NextResponse } from 'next/server';
import type { Role } from '@/types/auth';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { db } from '@/server/db';
import { getReadPool } from '@/lib/db';
import { sgDateString, sgTimestampMinute, todaySg } from '@/lib/sgTime';
import { computeServicingAlertLevel } from '@/server/servicing/alertLevel';
import { monthRange } from '@/lib/breakdownRoster/rotation';
import { buildPayout } from '@/server/breakdownRoster/payout';
import { listDays } from '@/server/breakdownRoster/days';
import { loadCrew } from '@/server/breakdownRoster/crew';
import { loadHolidaySet } from '@/server/breakdownRoster/holidays';
import { payoutSheetRows, rosterSheetRows } from '@/server/breakdownRoster/payoutExport';
import { parseWindow, WindowError } from '@/server/managementDashboard/filters';
import { cached } from '@/server/managementDashboard/cache';
import { loadDailyJobs } from '@/server/managementDashboard/jobs';
import { loadCce } from '@/server/managementDashboard/cce';
import { loadCrew as loadDashCrew } from '@/server/managementDashboard/crew';
import { loadIncentives } from '@/server/managementDashboard/incentives';
import { cceSheets, crewSheets, incentivesSheets, jobsSheets } from '@/lib/managementDashboard/exportSheets';
import type { ExportSheet } from '@/lib/managementDashboard/exportSheets';
import type { Window } from '@/lib/managementDashboard/types';
import { objectsToRows, writeWorkbook, type SheetSpec } from '@/lib/spreadsheet';
import { RENTAL_SECTION_SQL_LIST } from '@/lib/rentalState';
import {
  CompletedFilterError,
  exportCompletedRecoveries,
  parseCompletedRecoveryFilters,
} from '@/server/recoveries/completedRecoveries';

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
  | 'open-rentals'
  | 'close-rentals'
  | 'vouchers'
  | 'customer-charges'
  | 'quotations'
  | 'replacements'
  | 'lta-inspections'
  | 'customers'
  | 'bookings'
  | 'self-collect'
  | 'wash-jobs'
  | 'job-completed'
  | 'recovery-completed'
  | 'repair-completed'
  | 'cce-followups'
  | 'inspections'
  | 'command-center'
  | 'breakdown-roster-payout'
  | 'mgmt-dash-jobs'
  | 'mgmt-dash-cce'
  | 'mgmt-dash-incentives'
  | 'mgmt-dash-crew';

/** Parameterised export types — dispatched by hand in GET, not via EXPORTERS. */
type ParamExportType =
  | 'breakdown-roster-payout'
  | 'recovery-completed'
  | 'mgmt-dash-jobs'
  | 'mgmt-dash-cce'
  | 'mgmt-dash-incentives'
  | 'mgmt-dash-crew';

/** The four Management Dashboard exports share one window-parsing branch. */
const MGMT_DASH_TYPES = ['mgmt-dash-jobs', 'mgmt-dash-cce', 'mgmt-dash-incentives', 'mgmt-dash-crew'] as const;
type MgmtDashType = (typeof MGMT_DASH_TYPES)[number];
const isMgmtDash = (t: ExportType): t is MgmtDashType => (MGMT_DASH_TYPES as readonly string[]).includes(t);

const MONTH_PARAM = /^\d{4}-(0[1-9]|1[0-2])$/;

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
    'Date Out': v.statuses[0]?.dateOut ? sgDateString(v.statuses[0].dateOut) : '',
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
    'Scheduled': sgTimestampMinute(j.scheduledStartAt),
    'Created': sgTimestampMinute(j.createdAt),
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
    'Est. Ready': j.estimatedReadyAt ? sgDateString(j.estimatedReadyAt) : '',
    'Checked In': sgDateString(j.checkedInAt),
    'Completed': j.completedAt ? sgDateString(j.completedAt) : '',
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
      'Last Service': r.lastServiceDate ? sgDateString(r.lastServiceDate) : '',
      'Last KM': r.lastServiceKm ?? '',
      'Next Service': sgDateString(r.nextServiceDate!),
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
    'Reported': sgTimestampMinute(c.reportedAt),
    'Resolved': sgTimestampMinute(c.resolvedAt),
  }));
}

function toIso(value: unknown, len: 10 | 16 = 10): string {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value as string);
  if (Number.isNaN(d.getTime())) return '';
  // Export sheets are read by Singapore ops, so every stamp is an SGT
  // wall-clock reading of the instant, not a UTC one.
  return len === 10 ? sgDateString(d) : sgTimestampMinute(d);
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
    'Submitted': sgTimestampMinute(b.submittedAt),
    'Approved': sgTimestampMinute(b.approvedAt),
    'Billed': sgTimestampMinute(b.billedAt),
    'Paid': sgTimestampMinute(b.paidAt),
    'Created': sgTimestampMinute(b.createdAt),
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
    'Reviewed': sgTimestampMinute(c.reviewedAt),
    'Created': sgTimestampMinute(c.createdAt),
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
      'Reported': sgTimestampMinute(c.reportedAt),
      'Resolved': sgTimestampMinute(c.resolvedAt),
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
      // This driver's jobs that reached COMPLETED over all of their jobs (cancelled included).
      'Crew completion %': total > 0 ? Math.round((completed / total) * 1000) / 10 : 0,
      'Incentive Earned': Number(r.incentive_earned ?? 0),
    };
  });
}

async function exportOpenRentals() {
  const jobs = await db.job.findMany({
    where: { jobType: 'OPEN_RENTAL_HANDOFF' },
    orderBy: { createdAt: 'desc' },
    take: 5000,
    include: {
      sourceVehicle: { select: { vehicleNumber: true } },
      assignedSalesExec: { select: { fullName: true } },
    },
  });

  return jobs.map((j) => ({
    'Title': j.title,
    'Vehicle': j.sourceVehicle?.vehicleNumber ?? '',
    'Status': j.status,
    'Sales Exec': j.assignedSalesExec?.fullName ?? '',
    // Job has no dedicated "assigned at" timestamp; createdAt is when the
    // handoff job was raised (i.e. assigned to the open-rental desk).
    'Assigned At': sgTimestampMinute(j.createdAt),
    'Accepted At': sgTimestampMinute(j.openRentalAcceptedAt),
  }));
}

async function exportCloseRentals() {
  const jobs = await db.job.findMany({
    where: { jobType: 'CLOSE_RENTAL' },
    orderBy: { createdAt: 'desc' },
    take: 5000,
    include: {
      sourceVehicle: { select: { vehicleNumber: true, model: true } },
    },
  });

  return jobs.map((j) => ({
    'Title': j.title,
    'Vehicle': j.sourceVehicle?.vehicleNumber ?? '',
    'Model': j.sourceVehicle?.model ?? '',
    'Status': j.status,
    'Scheduled End': sgTimestampMinute(j.scheduledEndAt),
    'Created': sgTimestampMinute(j.createdAt),
  }));
}

async function exportVouchers() {
  const vouchers = await db.voucher.findMany({
    orderBy: { issuedAt: 'desc' },
    take: 5000,
    include: { vehicle: { select: { vehicleNumber: true } } },
  });

  return vouchers.map((v) => ({
    'Voucher Ref': v.voucherRef,
    'Type': v.type,
    'Status': v.status,
    'Customer': v.customerName ?? '',
    'Vehicle': v.vehicle?.vehicleNumber ?? '',
    'Amount': v.amount != null ? Number(v.amount) : '',
    'Issued At': sgTimestampMinute(v.issuedAt),
    'Sent At': sgTimestampMinute(v.sentAt),
    'Redeemed At': sgTimestampMinute(v.redeemedAt),
  }));
}

async function exportCustomerCharges() {
  const charges = await db.customerCharge.findMany({
    orderBy: { createdAt: 'desc' },
    take: 5000,
  });

  return charges.map((c) => ({
    'Charge Ref': c.chargeRef,
    'Customer Code': c.customerCode,
    'Customer Name': c.customerName,
    'Category': c.category,
    'Amount': Number(c.amount),
    'Tax': c.taxAmount != null ? Number(c.taxAmount) : '',
    'Status': c.status,
    'Paid At': sgTimestampMinute(c.paidAt),
    'Created': sgTimestampMinute(c.createdAt),
  }));
}

async function exportQuotations() {
  // `quotations` lives on the platform DB, exposed via getPlatformPool — which
  // is an alias of getReadPool (see src/lib/platformdb.ts). Columns verified
  // against src/app/api/quotations/route.ts.
  const pool = await getReadPool();
  const result = await pool.request().query(`
    SELECT TOP 5000 quotation_ref, customer_name, vehicle_regno, wo_num,
           total_amount, status, created_at
    FROM quotations
    ORDER BY created_at DESC
  `);

  return result.recordset.map((r: Record<string, unknown>) => ({
    'Quotation Ref': r.quotation_ref ? String(r.quotation_ref) : '',
    'Customer': r.customer_name ? String(r.customer_name) : '',
    'Vehicle': r.vehicle_regno ? String(r.vehicle_regno) : '',
    'WO#': r.wo_num ? String(r.wo_num) : '',
    'Total': r.total_amount != null ? Number(r.total_amount) : '',
    'Status': r.status ? String(r.status) : '',
    'Created': toIso(r.created_at, 16),
  }));
}

async function exportReplacements() {
  // Raw fc_replacement_pool; Make/Model + Customer derive from fc_fleet_listing
  // the same way the page query does (src/app/api/fleet/replacements/route.ts).
  const pool = await getReadPool();
  const result = await pool.request().query(`
    SELECT TOP 5000
      rp.vehicle,
      COALESCE(self.model, rp.make_model) AS make_model,
      rp.status,
      COALESCE(fl.customer_name, rp.customer) AS customer,
      rp.colour,
      rp.date_out,
      CASE WHEN rp.date_out IS NOT NULL THEN DATEDIFF(day, rp.date_out, GETDATE()) ELSE NULL END AS days_out,
      rp.remarks
    FROM fc_replacement_pool rp
    LEFT JOIN fc_fleet_listing fl ON fl.vehicle_no = rp.replacement_for
    LEFT JOIN fc_fleet_listing self ON self.vehicle_no = rp.vehicle
    ORDER BY rp.allocation, rp.vehicle
  `);

  return result.recordset.map((r: Record<string, unknown>) => ({
    'Vehicle': r.vehicle ? String(r.vehicle) : '',
    'Make/Model': r.make_model ? String(r.make_model) : '',
    'Status': r.status ? String(r.status) : '',
    'Customer': r.customer ? String(r.customer) : '',
    'Colour': r.colour ? String(r.colour) : '',
    'Date Out': r.date_out ? String(r.date_out) : '',
    'Days Out': r.days_out != null ? Number(r.days_out) : '',
    'Remarks': r.remarks ? String(r.remarks) : '',
  }));
}

async function exportLtaInspections() {
  const records = await db.ltaInspection.findMany({
    orderBy: { inspectionOpenDate: 'desc' },
    take: 5000,
    include: { vehicle: { select: { model: true } } },
  });

  return records.map((r) => ({
    'Vehicle': r.vehicleNumber,
    'Model': r.vehicle?.model ?? '',
    'Status': r.status ?? '',
    'Days Left': r.daysLeft ?? '',
    'Due Date': r.inspectionDueDate ? sgDateString(r.inspectionDueDate) : '',
    'Remarks': r.remarks ?? '',
  }));
}

async function exportCustomers() {
  // Raw fc_customers; columns verified against src/app/api/customers/route.ts.
  const pool = await getReadPool();
  const result = await pool.request().query(`
    SELECT TOP 5000 customer_code, customer_name, phone, company_phone, email,
           agreement_count, salesman
    FROM fc_customers
    ORDER BY customer_name
  `);

  return result.recordset.map((r: Record<string, unknown>) => ({
    'Customer Code': r.customer_code ? String(r.customer_code) : '',
    'Name': r.customer_name ? String(r.customer_name) : '',
    'Phone': r.phone ? String(r.phone) : (r.company_phone ? String(r.company_phone) : ''),
    'Email': r.email ? String(r.email) : '',
    'Agreement Count': r.agreement_count != null ? Number(r.agreement_count) : '',
    'Salesman': r.salesman ? String(r.salesman) : '',
  }));
}

async function exportBookings() {
  // Raw bookings table; columns verified against src/app/api/bookings/route.ts.
  const pool = await getReadPool();
  const result = await pool.request().query(`
    SELECT TOP 5000 assetnum, customer_name, start_date, end_date, status, created_at
    FROM bookings
    ORDER BY start_date DESC
  `);

  return result.recordset.map((r: Record<string, unknown>) => ({
    'Asset/Vehicle': r.assetnum ? String(r.assetnum) : '',
    'Customer': r.customer_name ? String(r.customer_name) : '',
    'Start Date': toIso(r.start_date),
    'End Date': toIso(r.end_date),
    'Status': r.status ? String(r.status) : '',
    'Created': toIso(r.created_at, 16),
  }));
}

async function exportSelfCollect() {
  // Self-collect jobs are flagged via Job.isSelfCollect (see prisma schema /
  // src/app/api/jobs). selfCollectReadyAt is the "ready" timestamp.
  const jobs = await db.job.findMany({
    where: { isSelfCollect: true },
    orderBy: { scheduledStartAt: 'desc' },
    take: 5000,
    include: { sourceVehicle: { select: { vehicleNumber: true } } },
  });

  return jobs.map((j) => ({
    'Title': j.title,
    'Vehicle': j.sourceVehicle?.vehicleNumber ?? '',
    'Status': j.status,
    'Scheduled Start': sgTimestampMinute(j.scheduledStartAt),
    'Ready At': sgTimestampMinute(j.selfCollectReadyAt),
    'Priority': j.priority,
  }));
}

async function exportWashJobs() {
  // Wash jobs are Jobs with jobType='WASH'; branchCode reuses as wash vendor and
  // coordinatorName as notes (see src/app/api/wash-jobs/route.ts).
  const jobs = await db.job.findMany({
    where: { jobType: 'WASH' },
    orderBy: { createdAt: 'desc' },
    take: 5000,
    include: { sourceVehicle: { select: { vehicleNumber: true } } },
  });

  return jobs.map((j) => ({
    'Title': j.title,
    'Vehicle': j.sourceVehicle?.vehicleNumber ?? '',
    'Status': j.status,
    'Wash Vendor': j.branchCode ?? '',
    'Notes': j.coordinatorName ?? '',
    'Created': sgTimestampMinute(j.createdAt),
  }));
}

async function exportJobCompleted() {
  // The "Job Completed" module surfaces COMPLETED detailing jobs
  // (fc_detailing_jobs), not Prisma Jobs — see src/app/api/detailing/completed.
  // Completed At = updated_at when COMPLETED; Completed By = completed_by.
  const pool = await getReadPool();
  const result = await pool.request().query(`
    SELECT TOP 5000 job_date, vehicle_number, company, job_pic, job_scope,
           updated_at, completed_by
    FROM fc_detailing_jobs
    WHERE status = 'COMPLETED'
      AND (time_slot IS NULL OR time_slot NOT IN (${RENTAL_SECTION_SQL_LIST}, 'BREAKDOWN'))
      AND (detail_id IS NULL OR detail_id NOT LIKE 'CRSR%')
    ORDER BY updated_at DESC
  `);

  return result.recordset.map((r: Record<string, unknown>) => ({
    'Job Date': r.job_date ? String(r.job_date) : '',
    'Vehicle': r.vehicle_number ? String(r.vehicle_number) : '',
    'Company / Job PIC': [r.company, r.job_pic].filter(Boolean).map(String).join(' / '),
    'Job Scope': r.job_scope ? String(r.job_scope) : '',
    'Completed At': toIso(r.updated_at, 16),
    'Completed By': r.completed_by ? String(r.completed_by) : '',
  }));
}

async function exportRepairCompleted() {
  // Raw fc_accident_cases, "Repair Completed" section — columns verified
  // against src/app/api/repair-completed/route.ts.
  const pool = await getReadPool();
  const result = await pool.request().query(`
    SELECT TOP 5000 vehicle_number, mx_accident_no, date_of_accident, workshop,
           current_customer, days_in_workshop, est_ready_date, date_return_raw
    FROM fc_accident_cases
    WHERE section = 'Repair Completed'
    ORDER BY updated_at DESC, date_of_accident DESC
  `);

  return result.recordset.map((r: Record<string, unknown>) => ({
    'Vehicle': r.vehicle_number ? String(r.vehicle_number) : '',
    'Accident No': r.mx_accident_no ? String(r.mx_accident_no) : '',
    'Date Of Accident': r.date_of_accident ? String(r.date_of_accident) : '',
    'Workshop': r.workshop ? String(r.workshop) : '',
    'Customer': r.current_customer ? String(r.current_customer) : '',
    'Days In WS': r.days_in_workshop != null ? Number(r.days_in_workshop) : '',
    'Est Ready': toIso(r.est_ready_date),
    'Date Return': r.date_return_raw ? String(r.date_return_raw) : '',
  }));
}

async function exportCceFollowups() {
  // cceFollowUp model. "Follow Up To" = owning CCE (cceUser.fullName); "Scope"
  // = the linked entity (job / breakdown / customer); "Assigned To" mirrors the
  // owning CCE — there is no separate assignee field on the model.
  const followUps = await db.cceFollowUp.findMany({
    orderBy: { dueAt: 'asc' },
    take: 5000,
    include: { cceUser: { select: { fullName: true } } },
  });

  return followUps.map((f) => {
    const scope = f.jobId
      ? `Job ${f.jobId}`
      : f.breakdownId
        ? `Breakdown ${f.breakdownId}`
        : f.customerCode
          ? `Customer ${f.customerCode}`
          : '';
    return {
      'Reason': f.reason,
      'Status': f.status,
      'Follow Up To': f.cceUser?.fullName ?? '',
      'Scope': scope,
      'Assigned To': f.cceUser?.fullName ?? '',
      'Created': sgTimestampMinute(f.createdAt),
    };
  });
}

async function exportInspections() {
  // Raw inspections table; columns + users join verified against
  // src/app/api/inspections/route.ts. Vehicle shows the asset number.
  const pool = await getReadPool();
  const result = await pool.request().query(`
    SELECT TOP 5000
      i.vehicle_assetnum, i.vehicle_regno, i.inspection_type, i.status,
      i.inspection_date, i.mileage_reading, i.fuel_level,
      u.full_name AS inspector_name
    FROM inspections i
    LEFT JOIN users u ON u.id = i.inspector_id
    ORDER BY i.created_at DESC
  `);

  return result.recordset.map((r: Record<string, unknown>) => ({
    'Vehicle': r.vehicle_assetnum ? String(r.vehicle_assetnum) : (r.vehicle_regno ? String(r.vehicle_regno) : ''),
    'Type': r.inspection_type ? String(r.inspection_type) : '',
    'Status': r.status ? String(r.status) : '',
    'Inspector': r.inspector_name ? String(r.inspector_name) : '',
    'Inspection Date': toIso(r.inspection_date, 16),
    'Mileage': r.mileage_reading != null ? Number(r.mileage_reading) : '',
    'Fuel': r.fuel_level != null ? String(r.fuel_level) : '',
  }));
}

async function exportCommandCenter() {
  // Command Center board = detailing jobs (fc_detailing_jobs). Columns verified
  // against src/app/api/detailing/route.ts.
  const pool = await getReadPool();
  const result = await pool.request().query(`
    SELECT TOP 5000 job_date, vehicle_number, time_slot, status, job_pic,
           pick_up_by, job_scope
    FROM fc_detailing_jobs
    ORDER BY job_date DESC, slot_order
  `);

  return result.recordset.map((r: Record<string, unknown>) => ({
    'Job Date': r.job_date ? String(r.job_date) : '',
    'Vehicle': r.vehicle_number ? String(r.vehicle_number) : '',
    'Time Slot': r.time_slot ? String(r.time_slot) : '',
    'Status': r.status ? String(r.status) : '',
    'Job PIC': r.job_pic ? String(r.job_pic) : '',
    'Pick Up By': r.pick_up_by ? String(r.pick_up_by) : '',
    'Job Scope': r.job_scope ? String(r.job_scope) : '',
  }));
}

/** Breakdown Roster payout for one calendar month: "Payout <month>" + "Roster <month>". */
async function exportBreakdownRosterPayout(month: string): Promise<Array<{ name: string; rows: Record<string, unknown>[] }>> {
  const { from, to } = monthRange(month);
  const [report, days, crew, holidays] = await Promise.all([
    buildPayout(month),
    listDays(from, to),
    loadCrew(),
    loadHolidaySet(from, to),
  ]);
  return [
    { name: `Payout ${month}`, rows: payoutSheetRows(report) },
    { name: `Roster ${month}`, rows: rosterSheetRows(days, crew, holidays) },
  ];
}

/** One Management Dashboard tab for a resolved window: two sheets per tab. */
/** Same memo keys as the /api/management-dashboard routes, so an export reuses a fresh dashboard load. */
async function exportMgmtDash(type: MgmtDashType, window: Window): Promise<ExportSheet[]> {
  const key = JSON.stringify(window);
  if (type === 'mgmt-dash-jobs') return jobsSheets(await cached(`jobs:${key}`, () => loadDailyJobs(window)));
  if (type === 'mgmt-dash-cce') return cceSheets(await cached(`cce:${key}`, () => loadCce(window)));
  if (type === 'mgmt-dash-incentives') return incentivesSheets(await cached(`incentives:${window.month}`, () => loadIncentives(window)));
  return crewSheets(await cached(`crew:${key}`, () => loadDashCrew(window)));
}

const EXPORTERS: Record<
  Exclude<ExportType, ParamExportType>,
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
  'open-rentals': exportOpenRentals,
  'close-rentals': exportCloseRentals,
  vouchers: exportVouchers,
  'customer-charges': exportCustomerCharges,
  quotations: exportQuotations,
  replacements: exportReplacements,
  'lta-inspections': exportLtaInspections,
  customers: exportCustomers,
  bookings: exportBookings,
  'self-collect': exportSelfCollect,
  'wash-jobs': exportWashJobs,
  'job-completed': exportJobCompleted,
  'repair-completed': exportRepairCompleted,
  'cce-followups': exportCceFollowups,
  inspections: exportInspections,
  'command-center': exportCommandCenter,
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
  'open-rentals': ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  'close-rentals': ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  vouchers: ['super_admin', 'branch_manager', 'cce', 'customer_service', 'finance'],
  'customer-charges': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'finance'],
  quotations: ['super_admin', 'branch_manager', 'customer_service', 'finance'],
  replacements: ['super_admin', 'branch_manager', 'rental_officer', 'customer_service'],
  'lta-inspections': ['super_admin', 'branch_manager', 'rental_officer', 'inspector', 'workshop_staff'],
  customers: ['super_admin', 'branch_manager'],
  bookings: ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  'self-collect': ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  'wash-jobs': ['super_admin', 'branch_manager', 'rental_officer', 'wash_vendor', 'inspector'],
  'job-completed': ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  'recovery-completed': ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  'repair-completed': ['super_admin', 'branch_manager', 'rental_officer', 'workshop_staff', 'inspector'],
  'cce-followups': ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  inspections: ['super_admin', 'branch_manager', 'rental_officer', 'inspector'],
  'command-center': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'traffic_controller'],
  'breakdown-roster-payout': ['super_admin', 'branch_manager', 'cce', 'finance'],
  'mgmt-dash-jobs': FINANCE_ROLES,
  'mgmt-dash-cce': FINANCE_ROLES,
  'mgmt-dash-incentives': FINANCE_ROLES,
  'mgmt-dash-crew': FINANCE_ROLES,
};

/** Access-control module owning each export, so the `export` action is
 *  grantable per role alongside the module it draws its data from. */
const TYPE_MODULES: Record<ExportType, string> = {
  fleet: 'fleet-listing',
  servicing: 'fleet-listing',
  jobs: 'traffic',
  workshop: 'workshop',
  breakdowns: 'recoveries',
  recovery: 'recoveries',
  'traffic-productivity': 'traffic',
  incentives: 'incentives',
  'customer-bills': 'customer-bills',
  'customer-claims': 'customer-charges',
  'customer-charges': 'customer-charges',
  'open-rentals': 'open-rentals',
  'close-rentals': 'close-rentals',
  'job-completed': 'job-completed',
  'recovery-completed': 'recovery-completed',
  'self-collect': 'self-collect',
  bookings: 'bookings',
  'cce-followups': 'cce-followups',
  vouchers: 'vouchers',
  quotations: 'quotations',
  replacements: 'vehicle-availability',
  'lta-inspections': 'lta-inspections',
  customers: 'customers',
  'wash-jobs': 'wash-jobs',
  'repair-completed': 'repair-completed',
  inspections: 'inspections',
  'command-center': 'detailing',
  'breakdown-roster-payout': 'breakdown-roster',
  'mgmt-dash-jobs': 'mgmt-dash-jobs',
  'mgmt-dash-cce': 'mgmt-dash-cce',
  'mgmt-dash-incentives': 'mgmt-dash-incentives',
  'mgmt-dash-crew': 'mgmt-dash-crew',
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

    await requireModuleAction(request, TYPE_MODULES[exportType], 'export', {
      legacyRoles: allowedRoles,
    });

    const sheetSpecs: SheetSpec[] = [];
    let filename = `fleetops_${type}_${todaySg()}.xlsx`;

    if (exportType === 'recovery-completed') {
      const filters = parseCompletedRecoveryFilters(request.nextUrl.searchParams);
      const rows = await exportCompletedRecoveries(filters);
      sheetSpecs.push({ name: 'Recovery Completed', rows: objectsToRows(rows) });
    } else if (isMgmtDash(exportType) || exportType === 'breakdown-roster-payout') {
      let sheets: ExportSheet[];
      if (isMgmtDash(exportType)) {
        const window = parseWindow(request.nextUrl.searchParams, todaySg());
        sheets = await exportMgmtDash(exportType, window);
        filename = `fleetops_${exportType}_${window.from}_${window.to}.xlsx`;
      } else {
        const month = request.nextUrl.searchParams.get('month') ?? '';
        if (!MONTH_PARAM.test(month)) {
          return NextResponse.json({ success: false, error: 'month must be yyyy-mm' }, { status: 400 });
        }
        sheets = await exportBreakdownRosterPayout(month);
        filename = `fleetops_breakdown-roster-payout_${month}.xlsx`;
      }
      for (const sheet of sheets) {
        sheetSpecs.push({ name: sheetName(sheet.name), rows: objectsToRows(sheet.rows) });
      }
    } else {
      const rows = await EXPORTERS[exportType]();
      sheetSpecs.push({
        name: sheetName(type.charAt(0).toUpperCase() + type.slice(1)),
        rows: objectsToRows(rows),
      });
    }

    const buffer = await writeWorkbook(sheetSpecs);

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    if (error instanceof WindowError || error instanceof CompletedFilterError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    console.error('[export]', error);
    return NextResponse.json({ success: false, error: 'Export failed' }, { status: 500 });
  }
}
