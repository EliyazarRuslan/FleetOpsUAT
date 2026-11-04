// The walk-around photo set (eight fixed angles, one photo each, retake
// replaces, its own budget) is on when damage billing OR pre-open QC is on.
// Lives here, not in damageBilling, so damageBilling never imports preopen.
// Both flags off = no change anywhere. Client-safe.
import { damageBillingEnabled, damageBillingEnabledInBrowserBundle } from '@/lib/damageBilling/flag';
import { preopenQcEnabled, preopenQcEnabledInBrowserBundle } from './flag';

export function walkaroundSetEnabled(): boolean {
  return damageBillingEnabled() || preopenQcEnabled();
}

/** Client components: the inlined public flags only (SSR and hydration agree). */
export function walkaroundSetEnabledInBrowserBundle(): boolean {
  return damageBillingEnabledInBrowserBundle() || preopenQcEnabledInBrowserBundle();
}
