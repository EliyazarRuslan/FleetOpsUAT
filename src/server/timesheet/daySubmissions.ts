/**
 * Per-day job submissions behind the record sheet's expandable day rows —
 * what the CCR/SRT actually keyed in the mobile app that day, so the CCE can
 * see exactly which jobs and claim figures make up the day's incentives.
 *
 * Two report streams, same as the timesheet grid:
 *   detailing_reports — CCR detailing / recovery-form jobs (claims ride here:
 *                       major-job tiers, No. of Detailing × $2, trip allowance)
 *   breakdown_reports — SRT recovery/breakdown activations (no dollar columns;
 *                       the money rides the paired recovery-form claim)
 *
 * All money DECIMAL(12,2) SGD.
 */
import sql from 'mssql';
import { getReadPool } from '@/lib/db';
import { DETAIL_RATE } from './autoIncentives';
import type { IncentiveCategory } from './timesheet';

export interface DaySubmission {
  id: string;
  source: 'DETAILING_REPORT' | 'BREAKDOWN_REPORT';
  category: IncentiveCategory;
  jobRef: string | null;
  vehicleNumber: string | null;
  startTime: string | null;
  otStart: string | null;
  otEnd: string | null;
  otHours: number;
  otReason: string | null;
  /** No. of Detailing keyed on the report (detailing stream only). */
  numDetails: number;
  /** Major-job claim tiers as keyed, e.g. "12,25" (detailing stream only). */
  majorClaimTiers: string | null;
  /** $ of those tiers. */
  majorClaimAmount: number;
  /** No. of Detailing × $2. */
  detailAmount: number;
  /** Report incentive $ = major claim + details × $2. */
  incentiveAmount: number;
  tripAllowance: number;
  remarks: string | null;
}

