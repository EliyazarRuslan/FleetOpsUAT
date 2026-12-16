import { fmtDate } from '@/lib/format/date';

/** Date cell text: shared "9 Oct 2026" format, '—' when blank. */
export function dateOrDash(v: string | null | undefined): string {
  return fmtDate(v, '—');
}

export { fmtMoney } from '@/lib/format/number';
