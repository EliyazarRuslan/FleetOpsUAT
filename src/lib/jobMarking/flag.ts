/**
 * Feature flag for marking vehicle condition from the job (default off).
 *
 * Server code reads JOB_MARKING_ENABLED; browser bundles read
 * NEXT_PUBLIC_JOB_MARKING_ENABLED (Next inlines only literal
 * `process.env.NEXT_PUBLIC_*` references, so both are spelled out).
 * On only when vehicle condition capture is on as well.
 */
import { conditionEnabled } from '@/lib/vehicleCondition/flag';

const truthy = (v: string | undefined): boolean => /^(1|true|yes|on)$/i.test((v ?? '').trim());

export function jobMarkingEnabled(): boolean {
  const own =
    typeof window === 'undefined'
      ? truthy(process.env.JOB_MARKING_ENABLED)
      : truthy(process.env.NEXT_PUBLIC_JOB_MARKING_ENABLED);
  return own && conditionEnabled();
}

/** Client components: the inlined public flags only (no window branch → SSR and hydration agree). */
export function jobMarkingEnabledInBrowserBundle(): boolean {
  return truthy(process.env.NEXT_PUBLIC_JOB_MARKING_ENABLED) && truthy(process.env.NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED);
}
