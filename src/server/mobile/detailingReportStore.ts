import { randomUUID } from 'node:crypto';
import { sql } from '@/lib/db';

export interface DetailingExecutor { request(): sql.Request }

// Fixed identifiers only. Values are passed as one parameterized JSON document.
const REPORT_FIELDS = [
  ['detailingJobId', 'detailing_job_id', 'nvarchar(100)'],
  ['mobileUserId', 'mobile_user_id', 'nvarchar(100)'],
  ['clientReportId', 'client_report_id', 'nvarchar(100)'],
  ['detailNo', 'detail_no', 'nvarchar(100)'],
  ['vehicleNumber', 'vehicle_number', 'nvarchar(50)'],
  ['vehicleModel', 'vehicle_model', 'nvarchar(255)'],
  ['addressOfDetail', 'address_of_detail', 'nvarchar(500)'],
  ['purposeOfDetail', 'purpose_of_detail', 'nvarchar(255)'],
  ['jobPic', 'job_pic', 'nvarchar(255)'],
  ['replacementVehicle', 'replacement_vehicle', 'nvarchar(50)'],
  ['replacementVehicleModel', 'replacement_vehicle_model', 'nvarchar(255)'],
  ['detailDate', 'detail_date', 'date'],
  ['startTime', 'start_time', 'nvarchar(10)'],
  ['timeSlot', 'time_slot', 'nvarchar(20)'],
  ['reference', 'reference', 'nvarchar(255)'],
  ['userName', 'user_name', 'nvarchar(255)'],
  ['contactNumber', 'contact_number', 'nvarchar(255)'],
  ['obuNumber', 'obu_number', 'nvarchar(100)'],
  ['fuelType', 'fuel_type', 'nvarchar(50)'],
  ['company', 'company', 'nvarchar(255)'],
  ['numberOfDetail', 'number_of_detail', 'int'],
  ['majorJobClaim', 'major_job_claim', 'nvarchar(50)'],
  ['totalTripAllowance', 'total_trip_allowance', 'int'],
  ['signatureUrl', 'signature_url', 'nvarchar(500)'],
  ['remarks', 'remarks', 'nvarchar(2000)'],
] as const;
const OPTIONAL_FIELDS = [
  ['vehicleExpenses', 'vehicle_expenses', 'nvarchar(max)'],
  ['overtimeStart', 'overtime_start', 'varchar(5)'],
  ['overtimeEnd', 'overtime_end', 'varchar(5)'],
  ['overtimeHours', 'overtime_hours', 'decimal(5,1)'],
  ['overtimeReason', 'overtime_reason', 'nvarchar(200)'],
  // Requires scripts/add-report-vep-columns.ts; the route omits these keys
  // until the columns exist.
  ['vepNumber', 'vep_number', 'nvarchar(50)'],
  ['replacementVepNumber', 'replacement_vep_number', 'nvarchar(50)'],
  ['replacementFuelType', 'replacement_fuel_type', 'nvarchar(50)'],
  // Scope pair seq the visit was dispatched for (amendment chain groups on it).
  ['visitSeq', 'visit_seq', 'int'],
  // Why No. of Detail is above 1 (scripts/add-detail-reason.ts).
  ['detailReason', 'detail_reason', 'nvarchar(500)'],
] as const;

/** The report, photos, dispatch and raw domain updates must share one connection. */
export async function createDetailingReport(
  executor: DetailingExecutor,
  input: { data: Record<string, unknown> },
): Promise<{ id: string }> {
  const id = randomUUID();
  const fields = [...REPORT_FIELDS, ...OPTIONAL_FIELDS.filter(([key]) => key in input.data)];
  await executor.request()
    .input('id', sql.NVarChar(100), id)
    .input('payload', sql.NVarChar(sql.MAX), JSON.stringify(input.data))
    .query(`INSERT INTO detailing_reports
      (id, ${fields.map(([, column]) => `[${column}]`).join(', ')}, submitted_at, created_at, updated_at)
      SELECT @id, ${fields.map(([key]) => `[${key}]`).join(', ')}, SYSDATETIME(), SYSDATETIME(), SYSDATETIME()
      FROM OPENJSON(@payload) WITH (${fields.map(([key, , type]) => `[${key}] ${type} '$.${key}'`).join(', ')});
      INSERT INTO detailing_report_photos (id, detailing_report_id, url, created_at)
      SELECT CONVERT(nvarchar(100), NEWID()), @id, url, SYSDATETIME()
      FROM OPENJSON(@payload, '$.photos.create') WITH (url nvarchar(500) '$.url');`);
  return { id };
}

export async function findDetailingReport(executor: DetailingExecutor, userId: string, clientId: string) {
  const found = await executor.request()
    .input('user', sql.NVarChar(100), userId)
    .input('client', sql.NVarChar(100), clientId)
    .query<{ id: string; detailingJobId: string | null }>(
      'SELECT TOP 1 id, detailing_job_id AS detailingJobId FROM detailing_reports WHERE mobile_user_id = @user AND client_report_id = @client',
    );
  return found.recordset[0] ?? null;
}

export async function completeDetailingDispatch(executor: DetailingExecutor, jobId: string, userId: string) {
  await executor.request()
    .input('job', sql.NVarChar(100), jobId)
    .input('user', sql.NVarChar(100), userId)
    .query(`UPDATE fc_mobile_dispatches SET status = 'COMPLETED', completed_at = SYSDATETIME(), updated_at = SYSDATETIME()
      WHERE case_type = 'DETAILING' AND case_id = @job AND mobile_user_id = @user AND status IN ('DISPATCHED', 'ACK')`);
}