export interface DaySubmissions {
  date: string;
  reports: DaySubmission[];
  totals: {
    jobs: number;
    detailingJobs: number;
    recoveryJobs: number;
    incentiveAmount: number;
    tripAllowance: number;
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** "12,25" → 37. Tolerates blanks/junk — non-numeric fragments count 0. */
function sumTierCsv(csv: string | null): number {
  if (!csv) return 0;
  return round2(
    csv
      .split(/[,;/]/)
      .map((s) => Number(s.replace(/[^0-9.]/g, '')))
      .reduce((s, n) => s + (Number.isFinite(n) ? n : 0), 0),
  );
}

export async function getDaySubmissions(
  mobileUserId: string,
  date: string,
): Promise<DaySubmissions> {
  const pool = await getReadPool();

  const [detailing, breakdown] = await Promise.all([
    pool
      .request()
      .input('id', sql.NVarChar(100), mobileUserId)
      .input('date', sql.Date, date)
      .query(`
        SELECT dr.id,
          COALESCE(NULLIF(LTRIM(RTRIM(dr.detail_no)), ''), j.detail_id) AS jobRef,
          dr.vehicle_number AS vehicleNumber,
          dr.start_time AS startTime,
          dr.time_slot AS timeSlot,
          COALESCE(dr.number_of_detail, 1) AS numDetails,
          dr.major_job_claim AS majorClaimTiers,
          COALESCE(dr.total_trip_allowance, 0) AS tripAllowance,
          dr.overtime_start AS otStart,
          dr.overtime_end AS otEnd,
          COALESCE(dr.overtime_hours, 0) AS otHours,
          dr.overtime_reason AS otReason,
          dr.remarks
        FROM detailing_reports dr
        LEFT JOIN fc_detailing_jobs j ON j.id = dr.detailing_job_id
        WHERE dr.mobile_user_id = @id
          AND COALESCE(dr.detail_date, CAST(dr.submitted_at AS DATE)) = @date
        ORDER BY dr.start_time ASC, dr.submitted_at ASC
      `),
    pool
      .request()
      .input('id', sql.NVarChar(100), mobileUserId)
      .input('date', sql.Date, date)
      .query(`
        SELECT br.id,
          sj.detail_id AS jobRef,
          br.vehicle_number AS vehicleNumber,
          br.activation_time AS startTime,
          br.job_type AS jobType,
          br.overtime_start AS otStart,
          br.overtime_end AS otEnd,
          COALESCE(br.overtime_hours, 0) AS otHours,
          br.overtime_reason AS otReason,
          br.remarks
        FROM breakdown_reports br
        LEFT JOIN breakdown_cases bc ON bc.id = br.breakdown_case_id
        LEFT JOIN fc_detailing_jobs sj ON sj.id = bc.source_detailing_job_id
        WHERE br.mobile_user_id = @id
          AND COALESCE(br.activation_date, CAST(br.submitted_at AS DATE)) = @date
        ORDER BY br.activation_time ASC, br.submitted_at ASC
      `),
  ]);

  const reports: DaySubmission[] = [];

  for (const r of detailing.recordset) {
    const jobRef = r.jobRef == null ? null : String(r.jobRef);
    // Same identity rule as the timesheet split: CRSR ref / BREAKDOWN slot
    // means a Recovery job that rode the detailing lane.
    const isRecovery =
      String(r.timeSlot ?? '').toUpperCase() === 'BREAKDOWN' ||
      (jobRef ?? '').toUpperCase().startsWith('CRSR');
    const majorClaimAmount = sumTierCsv(r.majorClaimTiers == null ? null : String(r.majorClaimTiers));
    const numDetails = Number(r.numDetails) || 0;
    const detailAmount = round2(numDetails * DETAIL_RATE);
    reports.push({
      id: String(r.id),
      source: 'DETAILING_REPORT',
      category: isRecovery ? 'RECOVERY' : 'DETAILING',
      jobRef,
      vehicleNumber: r.vehicleNumber == null ? null : String(r.vehicleNumber),
      startTime: r.startTime == null ? null : String(r.startTime),
      otStart: r.otStart == null ? null : String(r.otStart),
      otEnd: r.otEnd == null ? null : String(r.otEnd),
      otHours: Number(r.otHours) || 0,
      otReason: r.otReason == null ? null : String(r.otReason),
      numDetails,
      majorClaimTiers: r.majorClaimTiers == null ? null : String(r.majorClaimTiers),
      majorClaimAmount,
      detailAmount,
      incentiveAmount: round2(majorClaimAmount + detailAmount),
      tripAllowance: round2(Number(r.tripAllowance) || 0),
      remarks: r.remarks == null ? null : String(r.remarks),
    });
  }

  for (const r of breakdown.recordset) {
    reports.push({
      id: String(r.id),
      source: 'BREAKDOWN_REPORT',
      category: 'RECOVERY',
      jobRef: r.jobRef == null ? null : String(r.jobRef),
      vehicleNumber: r.vehicleNumber == null ? null : String(r.vehicleNumber),
      startTime: r.startTime == null ? null : String(r.startTime),
      otStart: r.otStart == null ? null : String(r.otStart),
      otEnd: r.otEnd == null ? null : String(r.otEnd),
      otHours: Number(r.otHours) || 0,
      otReason: r.otReason == null ? null : String(r.otReason),
      numDetails: 0,
      majorClaimTiers: null,
      majorClaimAmount: 0,
      detailAmount: 0,
      incentiveAmount: 0,
      tripAllowance: 0,
      remarks: r.remarks == null ? null : String(r.remarks),
    });
  }

  const recoveryJobs = reports.filter((r) => r.category === 'RECOVERY').length;
  return {
    date,
    reports,
    totals: {
      jobs: reports.length,
      detailingJobs: reports.length - recoveryJobs,
      recoveryJobs,
      incentiveAmount: round2(reports.reduce((s, r) => s + r.incentiveAmount, 0)),
      tripAllowance: round2(reports.reduce((s, r) => s + r.tripAllowance, 0)),
    },
  };
}
