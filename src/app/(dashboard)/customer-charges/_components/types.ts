/**
 * Shared types for the Customer Charges feature.
 * Mirrors the row shape returned by `GET /api/customer-charges`.
 */

export type ChargeStatus = 'DRAFT' | 'SENT' | 'PAID' | 'WAIVED' | 'DISPUTED';

export type ChargeSourceType = 'BREAKDOWN' | 'JOB' | 'QUOTATION';

export type ChargeCategory =
  | 'CLAIM_OWN_DAMAGE'
  | 'CLAIM_THIRD_PARTY'
  | 'WORKSHOP_PASSTHROUGH'
  | 'TOW_PASSTHROUGH'
  | 'MISC';

export interface CustomerCharge {
  id: string;
  charge_ref: string;
  source_type: ChargeSourceType;
  breakdown_id: string | null;
  job_id: string | null;
  quotation_id: number | null;
  customer_code: string | null;
  customer_name: string | null;
  vehicle_id: string | null;
  category: string;
  amount: number;
  tax_amount: number | null;
  status: ChargeStatus;
  description: string | null;
  created_by_user_id: number | null;
  approved_by_user_id: number | null;
  sent_at: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export const CATEGORY_OPTIONS: ReadonlyArray<{ label: string; value: ChargeCategory }> = [
  { label: 'Own damage claim', value: 'CLAIM_OWN_DAMAGE' },
  { label: 'Third-party claim', value: 'CLAIM_THIRD_PARTY' },
  { label: 'Workshop passthrough', value: 'WORKSHOP_PASSTHROUGH' },
  { label: 'Tow passthrough', value: 'TOW_PASSTHROUGH' },
  { label: 'Miscellaneous', value: 'MISC' },
];

export const STATUS_OPTIONS: ReadonlyArray<{ label: string; value: ChargeStatus | '' }> = [
  { label: 'All Statuses', value: '' },
  { label: 'Draft', value: 'DRAFT' },
  { label: 'Sent', value: 'SENT' },
  { label: 'Paid', value: 'PAID' },
  { label: 'Waived', value: 'WAIVED' },
  { label: 'Disputed', value: 'DISPUTED' },
];

export const SOURCE_OPTIONS: ReadonlyArray<{ label: string; value: ChargeSourceType }> = [
  { label: 'Breakdown', value: 'BREAKDOWN' },
  { label: 'Job', value: 'JOB' },
  { label: 'Quotation', value: 'QUOTATION' },
];

export function humanizeCategory(value: string): string {
  const match = CATEGORY_OPTIONS.find((opt) => opt.value === value);
  if (match) return match.label;
  return value
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
