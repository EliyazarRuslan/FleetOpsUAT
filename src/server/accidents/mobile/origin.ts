// Where a mobile SAS statement starts (spec 2026-10-23 §4 entry points): a
// detailing job the CCR is assigned to, an ACCIDENT recovery (shared pool,
// like the Recoveries tab), or a plate picked from the fleet list. The plate
// always comes from the server record, never the client's form.
import { z } from 'zod';
import { getReadPool, sql } from '@/lib/db';
import { plate } from '@/lib/accidents/sasFields';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import { callerJobAccess } from '@/server/mobile/jobAssignment';
import type { JobAccessCaller } from '@/server/mobile/jobAccessRule';
import { AccidentError } from '../errors';
import type { ReportOrigin } from '../reportCodec';

const recordId = z.string().trim().regex(/^[A-Za-z0-9_-]{1,100}$/, 'Invalid id');

export const createOriginSchema = z.union([
  z.strictObject({ jobId: recordId }),
  z.strictObject({ recoveryId: recordId }),
  z.strictObject({ vehicleNo: plate }),
]);
export type CreateOriginInput = z.input<typeof createOriginSchema>;

export interface ResolvedOrigin {
  origin: ReportOrigin;
  vehicleNo: string;
}

const notFound = (what: string) => new AccidentError('NOT_FOUND', `${what} not found`);
const cleanPlate = (v: string | null | undefined): string => normalizeVehiclePlate((v ?? '').trim());

async function fromJob(jobId: string, caller: JobAccessCaller): Promise<ResolvedOrigin> {
  const pool = await getReadPool();
  const r = await pool.request().input('id', sql.NVarChar(100), jobId)
    .query<{ vehicle_number: string | null }>('SELECT TOP 1 vehicle_number FROM fc_detailing_jobs WHERE id = @id');
  const vehicleNo = cleanPlate(r.recordset[0]?.vehicle_number);
  if (!vehicleNo || (await callerJobAccess(pool, jobId, caller)) !== 'OK') throw notFound('Job');
  return { origin: { kind: 'JOB', id: jobId }, vehicleNo };
}

async function fromRecovery(recoveryId: string): Promise<ResolvedOrigin> {
  const pool = await getReadPool();
  const r = await pool.request().input('id', sql.NVarChar(100), recoveryId).query<{ vehicle_number: string | null; incident_type: string | null }>(`
    SELECT TOP 1 v.vehicle_number, bc.incident_type
    FROM breakdown_cases bc LEFT JOIN vehicles v ON v.id = bc.vehicle_id
    WHERE bc.id = @id`);
  const row = r.recordset[0];
  const vehicleNo = cleanPlate(row?.vehicle_number);
  if (!row || !vehicleNo) throw notFound('Recovery');
  if ((row.incident_type ?? '').toUpperCase() !== 'ACCIDENT') {
    throw new AccidentError('INVALID', 'This recovery is not an accident');
  }
  return { origin: { kind: 'RECOVERY', id: recoveryId }, vehicleNo };
}

async function fromPlate(vehicleNo: string): Promise<ResolvedOrigin> {
  const pool = await getReadPool();
  const r = await pool.request().input('vn', sql.NVarChar(50), vehicleNo).query<{ vehicle_no: string }>(`
    SELECT TOP 1 vehicle_no FROM fc_fleet_listing
    WHERE UPPER(REPLACE(REPLACE(vehicle_no, ' ', ''), '-', '')) = @vn`);
  if (!r.recordset[0]) throw new AccidentError('INVALID', 'That plate is not on the fleet list');
  return { origin: { kind: 'STANDALONE' }, vehicleNo };
}

export async function resolveCreateOrigin(raw: CreateOriginInput, caller: JobAccessCaller): Promise<ResolvedOrigin> {
  const parsed = createOriginSchema.safeParse(raw);
  if (!parsed.success) throw new AccidentError('INVALID', 'Pick the job, the recovery or the vehicle');
  const input = parsed.data;
  if ('jobId' in input) return fromJob(input.jobId, caller);
  if ('recoveryId' in input) return fromRecovery(input.recoveryId);
  return fromPlate(input.vehicleNo);
}
