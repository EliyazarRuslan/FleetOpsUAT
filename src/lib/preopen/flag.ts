// Pre-open QC (spec 2026-11-02). Off = no change anywhere. Server enforcement of
// permissions is not behind this flag; the flag only makes the surface 404.
const truthy = (v: string | undefined): boolean => /^(1|true|yes|on)$/i.test((v ?? '').trim());

export function preopenQcEnabled(): boolean {
  if (typeof window === 'undefined') return truthy(process.env.PREOPEN_QC_ENABLED);
  return truthy(process.env.NEXT_PUBLIC_PREOPEN_QC_ENABLED);
}

/** Client components: the inlined public flag only (no window branch → SSR and hydration agree). */
export function preopenQcEnabledInBrowserBundle(): boolean {
  return truthy(process.env.NEXT_PUBLIC_PREOPEN_QC_ENABLED);
}
