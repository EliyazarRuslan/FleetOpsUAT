/**
 * Workshop information — the fleet-listing facts an SRT reads before deciding
 * where a broken-down vehicle goes (who repairs accidents, who tows, key and
 * clause notes). Shown read-only on the New Recovery Job and runner Breakdown
 * forms once the plate is found; nothing here fills a form field — the SRT
 * picks the workshop from the nature of the breakdown.
 *
 * Mirrors the "Workshop Information" block of the Jotform the SRTs used; the
 * labels follow the CCE Fleet Listing workbook headers.
 */
export interface WorkshopInfo {
  cceCustomer: string | null;
  company: string | null;
  workshop: string | null;
  accidentTo: string | null;
  towingVendor: string | null;
  towPhone: string | null;
  keyPressRemote: string | null;
  keyPressManual: string | null;
  dpsFmp: string | null;
  nextServicingMileage: string | null;
  obuInstallBy: string | null;
  vepInstall: string | null;
  noReplClause: string | null;
}

/** Display order and labels for {@link WorkshopInfo}. */
export const WORKSHOP_INFO_FIELDS: readonly { key: keyof WorkshopInfo; label: string }[] = [
  { key: 'cceCustomer', label: 'CCE Customer' },
  { key: 'company', label: 'Company' },
  { key: 'workshop', label: 'Workshop' },
  { key: 'accidentTo', label: 'Accident To' },
  { key: 'towingVendor', label: 'Towing Vendor' },
  { key: 'towPhone', label: 'Tow Phone' },
  { key: 'keyPressRemote', label: 'Key Press Remote Only' },
  { key: 'keyPressManual', label: 'Key Press Manual Key Only' },
  { key: 'dpsFmp', label: 'DPS FMP' },
  { key: 'nextServicingMileage', label: 'Next Servicing Mileage' },
  { key: 'obuInstallBy', label: 'OBU Install Agent' },
  { key: 'vepInstall', label: 'VEP' },
  { key: 'noReplClause', label: 'No Repl/C&D/Termination Clause' },
];

/** `tel:` href for a phone cell ("6377 0085" → "tel:63770085"); null when the
 *  cell holds no dialable number. */
export function telHref(phone: string | null): string | null {
  const digits = (phone ?? '').replace(/[^\d+]/g, '');
  return digits.replace(/\D/g, '').length >= 6 ? `tel:${digits}` : null;
}
