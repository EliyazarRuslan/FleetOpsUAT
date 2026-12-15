export const AGREEMENT_LABELS: Record<string, string> = {
  ACTIVE: 'Active', OPEN: 'Open', DRAFT: 'Draft', PNDREV: 'Pending revision',
  APPR: 'Approved', WAPPR: 'Waiting for approval', WSTART: 'Waiting to start',
  RENEWALS: 'Renewal', SUSPND: 'Suspended', COMPLETE: 'Completed',
  TERMINATED: 'Terminated', CANCEL: 'Cancelled', EXPIRE: 'Expired',
  CLOSE: 'Closed', INACTIVE: 'Inactive',
};
export const ENDED_AGREEMENT_STATUSES = new Set([
  'COMPLETE', 'TERMINATED', 'CANCEL', 'EXPIRE', 'CLOSE', 'INACTIVE', 'REVISED',
]);

/** What FleetOps stores as an agreement number. Job saves reject anything else. */
export const AGREEMENT_NO_PATTERN = /^[A-Z0-9/_-]{1,50}$/;

export function agreementStatusLabel(raw?: string | null) {
  const key = raw?.trim().toUpperCase();
  if (!key) return null;
  return AGREEMENT_LABELS[key] ?? key.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
}

export function isLiveAgreementStatus(raw?: string | null) {
  const key = raw?.trim().toUpperCase();
  return !!key && !ENDED_AGREEMENT_STATUSES.has(key);
}

export type AgreementLookup =
  | { kind: 'found'; agreementNo: string; status: string | null; live: boolean }
  | { kind: 'none' }
  | { kind: 'unavailable'; reason: 'unconfigured' | 'unreachable' };

export interface AgreementFields {
  agreementNo: string | null;
  agreementSource: 'MAXIMO' | 'MANUAL' | null;
  agreementStatus: string | null;
  agreementCheckedAt: string | null;
}
