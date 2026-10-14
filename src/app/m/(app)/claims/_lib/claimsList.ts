import { approvalBucket, type ApprovalBucket } from '@/lib/mobile/statusLanguage';
import type { CustomerClaimDto } from '@/lib/mobile/types';

export type ClaimTab = ApprovalBucket;

export const CLAIM_TABS: readonly ClaimTab[] = ['pending', 'approved', 'rejected'];

const TAB_LABEL: Record<ClaimTab, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
};

export const CATEGORY_LABELS: Record<CustomerClaimDto['category'], string> = {
  ERP: 'ERP',
  PARKING: 'Parking',
  PETROL: 'Petrol',
  DAMAGES: 'Damages',
};

export function claimCategoryLabel(raw: string): string {
  return CATEGORY_LABELS[raw as CustomerClaimDto['category']] ?? raw.replace(/_/g, ' ');
}

/** Claims split by the server's approval status; order within a tab is kept. */
export function bucketClaims(claims: readonly CustomerClaimDto[]): Record<ClaimTab, CustomerClaimDto[]> {
  const out: Record<ClaimTab, CustomerClaimDto[]> = { pending: [], approved: [], rejected: [] };
  for (const c of claims) out[approvalBucket(c.status)].push(c);
  return out;
}

export function claimTabOptions(buckets: Record<ClaimTab, readonly CustomerClaimDto[]> | null) {
  return CLAIM_TABS.map((value) => ({
    value,
    label: buckets ? `${TAB_LABEL[value]} · ${buckets[value].length}` : TAB_LABEL[value],
  }));
}

export const CLAIM_EMPTY: Record<ClaimTab, { title: string; description: string }> = {
  pending: {
    title: 'No claims waiting for approval',
    description: 'Claims you submit stay here until the office approves or rejects them.',
  },
  approved: { title: 'No approved claims yet', description: 'Claims the office approves appear here.' },
  rejected: { title: 'No rejected claims', description: 'Nothing has been rejected.' },
};

export const CLAIM_LIST_COPY = {
  error: { title: "Couldn't load your claims", description: 'Check your signal and try again.' },
  offlineEmpty: {
    title: "You're offline",
    description: "Your claims can't be checked right now. Claims saved on this phone are listed in Sync.",
  },
} as const;

/** Rejected claims: what to do next. The reason itself is not sent to the phone. */
export const REJECTED_NEXT_STEP =
  'Ask the office for the reason. If it needs correcting, raise a new claim with the right details.';
