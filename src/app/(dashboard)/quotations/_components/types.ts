export interface QuotationItem {
  id?: number;
  item_type: string;
  description: string;
  quantity: number;
  unit_price: number;
  total_price?: number;
  sort_order?: number;
}

export interface Quotation {
  id: number;
  quotation_ref: string;
  wo_num: string | null;
  customer_code: string | null;
  customer_name: string | null;
  vehicle_regno: string | null;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
  status: string;
  valid_until: string | null;
  notes: string | null;
  item_count: number;
  created_at: string;
  created_by: string | null;
}

export type QuotationsListPhase = 'loading' | 'error' | 'empty' | 'ready';

/** Loading → error → first-run empty → table. A filtered empty result is 'ready'
 *  so the table renders its own "no match" row, as before. */
export function quotationsListPhase(args: {
  loading: boolean;
  loadError: string | null;
  count: number;
  statusFilter: string;
}): QuotationsListPhase {
  if (args.loading) return 'loading';
  if (args.loadError) return 'error';
  if (args.count === 0 && !args.statusFilter) return 'empty';
  return 'ready';
}

export const quotationCountLabel = (total: number): string =>
  `${total} quotation${total !== 1 ? 's' : ''}`;

/** Header line: the total, plus a note when the figures only cover one page. */
export const quotationsHeaderDescription = (total: number, pages: number): string =>
  pages > 1 ? `${quotationCountLabel(total)} · figures cover this page` : quotationCountLabel(total);

/** Tooltip shown on actions the current role may not perform. */
export const notPermitted = (allowed: boolean): string | undefined =>
  (allowed ? undefined : 'Not permitted for your role');

/** Status filter: "Pending approval" (draft + sent, server-side) first, then each stored status. */
export const STATUS_FILTER_OPTIONS = [
  { label: 'All statuses', value: '' },
  { label: 'Pending approval', value: 'pending_approval' },
  { label: 'Draft', value: 'draft' },
  { label: 'Sent', value: 'sent' },
  { label: 'Approved', value: 'approved' },
  { label: 'Rejected', value: 'rejected' },
  { label: 'Expired', value: 'expired' },
];

/** Quotations still awaiting a decision. */
export const isPendingStatus = (status: string): boolean => ['draft', 'sent'].includes(status);
