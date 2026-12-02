import { cn } from '@/lib/utils';

/** The Back-To-Back sheet's select / textarea shell (tokens only). */
export const FIELD_CLASS = cn(
  'w-full rounded-mobile-control border border-[var(--mobile-control-border)] bg-[var(--color-surface-raised)] px-3 text-mobile-body text-[var(--color-charcoal)]',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-charcoal)] focus-visible:ring-offset-1',
);
