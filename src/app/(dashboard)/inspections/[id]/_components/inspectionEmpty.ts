import type { InspectionData } from './types';

/** Data loaded but contains no meaningful fields — the page shows a placeholder instead of an empty shell. */
export function isEmptyInspection(data: InspectionData): boolean {
  const hasAnyFieldValue =
    data.photos.length > 0 ||
    data.damages.length > 0 ||
    !!data.exterior_condition ||
    !!data.interior_condition ||
    !!data.functionality_check ||
    !!data.tire_condition ||
    !!data.safety_equipment ||
    data.cleanliness_interior != null ||
    data.cleanliness_exterior != null ||
    !!data.smell_condition ||
    !!data.fuel_level ||
    data.mileage_reading != null ||
    !!data.overall_notes ||
    !!data.inspector_signature ||
    !!data.customer_signature;

  return !data.vehicle_assetnum && !data.vehicle_regno && !data.inspection_type && !hasAnyFieldValue;
}
