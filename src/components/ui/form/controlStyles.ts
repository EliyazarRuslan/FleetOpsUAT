import { cn } from '@/lib/utils';
import { FOCUS_RING } from '../controlStates';

/** Shared look for text-like form controls (matches Input md: 40px, v2). */
export const CONTROL_CLS = cn(
  'dashboard-control h-10 w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised px-3 text-sm text-ink',
  'placeholder:text-neutral-500 transition-colors',
  FOCUS_RING,
  'disabled:cursor-default disabled:bg-muted-bg disabled:text-ink',
  '[&[readonly]]:cursor-default [&[readonly]]:bg-muted-bg [&[readonly]]:text-ink',
);

export const LOCKED_SHELL_CLS = 'cursor-default bg-muted-bg text-ink';

// Share the lock inset without inheriting Input/Textarea's legacy public-route styles.
export const NATIVE_FIELD_CLS = 'kit-text-field kit-native-field';
