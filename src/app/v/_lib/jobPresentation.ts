// How a job reads on the vendor home: badge tone, stripe colour and the one
// primary action per bucket. Pure — tested directly.
import type { SemanticTone } from '@/components/ui/StatusBadge';
import { VENDOR_BUCKETS, type VendorBucket, type VendorKpis } from './types';

/** AWAITING_VENDOR/REJECTED need the vendor; PENDING waits on Goldbell; APPROVED is go. */
export function quotationTone(status: string | null): SemanticTone {
  switch (status) {
    case 'AWAITING_VENDOR':
    case 'REJECTED':
      return 'warning';
    case 'PENDING':
      return 'info';
    case 'APPROVED':
      return 'success';
    default:
      return 'neutral';
  }
}

/** Token colour for the card's left stripe, one per tone. */
export const TONE_STRIPE: Readonly<Record<SemanticTone, string>> = {
  warning: 'bg-primary',
  info: 'bg-[var(--status-info-fg)]',
  success: 'bg-success',
  danger: 'bg-danger',
  neutral: 'bg-neutral-400',
};

export const BUCKET_CTA: Readonly<Record<VendorBucket, string>> = {
  ACTION: 'Write quote',
  PENDING: 'View',
  AUTHORISED: 'Open job',
  HISTORY: 'View',
};

export const BUCKET_LABEL: Readonly<Record<VendorBucket, string>> = {
  ACTION: 'Quote needed',
  PENDING: 'Waiting for approval',
  AUTHORISED: 'Authorised',
  HISTORY: 'History',
};

export const BUCKET_EMPTY: Readonly<Record<VendorBucket, string>> = {
  ACTION: 'Nothing needs a quote right now — new jobs land here as soon as Goldbell sends them to you.',
  PENDING: 'No quotes are waiting for approval. Submitted quotes show here until Goldbell decides.',
  AUTHORISED: 'No authorised work at the moment. Approved jobs appear here, ready to start.',
  HISTORY: 'Completed jobs will be listed here once vehicles are returned.',
};

/** Tab count from the KPIs; History carries none. */
export function bucketCount(bucket: VendorBucket, kpis: VendorKpis | undefined): number | null {
  if (!kpis) return null;
  if (bucket === 'ACTION') return kpis.awaitingQuote;
  if (bucket === 'PENDING') return kpis.pendingApproval;
  if (bucket === 'AUTHORISED') return kpis.authorised;
  return null;
}

export function parseBucket(value: string | null): VendorBucket {
  return (VENDOR_BUCKETS as readonly string[]).includes(value ?? '') ? (value as VendorBucket) : 'ACTION';
}

export function parsePage(value: string | null): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/** "4.2 h", or an em dash when nothing has been approved yet. */
export function fmtHours(hours: number | null): string {
  return hours == null || !Number.isFinite(hours) ? '—' : `${hours.toFixed(1)} h`;
}
