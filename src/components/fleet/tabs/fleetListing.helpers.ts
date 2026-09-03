import type { StatusTone } from '@/components/ui/StatusBadge';
import { toISODate } from '@/lib/dateField';
import { fmtIsoDate } from '@/lib/sgTime';

export function servicingBadge(level: string | null): { text: string; tone: StatusTone } | null {
  if (!level) return null;
  if (level.includes('4.Overdue')) return { text: 'OVERDUE', tone: 'danger' };
  if (level.includes('3.Servicing Due')) return { text: 'SVC DUE', tone: 'warning' };
  if (level.includes('2.Due Soon')) return { text: 'DUE SOON', tone: 'warning' };
  if (level.includes('1.Not Due')) return { text: 'OK', tone: 'success' };
  return null;
}

// Vehicle-type tone mapping → semantic tone backed by status tokens.
export function vehicleTypeTone(type: string): StatusTone {
  if (type === 'PV') return 'info';
  if (type === 'CV') return 'info';
  return 'neutral';
}

export function s(v: unknown): string { return String(v ?? ''); }

// Format "2026-03-25" → "25 Mar 2026" for display.
export function toDisplayDate(iso: string): string {
  if (!iso) return '';
  return fmtIsoDate(iso);
}

// Coerce any stored date value to `yyyy-mm-dd` for `<input type="date">`.
export function toDateInput(iso: unknown): string {
  return toISODate(iso);
}
