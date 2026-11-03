/**
 * Feature flag for vehicle condition capture (default off).
 *
 * Server code reads VEHICLE_CONDITION_ENABLED; browser bundles read
 * NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED (Next inlines only literal
 * `process.env.NEXT_PUBLIC_*` references, so both are spelled out).
 * Templates always carry `section.condition`; callers gate on this.
 */
const truthy = (v: string | undefined): boolean => /^(1|true|yes|on)$/i.test((v ?? '').trim());

export function conditionEnabled(): boolean {
  if (typeof window === 'undefined') return truthy(process.env.VEHICLE_CONDITION_ENABLED);
  return truthy(process.env.NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED);
}
