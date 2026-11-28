/** Row cap for the bulk snapshot — the live fleet is ~1,650 active plates
 *  (~340 KB of JSON uncompressed for the full list), so this is a generous
 *  ceiling, not a normal operating limit. Named so the route and its test
 *  agree on what "truncated" means. */
export const FLEET_PLATES_CAP = 5000;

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
  workshop: unknown;
}

/** Mobile-facing camelCase shape both routes return. */
export interface FleetLookupDto {
  vehicleNumber: string | null;
  vehicleModel: string | null;
  company: string | null;
  customerName: string | null;
  obuNumber: string | null;
  fuelType: string | null;
  /** The fleet record's workshop ("Esteem") — the New Recovery Job form puts
   *  it in the first Workshop box. */
  workshop: string | null;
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
    workshop: cleanFleetCell(row.workshop),
  };
}

/**
 * A plate that is not in the fleet listing but is in the Replacement Pool or
 * Vehicle Availability sheet: only its plate and model are known there.
 */
export function modelOnlyLookup(plate: unknown, model: unknown): FleetLookupDto {
  return {
    vehicleNumber: cleanFleetCell(plate),
    vehicleModel: cleanFleetCell(model),
    company: null,
    customerName: null,
    obuNumber: null,
    fuelType: null,
    workshop: null,
  };
}

/**
 * Non-PII subset of {@link FleetLookupDto} — the ONLY shape allowed to leave
 * `/api/mobile/fleet-plates`, because that response (unlike `/vehicle-lookup`)
 * is written to disk: `mobile-fleet-plates` is allowlisted in
 * `queryPersistence.ts`, so its payload sits in plaintext IndexedDB for up to
 * 24 h on the phone. No customer name, company, or OBU number — those stay
 * server-side and only ever reach the client through the live, unpersisted
 * `/vehicle-lookup` call.
 */
export interface FleetPlateSummary {
  vehicleNumber: string | null;
  vehicleModel: string | null;
}

/** Row shape for the plate-only bulk query — `/api/mobile/fleet-plates`
 *  SELECTs only these two columns, so the PII columns never leave the
 *  database in the first place (not just stripped after the fact). */
export interface FleetPlateRow {
  vehicle_no: unknown;
  model: unknown;
}

/** Maps a plate-only row into {@link FleetPlateSummary}. */
export function mapFleetPlateRow(row: FleetPlateRow): FleetPlateSummary {
  return {
    vehicleNumber: cleanFleetCell(row.vehicle_no),
    vehicleModel: cleanFleetCell(row.model),
  };
}
