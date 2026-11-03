import { fmtDate } from '@/lib/format/date';

/** Date cell text: shared "9 Oct 2026" format, '—' when blank. */
export function dateOrDash(v: string | null | undefined): string {
  return fmtDate(v, '—');
}

export function fmtMoney(v: number | null) {
  if (v === null || v === undefined) return '—';
  return `$${Number(v).toLocaleString('en-SG', { minimumFractionDigits: 2 })}`;
}
