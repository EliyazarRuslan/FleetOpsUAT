/**
 * Shared `fc_fleet_listing` row → mobile DTO mapping (Module G — offline
 * phase 2b).
 *
 * Both the single-plate autofill lookup (`/api/mobile/vehicle-lookup`) and
 * the bulk offline plate snapshot (`/api/mobile/fleet-plates`) need the same
 * trim / `#N/A` / IDLE cleanup rules — extracted here so the two routes
 * can't drift.
 */

/** Raw column values as returned by the `mssql` driver (untyped result rows). */
export interface FleetListingRow {
  vehicle_no: unknown;
  model: unknown;
  customer_name: unknown;
  pic_contract: unknown;
  obu_number: unknown;
  fuel_type: unknown;
}

/** Mobile-facing camelCase shape both routes return. */
export interface FleetLookupDto {
  vehicleNumber: string | null;
  vehicleModel: string | null;
  company: string | null;
  customerName: string | null;
  obuNumber: string | null;
  fuelType: string | null;
}

/** Trim-or-null a raw DB value; legacy fleet cells storing '#N/A' are null too. */
export function cleanFleetCell(v: unknown): string | null {
  const t = v == null ? '' : String(v).trim();
  if (t === '' || t.toUpperCase() === '#N/A') return null;
  return t;
}

/**
 * Maps one `fc_fleet_listing` row into the shared mobile DTO.
 *
 * 'IDLE' marks an unhired vehicle — there is no customer to autofill.
 * `fuelType` comes back as the fleet-master text ("Petrol Hybrid"), not the
 * detailing form's option code — the recovery form only displays it.
 */
export function mapFleetListingRow(row: FleetListingRow): FleetLookupDto {
  const customer = cleanFleetCell(row.customer_name);
  return {
    vehicleNumber: cleanFleetCell(row.vehicle_no),
    vehicleModel: cleanFleetCell(row.model),
    company: customer && customer.toUpperCase() !== 'IDLE' ? customer : null,
    customerName: cleanFleetCell(row.pic_contract),
    obuNumber: cleanFleetCell(row.obu_number),
    fuelType: cleanFleetCell(row.fuel_type),
  };
}
