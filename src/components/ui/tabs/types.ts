import type { ReactNode } from 'react';

export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  /** Optional count chip. Coloured only when `countTone` is set and the count is non-zero. */
  count?: number;
  countTone?: 'neutral' | 'warning' | 'danger';
  /** Optional leading icon (decorative). */
  icon?: ReactNode;
}
