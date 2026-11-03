// Which approval process a quotation enters (spec §6.1, §6.3, D2): the
// vendor's cost before GST. ORIGINAL: its own subtotal. SUPPLEMENTARY: the
// job's already-approved subtotal + this one (cumulative, Q3).
export const DEFAULT_MANAGER_THRESHOLD_SGD = 1000;
export type ApprovalProcessKey = 'GB_QUOTA' | 'GB_QUOTA_MGR';

export function approvalProcessFor(args: {
  subtotal: number;
  approvedSubtotalOnJob: number;
  kind: 'ORIGINAL' | 'SUPPLEMENTARY';
  threshold?: number;
}): ApprovalProcessKey {
  const limit = args.threshold ?? DEFAULT_MANAGER_THRESHOLD_SGD;
  const basis =
    args.kind === 'SUPPLEMENTARY' ? args.approvedSubtotalOnJob + args.subtotal : args.subtotal;
  return Math.round(basis * 100) > Math.round(limit * 100) ? 'GB_QUOTA_MGR' : 'GB_QUOTA';
}
