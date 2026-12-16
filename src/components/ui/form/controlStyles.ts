import { cn } from '@/lib/utils';
import { FOCUS_RING, LOCKED_FIELD } from '../controlStates';

/** Shared look for text-like form controls (matches Input md: 40px, v2). */
export const CONTROL_CLS = cn(
  'dashboard-control h-10 w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised px-3 text-sm text-ink',
  'placeholder:text-neutral-500 transition-colors',
  FOCUS_RING,
  'disabled:cursor-default disabled:bg-muted-bg disabled:text-ink',
  '[&[readonly]]:cursor-default [&[readonly]]:bg-muted-bg [&[readonly]]:text-ink',
);

// Keep the size's original px-* padding wherever the lock is hidden, including body portals.
export const LOCKED_SHELL_CLS = LOCKED_FIELD.replace('pr-9', '@min-[96px]:[body:has(.dashboard-theme)_&]:pr-9');
