import type { Agreement } from './types';

/** One rental agreement with every vehicle on it. */
export interface AgreementGroup {
  agreement: string;
  /** Agreement-level terms: the header line (no vehicle), blanks filled from a vehicle line. */
  terms: Agreement;
  /** One line per vehicle on the agreement, repeated vehicles dropped. */
  vehicles: Agreement[];
}

const isBlank = (v: unknown) => v == null || v === '';
const hasVehicle = (a: Agreement) => !isBlank(a.assetNum) || !isBlank(a.assetRegistrationNo);

function fillBlanks(base: Agreement, fallback: Agreement | undefined): Agreement {
  if (!fallback) return base;
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(fallback)) {
    if (isBlank(merged[key])) merged[key] = value;
  }
  return merged as unknown as Agreement;
}

function buildGroup(agreement: string, lines: Agreement[]): AgreementGroup {
  const seen = new Set<string>();
  const vehicles = lines.filter(hasVehicle).filter((v) => {
    const key = `${v.assetNum ?? ''}|${v.assetRegistrationNo ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const header = lines.find((l) => !hasVehicle(l));
  const terms = header ? fillBlanks(header, vehicles[0]) : vehicles[0];
  return { agreement, terms, vehicles };
}

/**
 * The agreements table stores one header line (no vehicle) plus one line per
 * vehicle for most agreements, so a raw list shows each agreement two or more
 * times. Fold the lines back into one entry per agreement, keeping API order.
 */
export function groupAgreements(rows: Agreement[]): AgreementGroup[] {
  const byAgreement = new Map<string, Agreement[]>();
  for (const r of rows) {
    byAgreement.set(r.agreement, [...(byAgreement.get(r.agreement) ?? []), r]);
  }
  return [...byAgreement].map(([agreement, lines]) => buildGroup(agreement, lines));
}

/** Comma-joined plates on an agreement (reg no, else vehicle number) for `RegNosCell`. */
export function agreementPlates(group: AgreementGroup): string {
  return group.vehicles.map((v) => v.assetRegistrationNo || v.assetNum || '').filter(Boolean).join(', ');
}
