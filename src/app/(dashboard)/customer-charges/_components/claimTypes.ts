/**
 * Shared types for the Field Claims review feature (Module F, Layer 3).
 * Mirrors the shape returned by `GET /api/customer-claims`.
 */

import type { SemanticTone } from '@/components/ui/StatusBadge';

export type ClaimCategory = 'ERP' | 'PARKING' | 'PETROL' | 'DAMAGES';

export type ClaimStatus = 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'BILLED';

export interface ClaimPhotoDto {
  id: string;
  url: string;
  mimeType?: string;
  sizeBytes?: number;
}

export interface CustomerClaimDto {
  id: string;
  claimRef: string;
  category: ClaimCategory;
  amount: number;
  description?: string;
  status: ClaimStatus;
  claimantName?: string;
  claimantEmail?: string;
  vehicleId?: string;
  jobId?: string;
  customerCode?: string;
  customerName?: string;
  createdAt: string;
  reviewedAt?: string;
  rejectionReason?: string;
  chargeId?: string;
  photos: ClaimPhotoDto[];
}

export const CATEGORY_OPTIONS: ReadonlyArray<{ label: string; value: ClaimCategory }> = [
  { label: 'ERP', value: 'ERP' },
  { label: 'Parking', value: 'PARKING' },
  { label: 'Petrol', value: 'PETROL' },
  { label: 'Damages', value: 'DAMAGES' },
];

export const STATUS_OPTIONS: ReadonlyArray<{ label: string; value: ClaimStatus | '' }> = [
  { label: 'All Statuses', value: '' },
  { label: 'Submitted', value: 'SUBMITTED' },
  { label: 'Approved', value: 'APPROVED' },
  { label: 'Rejected', value: 'REJECTED' },
  { label: 'Billed', value: 'BILLED' },
];

/**
 * Category → StatusBadge tone. Categories are descriptive, not workflow
 * states, so they all resolve to `neutral` to read as quiet labels rather
 * than competing with the status pill for emphasis.
 */
export const CATEGORY_TONE: Record<ClaimCategory, SemanticTone> = {
  ERP: 'neutral',
  PARKING: 'neutral',
  PETROL: 'neutral',
  DAMAGES: 'neutral',
};

/**
 * Status → StatusBadge tone. SUBMITTED reads as in-flight (info), APPROVED as
 * success, REJECTED as danger, BILLED as a settled success variant.
 */
export const STATUS_TONE: Record<ClaimStatus, SemanticTone> = {
  SUBMITTED: 'info',
  APPROVED: 'success',
  REJECTED: 'danger',
  BILLED: 'success',
};

const CATEGORY_LABELS: Record<ClaimCategory, string> = {
  ERP: 'ERP',
  PARKING: 'Parking',
  PETROL: 'Petrol',
  DAMAGES: 'Damages',
};

/** Human-friendly category label, with a safe fallback for unknown values. */
export function humanizeCategory(value: string): string {
  if (value in CATEGORY_LABELS) return CATEGORY_LABELS[value as ClaimCategory];
  return value
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
