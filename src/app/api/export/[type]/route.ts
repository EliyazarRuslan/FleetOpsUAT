import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { db } from '@/server/db';
import { computeServicingAlertLevel } from '@/server/servicing/alertLevel';
import * as XLSX from 'xlsx';

type ExportType = 'fleet' | 'jobs' | 'workshop' | 'servicing' | 'breakdowns';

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

const EXPORTERS: Record<ExportType, () => Promise<Record<string, unknown>[]>> = {
  fleet: exportFleet,
  jobs: exportJobs,
  workshop: exportWorkshop,
  servicing: exportServicing,
  breakdowns: exportBreakdowns,
};

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ type: string }> },
) {
  try {
    await requireRole(request, ['super_admin', 'branch_manager']);

    const { type } = await params;
    const exporter = EXPORTERS[type as ExportType];
    if (!exporter) {
      return NextResponse.json({ success: false, error: `Unknown export type: ${type}` }, { status: 400 });
    }

    const rows = await exporter();
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, type.charAt(0).toUpperCase() + type.slice(1));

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
