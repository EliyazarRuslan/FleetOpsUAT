// The walk-around photo set (eight fixed angles, one photo each, retake
// replaces, its own budget) is on when damage billing OR pre-open QC is on.
// Lives here, not in damageBilling, so damageBilling never imports preopen.
// Both flags off = no change anywhere. Client-safe.
//
// Per leg: damage billing turns the set on for every rental leg (required on
// the close-rental check-in, optional on the rest). Pre-open alone turns it on
// ONLY for a leg whose template asks for it (`walkaround`, the pre-open
// bodywork CHECKLIST), so the rental legs stay exactly as before — with the
// pre-open schema absent the template is never offered and nothing changes.
import { damageBillingEnabled, damageBillingEnabledInBrowserBundle } from '@/lib/damageBilling/flag';
import type { SectionConditionSpec } from '@/lib/vehicleCondition/types';
import { preopenQcEnabled, preopenQcEnabledInBrowserBundle } from './flag';

type LegSpec = Pick<SectionConditionSpec, 'walkaround'>;

export function walkaroundSetEnabled(): boolean {
  return damageBillingEnabled() || preopenQcEnabled();
}

/** Client components: the inlined public flags only (SSR and hydration agree). */
export function walkaroundSetEnabledInBrowserBundle(): boolean {
  return damageBillingEnabledInBrowserBundle() || preopenQcEnabledInBrowserBundle();
}

/** The set on one leg: damage billing → every leg; pre-open alone → only a leg whose template asks for it. */
export function walkaroundSetOnLeg(spec: LegSpec): boolean {
  return damageBillingEnabled() || (spec.walkaround !== undefined && preopenQcEnabled());
}

/** {@link walkaroundSetOnLeg} from the inlined public flags (client components). */
export function walkaroundSetOnLegInBrowserBundle(spec: LegSpec): boolean {
  return damageBillingEnabledInBrowserBundle() || (spec.walkaround !== undefined && preopenQcEnabledInBrowserBundle());
}
