import { getPool, sql } from '@/lib/db';

/**
 * Insert a PENDING fc_breakdown_submissions row for a mobile-origin SRT
 * breakdown report — surfaces under Incentives → SRT Claims for approval.
 *
 * Idempotent: bails if a submission already exists for the same breakdown_id
 * (uq_bs_breakdown UNIQUE constraint). Mirrors the mobile detailing →
 * fc_runner_submissions auto-flow added in 202605261600.
 *
 * Shared by BOTH mobile report paths (the native /api/mobile/breakdown-reports
 * endpoint and the mobile-web /api/mobile/assignments/[id]/report form) so an
 * SRT gets the same claim whichever form they used.
 */
export async function insertMobileBreakdownClaim(args: {
  breakdownId: string;
  mobileUserId: string;
  mobileUserEmail: string;
  activationDate: Date | null;
  activationTime: string | null;
  callTakenBy: string;
  jobType: string;
  location: string;
  breakdownDetails: string;
  remarks: string;
  vehicleNumber: string | null;
  vehicleModel: string;
  company: string;
  callerName: string;
  callerHp: string;
  needsReplacement: boolean;
  workshop: string | null;
  accidentTo: string | null;
  towingVendor: string | null;
  towPhone: string | null;
}): Promise<void> {
  const pool = await getPool();

  // uq_bs_breakdown UNIQUE constraint — skip if a row already exists.
  const dup = await pool
    .request()
    .input('breakdown_id', sql.NVarChar(100), args.breakdownId)
    .query<{ id: number }>(
      'SELECT TOP 1 id FROM fc_breakdown_submissions WHERE breakdown_id = @breakdown_id',
    );
  if (dup.recordset[0]) return;

  await pool
    .request()
    .input('breakdown_id', sql.NVarChar(100), args.breakdownId)
    .input('activation_date', sql.Date, args.activationDate)
    .input('activation_time', sql.VarChar(5), args.activationTime)
    .input('call_taken_by', sql.NVarChar(200), args.callTakenBy)
    .input('job_type', sql.VarChar(20), args.jobType)
    .input('location', sql.NVarChar(500), args.location)
    .input('breakdown_details', sql.NVarChar(2000), args.breakdownDetails)
    .input('remarks', sql.NVarChar(1000), args.remarks)
    .input('vehicle_number', sql.VarChar(50), args.vehicleNumber)
    .input('vehicle_model', sql.NVarChar(200), args.vehicleModel)
    .input('company', sql.NVarChar(255), args.company)
    .input('caller_name', sql.NVarChar(200), args.callerName)
    .input('caller_hp', sql.VarChar(50), args.callerHp)
    .input('needs_replacement', sql.Bit, args.needsReplacement)
    .input('workshop', sql.NVarChar(255), args.workshop)
    .input('accident_to', sql.NVarChar(255), args.accidentTo)
    .input('towing_vendor', sql.NVarChar(255), args.towingVendor)
    .input('tow_phone', sql.VarChar(50), args.towPhone)
    .input('ccr_email', sql.VarChar(255), args.mobileUserEmail)
    .input('mobile_user_id', sql.NVarChar(100), args.mobileUserId)
    .query(`
      INSERT INTO fc_breakdown_submissions (
        token, breakdown_id, activation_date, activation_time, call_taken_by,
        job_type, location, breakdown_details, remarks, vehicle_number,
        vehicle_model, company, caller_name, caller_hp, needs_replacement,
        workshop, accident_to, towing_vendor, tow_phone, ccr_email,
        mobile_user_id, source, approval_status
      )
      VALUES (
        NULL, @breakdown_id, @activation_date, @activation_time, @call_taken_by,
        @job_type, @location, @breakdown_details, @remarks, @vehicle_number,
        @vehicle_model, @company, @caller_name, @caller_hp, @needs_replacement,
        @workshop, @accident_to, @towing_vendor, @tow_phone, @ccr_email,
        @mobile_user_id, 'MOBILE', 'PENDING'
      )
    `);
}
