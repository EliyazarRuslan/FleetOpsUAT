/**
 * Feature flag for close-rental damage billing (spec 2026-10-26 §4, default off).
 *
 * Server code reads DAMAGE_BILLING_ENABLED; browser bundles read
 * NEXT_PUBLIC_DAMAGE_BILLING_ENABLED (Next inlines only literal
 * `process.env.NEXT_PUBLIC_*` references, so both are spelled out).
 * Flag off = no visible change; server-side permission enforcement is NOT
 * behind this flag.
 */
const truthy = (v: string | undefined): boolean => /^(1|true|yes|on)$/i.test((v ?? '').trim());

export function damageBillingEnabled(): boolean {
  if (typeof window === 'undefined') return truthy(process.env.DAMAGE_BILLING_ENABLED);
  return truthy(process.env.NEXT_PUBLIC_DAMAGE_BILLING_ENABLED);
}

/**
 * Client components: the inlined public flag only, with no window branch, so
 * the server render and the hydrating client always agree.
 */
export function damageBillingEnabledInBrowserBundle(): boolean {
  return truthy(process.env.NEXT_PUBLIC_DAMAGE_BILLING_ENABLED);
}
