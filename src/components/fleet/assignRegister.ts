/**
 * Targets a Fleet Listing row can be placed into from the
 * Vehicle Availability & Replacement module. 'pool' = fc_replacement_pool;
 * the rest are fc_vehicle_availability.source_tab values. Standby Vehicle is
 * a pointer list over these registers and is managed from the module page.
 */
export type RegisterTarget = 'pool' | 'CLOSE_RENTAL' | 'AVAILABLE' | 'LOUST' | 'LONG_TERM';

export const REGISTER_TARGETS: { value: RegisterTarget; label: string }[] = [
  { value: 'pool', label: 'Replacement Pool' },
  { value: 'CLOSE_RENTAL', label: 'Close Rental' },
  { value: 'AVAILABLE', label: 'Available / ST / TD / Workshop' },
  { value: 'LOUST', label: 'LOUST' },
  { value: 'LONG_TERM', label: 'Long Term' },
];

export const registerLabel = (target: RegisterTarget): string =>
  REGISTER_TARGETS.find((t) => t.value === target)?.label ?? target;

/** Category scope for /api/pool-categories; null = register has no bands. */
export const categoryScope = (target: RegisterTarget): string | null =>
  target === 'LONG_TERM' ? null : target;

export interface AssignRegisterInput {
  target: RegisterTarget;
  category: string | null;
  remarks: string;
}

export interface AssignRegisterContext {
  vehicleNumber: string;
  vehicleModel?: string;
  customerName?: string;
}

/** Build the (url, body) pair for the register create endpoint. */
export function buildAssignRequest(
  ctx: AssignRegisterContext,
  input: AssignRegisterInput,
): { url: string; body: Record<string, unknown> } {
  const customer = ctx.customerName && ctx.customerName.toUpperCase() !== 'IDLE' ? ctx.customerName : undefined;
  const common = {
    makeModel: ctx.vehicleModel || undefined,
    customer,
    category: input.category ?? undefined,
    remarks: input.remarks.trim() || undefined,
  };
  if (input.target === 'pool') {
    return { url: '/api/fleet/replacements', body: { vehicle: ctx.vehicleNumber, ...common } };
  }
  return {
    url: '/api/vehicle-availability',
    body: { vehicleNo: ctx.vehicleNumber, sourceTab: input.target, ...common },
  };
}
