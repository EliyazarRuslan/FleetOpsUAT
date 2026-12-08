/**
 * Resolve a plate to its Prisma `vehicles` row, creating that row from
 * fc_fleet_listing when only the listing has the plate.
 *
 * FleetOps keeps two vehicle masters (docs/fleet-cascade-map.md). Until
 * 2026-12-08 the fleet import (Data Load upload and Google Sheet pull) added
 * new plates to fc_fleet_listing without creating their `vehicles` row, and
 * other writers of the listing still may. Code that needs the Prisma row
 * (breakdown_cases.vehicle_id FK, the mobile recovery create, workshop
 * check-in) goes through here instead of failing on such plates.
 * Rows are created the same way scripts/seed-vehicles-from-fleet.ts does.
 */
import { db } from '@/server/db';
import { getReadPool, sql } from '@/lib/db';

type FleetListingRow = {
  vehicle_no: string | null;
  model: string | null;
  vehicle_type: string | null;
  customer_name: string | null;
  cce_customer: string | null;
  backup_cce: string | null;
};

function trimmed(value: string | null | undefined): string {
  return (value ?? '').trim();
}

function isUniqueConflict(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: string }).code === 'P2002';
}

async function findVehicleId(plate: string): Promise<string | null> {
  const row = await db.vehicle.findFirst({
    where: { vehicleNumber: plate },
    select: { id: true },
  });
  return row?.id ?? null;
}

/** "SGX 1234 A" and "sgx1234a" are the same plate. */
export function plateKey(plate: string): string {
  return plate.trim().toUpperCase().replace(/\s+/g, '');
}

async function readListing(plate: string): Promise<FleetListingRow | null> {
  const key = plateKey(plate);
  if (!key) return null;
  const pool = await getReadPool();
  const listing = await pool
    .request()
    .input('plate', sql.NVarChar(50), key)
    .query<FleetListingRow>(`
      SELECT TOP 1 vehicle_no, model, vehicle_type, customer_name, cce_customer, backup_cce
      FROM fc_fleet_listing
      WHERE UPPER(REPLACE(LTRIM(RTRIM(vehicle_no)), ' ', '')) = @plate
    `);
  return listing.recordset[0] ?? null;
}

/** Creates the row under the listing's own spelling of the plate when there is
 *  one, so both masters carry the same vehicle_number. */
async function createVehicle(plate: string, row: FleetListingRow | null, fallbackModel: string | null): Promise<string> {
  const vehicleNumber = trimmed(row?.vehicle_no) || plate;
  if (vehicleNumber !== plate) {
    const existing = await findVehicleId(vehicleNumber);
    if (existing) return existing;
  }
  const model = trimmed(row?.model) || trimmed(fallbackModel) || 'Unknown';
  try {
    const created = await db.vehicle.create({
      data: {
        vehicleNumber,
        model: model.slice(0, 255),
        vehicleType: trimmed(row?.vehicle_type) || null,
        customerName: trimmed(row?.customer_name) || null,
        cceOwner: trimmed(row?.cce_customer) || null,
        backupOwner: trimmed(row?.backup_cce) || null,
        fleetSource: row ? 'fleet_listing' : 'breakdown_job',
      },
      select: { id: true },
    });
    return created.id;
  } catch (err) {
    if (!isUniqueConflict(err)) throw err;
    const again = await findVehicleId(vehicleNumber);
    if (again) return again;
    throw err;
  }
}

/**
 * The plate's `vehicles` id; creates the row from fc_fleet_listing when only
 * the listing has the plate. Null when the plate is in neither master —
 * nothing is created for a plate the fleet does not know.
 */
export async function findOrCreateListedVehicleId(plate: string): Promise<string | null> {
  const existing = await findVehicleId(plate);
  if (existing) return existing;
  const row = await readListing(plate);
  if (!row) return null;
  return createVehicle(plate, row, null);
}

/**
 * Like {@link findOrCreateListedVehicleId}, but a plate in neither master
 * still gets a row (model from `fallbackModel`). For replication of a job
 * that already exists, where the FK must be satisfied whatever was typed.
 */
export async function ensureVehicleId(plate: string, fallbackModel: string | null): Promise<string> {
  const existing = await findVehicleId(plate);
  if (existing) return existing;
  const row = await readListing(plate);
  return createVehicle(plate, row, fallbackModel);
}
