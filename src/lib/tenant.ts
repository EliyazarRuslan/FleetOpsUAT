/**
 * Tenant identity — the one place that knows which company runs this
 * FleetOps instance. UI chrome, PDF mastheads, outbound WhatsApp/email copy
 * and AI system prompts read from here instead of spelling the company out.
 *
 * Deploying for another operator means editing this file (or, later, feeding
 * it from env). Nothing here is secret. Money stays DECIMAL(12,2) in
 * `currency` and timestamps stay wall-clock in `timezone`; both are exposed
 * so new code stops hardcoding 'SGD' / 'Asia/Singapore', but existing SQL
 * conventions are untouched (see docs/ARCHITECTURE.md).
 */
export const TENANT = {
  /** Short brand used in eyebrows and titles: "Goldbell · Fleet Ops". */
  name: 'Goldbell',
  /** Registered entity for documents and vouchers. */
  legalName: 'Goldbell Car Rental Pte Ltd',
  /** Trading name used in customer-facing copy. */
  tradingName: 'Goldbell Car Rental',
  /** Internal short code (also the Maximo SITEID / gb_entity). */
  code: 'GBCR',
  /** Product name shown next to the brand. */
  productName: 'FleetOps',
  /** Secondary eyebrow line under the brand in the shells. */
  tagline: 'Est. 1980',
  address: '743 Lorong 6 Toa Payoh #08-02 Singapore 319457',
  phone: '+65 6838 6300',
  website: 'www.gbcr.com.sg',
  logo: { svg: '/goldbell-group-logo.svg', png: '/goldbell-group-logo.png' },
  /** Placeholder shown in email inputs; staff sign in with this domain. */
  staffEmailDomain: 'goldbellcorp.com',
  currency: 'SGD',
  timezone: 'Asia/Singapore',
} as const;

export type Tenant = typeof TENANT;

/** "Goldbell · Fleet Ops" style eyebrow. */
export function brandLine(suffix: string): string {
  return `${TENANT.name} · ${suffix}`;
}

/** "Goldbell FleetOps — CCR/SRT Task" style document title. */
export function pageTitle(suffix?: string): string {
  const base = `${TENANT.name} ${TENANT.productName}`;
  return suffix ? `${base} — ${suffix}` : base;
}

export function staffEmailPlaceholder(localPart = 'you'): string {
  return `${localPart}@${TENANT.staffEmailDomain}`;
}
