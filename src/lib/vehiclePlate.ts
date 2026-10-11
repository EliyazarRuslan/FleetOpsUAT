/**
 * Vehicle plate format — shared by the API boundary and the client forms.
 *
 * Singapore plates are a 1–3 letter prefix, 1–4 digits and an optional
 * checksum letter (SBA1234A, PD2784Y, SH1234A, GBA1234X). The same shape also
 * covers Malaysian plates (WXY1234, JHB1234A) that occasionally appear on
 * cross-border cases. Plates are stored upper-case and unpadded across both
 * vehicle masters, so spaces and hyphens are dropped before checking.
 */

const PLATE_PATTERN = /^[A-Z]{1,3}\d{1,4}[A-Z]?$/;

export const VEHICLE_PLATE_MESSAGE = 'Enter a valid vehicle plate, e.g. SBA1234A';

/** "  sba 1234-a " → "SBA1234A". */
export function normalizeVehiclePlate(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s-]+/g, '');
}

/** True for an already-normalised plate in the accepted format. */
export function isValidVehiclePlate(plate: string): boolean {
  return PLATE_PATTERN.test(plate);
}

/** Inline form check: null when valid after normalising, else the message. */
export function vehiclePlateError(raw: string): string | null {
  return isValidVehiclePlate(normalizeVehiclePlate(raw)) ? null : VEHICLE_PLATE_MESSAGE;
}

/** Untrusted input → normalised plate, or null when it is not a valid plate. */
export function parseVehiclePlate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const plate = normalizeVehiclePlate(raw);
  return isValidVehiclePlate(plate) ? plate : null;
}
