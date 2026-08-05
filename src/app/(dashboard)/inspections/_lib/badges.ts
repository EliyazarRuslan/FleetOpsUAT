import type { SemanticTone } from '@/components/ui/StatusBadge';

/* Labels + StatusBadge tones for inspection type/status. Shared by the
 * inspections list and the inspection detail page so a status never renders
 * two different colours. */

export const TYPE_LABELS: Record<string, string> = {
  pre_rental: 'Pre-Rental',
  post_return: 'Post-Return',
  ad_hoc: 'Ad-Hoc',
};

export const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  in_progress: 'In Progress',
  submitted: 'Submitted',
  reviewed: 'Reviewed',
  approved: 'Approved',
  disputed: 'Disputed',
};

export const TYPE_TONE: Record<string, SemanticTone> = {
  pre_rental: 'info',
  post_return: 'success',
  ad_hoc: 'neutral',
};

export const STATUS_TONE: Record<string, SemanticTone> = {
  draft: 'neutral',
  in_progress: 'warning',
  submitted: 'info',
  reviewed: 'info',
  approved: 'success',
  disputed: 'danger',
};

export function typeLabel(type: string): string {
  return TYPE_LABELS[type] ?? type;
}

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

export function typeTone(type: string): SemanticTone {
  return TYPE_TONE[type] ?? 'neutral';
}

export function statusTone(status: string): SemanticTone {
  return STATUS_TONE[status] ?? 'neutral';
}
