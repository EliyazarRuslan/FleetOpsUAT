/**
 * Open a workshop job for a vehicle — the server logic behind POST
 * /api/workshop, shared with the damage settlement's "Start workshop job"
 * (spec 2026-10-26 §7). One active job per vehicle (findActiveWorkshopJob);
 * the vehicle moves to WORKSHOP best-effort; audited. Callers own the
 * permission check (workshop::check-in).
 */
import type { Vehicle, WorkshopJob } from '@prisma/client';
import { db } from '@/server/db';
import { logActionAudit } from '@/server/audit';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import type { AuthUser } from '@/types/auth';
import { findActiveWorkshopJob, type ActiveWorkshopJob } from './findActiveWorkshopJob';
import { findOrCreateListedVehicleId } from '@/server/vehicles/vehicleMaster';

export const WORKSHOP_REPAIR_TYPES = ['SERVICING', 'ACCIDENT_REPAIR', 'LTA_INSPECTION', 'GENERAL_REPAIR', 'BODY_WORK'] as const;
export type WorkshopRepairType = (typeof WORKSHOP_REPAIR_TYPES)[number];

export interface CheckInInput {
  vehicleNumber: string;
  workshopName: string;
  repairType: WorkshopRepairType;
  mileageIn?: number;
  estimatedReadyAt?: string;
  notes?: string;
  jobId?: string;
}

export type CheckInResult =
  | { kind: 'CREATED'; job: WorkshopJob }
  | { kind: 'VEHICLE_NOT_FOUND' }
  | { kind: 'ACTIVE'; active: ActiveWorkshopJob };

type Actor = Pick<AuthUser, 'userId' | 'email' | 'fullName'>;

/**
 * The vehicle for a plate: the exact match first (unchanged for plates typed
 * as stored), else both sides normalised — spaces removed, upper-case — so
 * "SGX 1234 A" and "sgx1234a" find the same vehicle; last, a plate known only
 * to fc_fleet_listing gets its vehicles row created from the listing.
 */
async function findVehicleByPlate(vehicleNumber: string): Promise<Vehicle | null> {
  const exact = await db.vehicle.findUnique({ where: { vehicleNumber } });
  if (exact) return exact;
  const plate = vehicleNumber.trim().toUpperCase().replace(/\s+/g, '');
  if (!plate) return null;
  const hit = await db.$queryRaw<{ id: string }[]>`SELECT TOP 1 id FROM vehicles WHERE UPPER(REPLACE(vehicle_number, ' ', '')) = ${plate}`;
  if (hit[0]) return db.vehicle.findUnique({ where: { id: hit[0].id } });
  // A plate added by the fleet import exists only on fc_fleet_listing until
  // something creates its vehicles row (dual master) — create it here.
  const listedId = await findOrCreateListedVehicleId(vehicleNumber);
  return listedId ? db.vehicle.findUnique({ where: { id: listedId } }) : null;
}

export async function checkInWorkshopJob(user: Actor, input: CheckInInput): Promise<CheckInResult> {
  const { vehicleNumber, workshopName, repairType, mileageIn, estimatedReadyAt, notes, jobId } = input;
  const vehicle = await findVehicleByPlate(vehicleNumber);
  if (!vehicle) return { kind: 'VEHICLE_NOT_FOUND' };

  // Dedupe: one active workshop job per vehicle, whatever the workshop
  // (see findActiveWorkshopJob for why the rule is per vehicle).
  const active = await findActiveWorkshopJob(vehicle.id);
  if (active) return { kind: 'ACTIVE', active };

  const job = await db.workshopJob.create({
    data: {
      vehicleId: vehicle.id,
      jobId,
      workshopName,
      repairType,
      mileageIn,
      status: 'CHECK_IN',
      estimatedReadyAt: estimatedReadyAt ? new Date(estimatedReadyAt) : null,
      notes,
      createdByUserId: user.userId,
    },
  });

  // Transition vehicle to WORKSHOP status
  await changeVehicleStatus({
    vehicleId: vehicle.id,
    newCode: 'WORKSHOP',
    source: 'WORKSHOP_JOB',
    actorUserId: user.userId,
    workshopName,
    notes: `WO: ${job.id} — ${repairType}`,
  }).catch(() => {
    // Vehicle may already be in a non-transition-compatible state — non-blocking
  });

  logActionAudit(user, {
    action: 'CREATE', module: 'workshop', recordTable: 'WorkshopJob', recordId: job.id,
    summary: `Checked in ${vehicleNumber} to ${workshopName} (${repairType})`,
  }).catch((e) => console.error('[workshop POST] audit failed:', e));

  return { kind: 'CREATED', job };
}
