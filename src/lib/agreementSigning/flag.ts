const truthy = (v: string | undefined): boolean => /^(1|true|yes|on)$/i.test((v ?? '').trim());

export function agreementSigningEnabled(): boolean {
  return typeof window === 'undefined'
    ? truthy(process.env.AGREEMENT_SIGNING_ENABLED)
    : agreementSigningEnabledInBrowserBundle();
}

/** Client components use the same inlined public flag during SSR and hydration. */
export function agreementSigningEnabledInBrowserBundle(): boolean {
  return truthy(process.env.NEXT_PUBLIC_AGREEMENT_SIGNING_ENABLED);
}
