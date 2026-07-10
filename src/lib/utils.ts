// Hoisted at module scope so the formatter is constructed once.
const SGD_CURRENCY_FORMATTER = new Intl.NumberFormat('en-SG', {
  style: 'currency',
  currency: 'SGD',
});

export function formatCurrency(amount: number | null | undefined): string {
  if (amount == null) return '-';
  return SGD_CURRENCY_FORMATTER.format(amount);
}

// Business operates in Singapore. Pin locale + timeZone so server (UTC/C locale)
// and client render identically and dates read as SGT regardless of viewer.
const SG_LOCALE = 'en-SG';
const SG_TIME_ZONE = 'Asia/Singapore';

export function formatDate(date: string | Date | null): string {
  if (!date) return '—';
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toLocaleDateString(SG_LOCALE, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: SG_TIME_ZONE,
  });
}

export function formatTime(date: string | Date | null): string {
  if (!date) return '—';
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toLocaleTimeString(SG_LOCALE, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: SG_TIME_ZONE,
  });
}

export function formatDateTime(date: string | Date | null): string {
  if (!date) return '—';
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toLocaleString(SG_LOCALE, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: SG_TIME_ZONE,
  });
}

import { twMerge } from 'tailwind-merge';

export function cn(...classes: (string | false | null | undefined)[]): string {
  return twMerge(classes.filter(Boolean).join(' '));
}
