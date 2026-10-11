import { fmtDate, fmtDateTime, fmtTime } from './format/date';
// Hoisted at module scope so the formatter is constructed once.
const SGD_CURRENCY_FORMATTER = new Intl.NumberFormat('en-SG', {
  style: 'currency',
  currency: 'SGD',
});

export function formatCurrency(amount: number | null | undefined): string {
  if (amount == null) return '-';
  return SGD_CURRENCY_FORMATTER.format(amount);
}

// Dates render through the one dashboard format (src/lib/format/date.ts):
// "9 Oct 2026", "16:29", "9 Oct 2026, 16:29" — all Singapore time.
export function formatDate(date: string | Date | null): string {
  return fmtDate(date, '—');
}

export function formatTime(date: string | Date | null): string {
  return fmtTime(date, '—');
}

export function formatDateTime(date: string | Date | null): string {
  return fmtDateTime(date, '—');
}

import { twMerge } from 'tailwind-merge';

export function cn(...classes: (string | false | null | undefined)[]): string {
  return twMerge(classes.filter(Boolean).join(' '));
}
