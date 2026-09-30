import { formatCurrency } from '@/lib/utils';
import type { DetailResponse, TimelineEvent } from './completedJobDetail.types';

const SLOT_LABEL: Record<string, string> = {
  '0930': '0930 – 1000',
  '1130': '1130 – 1200',
  '1330': '1330 – 1400',
  OPEN_RENTAL: 'Open Rental',
  CLOSE_RENTAL: 'Close Rental',
  SAFEKEEPING: 'Safekeeping Vehicle',
  RETURNS: 'Open / Close Rental',
  WAITLIST: 'Wait List',
};

export const DASH = '—';

/** Render the value, or an em dash when it is null/undefined (same as `v ?? '—'`). */
export const orDash = <T,>(v: T | null | undefined): T | string => v ?? DASH;

export const moneyOrDash = (n: number | null | undefined): string =>
  (n != null ? formatCurrency(n) : DASH);

export const slotLabel = (timeSlot: string | null): string =>
  (timeSlot ? SLOT_LABEL[timeSlot] ?? timeSlot : DASH);

export function fmtDate(v: string | null): string {
  if (!v) return DASH;
  const d = new Date(v);
  if (isNaN(d.getTime())) return v;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
}

export function fmtDateTime(v: string | null): string {
  if (!v) return DASH;
  const d = new Date(v);
  if (isNaN(d.getTime())) return v;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Singapore',
  });
}

const EVENT_LABEL: Record<string, string> = {
  VIEWED: 'Link opened',
  VERIFIED: 'Checked in (PIN verified)',
  STATUS_CHANGE: 'Status update',
  NOTE: 'Note added',
  REVOKED: 'Link revoked',
  MOBILE_DISPATCHED: 'Dispatched to mobile',
  MOBILE_ACK: 'CCR opened the job',
  REPORT_SUBMITTED: 'Detailing report submitted',
  MOBILE_COMPLETED: 'Job completed',
  MOBILE_CANCELLED: 'Mobile dispatch cancelled',
};

export function eventLabel(ev: TimelineEvent): string {
  if (ev.type === 'STATUS_CHANGE' && ev.status) {
    return `Status → ${ev.status.replace(/_/g, ' ')}`;
  }
  return EVENT_LABEL[ev.type] ?? ev.type.replace(/_/g, ' ').toLowerCase();
}

export type DetailPhase = 'loading' | 'error' | 'ready';

/** Loading wins, then a transport error or an unsuccessful envelope, else ready. */
export function detailPhase(isLoading: boolean, isError: boolean, queryData: DetailResponse | undefined): DetailPhase {
  if (isLoading) return 'loading';
  if (isError || (queryData && !queryData.success)) return 'error';
  return 'ready';
}
