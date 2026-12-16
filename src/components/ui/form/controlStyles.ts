import { cn } from '@/lib/utils';
import { DISABLED_CONTROL, FOCUS_RING } from '../controlStates';

/** Shared look for text-like form controls (matches Input md: 40px, v2). */
export const CONTROL_CLS = cn(
  'dashboard-control h-10 w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised px-3 text-sm text-ink',
  'placeholder:text-neutral-500 transition-colors',
  FOCUS_RING,
  DISABLED_CONTROL,
);
