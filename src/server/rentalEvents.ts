import { getPool, getReadPool, sql } from '@/lib/db';

/**
 * Rental-movement event ledger (`rental_events`). One row per physical
 * hand-over: CHECK_OUT (vehicle handed to customer) and CHECK_IN (returned).
 * Captures inspection-style state (mileage, fuel, checklist, signature, GPS)
 * so the movement history is auditable per asset.
 */
export type RentalEventType = 'CHECK_OUT' | 'CHECK_IN';

export interface RecordRentalEventArgs {
  eventType: RentalEventType;
  assetId: string;
  bookingId?: string | null;
  vehicleStatus?: string | null;
  mileageReading?: number | null;
  fuelLevel?: string | null;
  checklist?: Record<string, boolean | string> | null;
  customerSignature?: string | null;
  gps?: { lat: number; lon: number } | null;
  notes?: string | null;
  performedBy: number;
}

export interface RentalEvent {
  id: number;
  bookingId: string | null;
  assetId: string;
  eventType: string;
  inspectionId: string | null;
  vehicleStatus: string | null;
  mileageReading: number | null;
  fuelLevel: string | null;
  checklistData: Record<string, boolean | string> | null;
  performedBy: number | null;
  performedByName: string | null;
  customerSignature: string | null;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  notes: string | null;
  createdAt: string;
}

/** Inserts a rental movement event and returns the new row id. */
export async function recordRentalEvent(args: RecordRentalEventArgs): Promise<number> {
  const {
    eventType,
    assetId,
    bookingId,
    vehicleStatus,
    mileageReading,
    fuelLevel,
    checklist,
    customerSignature,
    gps,
    notes,
    performedBy,
  } = args;

  const pool = await getPool();
  const result = await pool
    .request()
    .input('bookingId', sql.NVarChar(100), bookingId ?? null)
    .input('assetId', sql.NVarChar(100), assetId)
    .input('eventType', sql.NVarChar(32), eventType)
    .input('vehicleStatus', sql.NVarChar(50), vehicleStatus ?? null)
    .input('mileageReading', sql.Int, mileageReading ?? null)
    .input('fuelLevel', sql.NVarChar(20), fuelLevel ?? null)
    .input('checklistData', sql.NVarChar(sql.MAX), checklist ? JSON.stringify(checklist) : null)
    .input('customerSignature', sql.NVarChar(sql.MAX), customerSignature ?? null)
    .input('gpsLatitude', sql.Float, gps?.lat ?? null)
    .input('gpsLongitude', sql.Float, gps?.lon ?? null)
    .input('notes', sql.NVarChar(1000), notes ?? null)
    .input('performedBy', sql.Int, performedBy)
    .query(`
      INSERT INTO rental_events (
        booking_id, asset_id, event_type, vehicle_status, mileage_reading,
        fuel_level, checklist_data, customer_signature, gps_latitude,
        gps_longitude, notes, performed_by, created_at
      )
      OUTPUT INSERTED.id
      VALUES (
        @bookingId, @assetId, @eventType, @vehicleStatus, @mileageReading,
        @fuelLevel, @checklistData, @customerSignature, @gpsLatitude,
        @gpsLongitude, @notes, @performedBy, SYSUTCDATETIME()
      )
    `);

  return result.recordset[0]?.id as number;
}

interface RentalEventRow {
  id: number;
  booking_id: string | null;
  asset_id: string;
  event_type: string;
  inspection_id: string | null;
  vehicle_status: string | null;
  mileage_reading: number | null;
  fuel_level: string | null;
  checklist_data: string | null;
  performed_by: number | null;
  performed_by_name: string | null;
  customer_signature: string | null;
  gps_latitude: number | null;
  gps_longitude: number | null;
  notes: string | null;
  created_at: Date;
}

function parseChecklist(raw: string | null): Record<string, boolean | string> | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, boolean | string>;
  } catch {
    return null;
  }
}

function mapRow(r: RentalEventRow): RentalEvent {
  return {
    id: r.id,
    bookingId: r.booking_id,
    assetId: r.asset_id,
    eventType: r.event_type,
    inspectionId: r.inspection_id,
    vehicleStatus: r.vehicle_status,
    mileageReading: r.mileage_reading,
    fuelLevel: r.fuel_level,
    checklistData: parseChecklist(r.checklist_data),
    performedBy: r.performed_by,
    performedByName: r.performed_by_name,
    customerSignature: r.customer_signature,
    gpsLatitude: r.gps_latitude,
    gpsLongitude: r.gps_longitude,
    notes: r.notes,
    createdAt: r.created_at.toISOString(),
  };
}

/**
 * Movement history for a single asset (vehicle), newest first, with the
 * performer's name joined from `users`. Resolves the vehicle by its
 * `vehicle_number` first, falling back to a direct asset_id match so the
 * route works whether asset_id stores the vehicle id or its number.
 */
export async function getRentalEventsForVehicle(
  vehicleNumber: string,
  limit = 100,
): Promise<RentalEvent[]> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('vehicleNumber', sql.NVarChar(50), vehicleNumber)
    .input('limit', sql.Int, limit)
    .query(`
      SELECT TOP (@limit)
        re.id, re.booking_id, re.asset_id, re.event_type, re.inspection_id,
        re.vehicle_status, re.mileage_reading, re.fuel_level, re.checklist_data,
        re.performed_by, re.customer_signature, re.gps_latitude, re.gps_longitude,
        re.notes, re.created_at,
        u.full_name AS performed_by_name
      FROM rental_events re
      LEFT JOIN vehicles v ON v.id = re.asset_id
      LEFT JOIN users u ON u.id = re.performed_by
      WHERE re.asset_id = @vehicleNumber OR v.vehicle_number = @vehicleNumber
      ORDER BY re.created_at DESC, re.id DESC
    `);

  return (result.recordset as RentalEventRow[]).map(mapRow);
}
