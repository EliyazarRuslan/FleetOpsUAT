import type { SemanticTone } from '@/components/ui/StatusBadge';

/* Labels + StatusBadge tones for inspection type. Shared by the inspections
 * list and the inspection detail page. Statuses use the shared StatusBadge
 * map (`status=` prop). */

export const TYPE_LABELS: Record<string, string> = {
  pre_rental: 'Pre-rental',
  post_return: 'Post-return',
  ad_hoc: 'Ad hoc',
};

export const TYPE_TONE: Record<string, SemanticTone> = {
  pre_rental: 'info',
  post_return: 'success',
  ad_hoc: 'neutral',
};

export function typeLabel(type: string): string {
  return TYPE_LABELS[type] ?? type;
}

export function typeTone(type: string): SemanticTone {
  return TYPE_TONE[type] ?? 'neutral';
}
