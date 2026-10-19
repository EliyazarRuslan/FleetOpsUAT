// Which vendor actions a quotation allows (spec §6.2). Pure — the repository
// re-checks the same rule in SQL (status + revision guard) under a row lock.
export const QUOTATION_STATUSES = [
  'AWAITING_VENDOR',
  'PENDING',
  'APPROVED',
  'REJECTED',
  'WITHDRAWN',
] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];
export type VendorAction =
  | 'SAVE_DRAFT'
  | 'SUBMIT'
  | 'AMEND'
  | 'WITHDRAW'
  | 'READY_RETURN'
  | 'ADD_SUPPLEMENTARY';

const ALLOWED: Record<VendorAction, readonly QuotationStatus[]> = {
  SAVE_DRAFT: ['AWAITING_VENDOR', 'REJECTED', 'WITHDRAWN'],
  SUBMIT: ['AWAITING_VENDOR', 'REJECTED', 'WITHDRAWN'],
  AMEND: ['PENDING'],
  WITHDRAW: ['PENDING'],
  READY_RETURN: ['APPROVED'],
  ADD_SUPPLEMENTARY: ['APPROVED'],
};

export function isQuotationStatus(s: string): s is QuotationStatus {
  return (QUOTATION_STATUSES as readonly string[]).includes(s);
}

export function canVendor(action: VendorAction, status: string): boolean {
  return (ALLOWED[action] as readonly string[]).includes(status);
}

export function vendorStatusLabel(status: string, authorisedAt: string | null): string {
  switch (status) {
    case 'AWAITING_VENDOR':
      return 'Quote needed';
    case 'PENDING':
      return 'Waiting for approval';
    case 'APPROVED':
      return authorisedAt ? 'Authorised — proceed' : 'Approved';
    case 'REJECTED':
      return 'Rejected — please revise';
    case 'WITHDRAWN':
      return 'Withdrawn';
    default:
      return status;
  }
}
