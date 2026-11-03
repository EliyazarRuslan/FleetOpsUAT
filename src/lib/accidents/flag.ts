/**
 * Feature flag for accident management (spec 2026-10-23 §2.8, default off).
 *
 * Server code reads ACCIDENT_SAS_ENABLED; browser bundles read
 * NEXT_PUBLIC_ACCIDENT_SAS_ENABLED (Next inlines only literal
 * `process.env.NEXT_PUBLIC_*` references, so both are spelled out).
 * Flag off = no visible change; server-side lifecycle permission enforcement
 * is NOT behind this flag.
 */
const truthy = (v: string | undefined): boolean => /^(1|true|yes|on)$/i.test((v ?? '').trim());

export function accidentSasEnabled(): boolean {
  if (typeof window === 'undefined') return truthy(process.env.ACCIDENT_SAS_ENABLED);
  return truthy(process.env.NEXT_PUBLIC_ACCIDENT_SAS_ENABLED);
}

/**
 * Client components: the inlined public flag only, with no window branch, so
 * the server render and the hydrating client always agree.
 */
export function accidentSasEnabledInBrowserBundle(): boolean {
  return truthy(process.env.NEXT_PUBLIC_ACCIDENT_SAS_ENABLED);
}
