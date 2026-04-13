export interface ResolveVehicleStatusInput {
  vehicle: { id: string };
  activeBreakdown?: { id: string; status: 'OPEN' | 'RESOLVED' } | null;
  activeAssignment?: { id: string; status: 'ACTIVE' | 'ENDED' } | null;
  manualStatus?: string | null;
}

export interface ResolvedVehicleStatus {
  code: string;
  vehicleId: string;
  source: 'BREAKDOWN_CASE' | 'REPLACEMENT_ASSIGNMENT' | 'MANUAL' | 'SYSTEM';
}

/**
 * Resolves vehicle status by priority:
 * BREAKDOWN > REPLACEMENT_OUT > PENDING_QC > PENDING_CLOSE > WORKSHOP > SHORT_TERM > MANUAL > AVAILABLE
 */
export function resolveVehicleStatus(
  input: ResolveVehicleStatusInput,
): ResolvedVehicleStatus {
  if (input.activeBreakdown?.status === 'OPEN') {
    return {
      code: 'BREAKDOWN',
      vehicleId: input.vehicle.id,
      source: 'BREAKDOWN_CASE',
    };
  }

  if (input.activeAssignment?.status === 'ACTIVE') {
    return {
      code: 'REPLACEMENT_OUT',
      vehicleId: input.vehicle.id,
      source: 'REPLACEMENT_ASSIGNMENT',
    };
  }

  if (input.manualStatus) {
    return {
      code: input.manualStatus,
      vehicleId: input.vehicle.id,
      source: 'MANUAL',
    };
  }

  return {
    code: 'UNKNOWN',
    vehicleId: input.vehicle.id,
    source: 'SYSTEM',
  };
}
