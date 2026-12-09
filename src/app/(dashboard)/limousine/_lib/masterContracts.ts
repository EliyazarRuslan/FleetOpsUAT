import { MASTER_CREDITS_MAX } from '@/lib/limousineAccountRates';
import { formatJobDate } from '@/lib/limousineTrip';

const SINGAPORE_DATE_PARTS = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit',
});

/** Today in Singapore as YYYY-MM-DD (`now` for tests). */
export function singaporeDate(now: Date = new Date()): string {
  const parts = SINGAPORE_DATE_PARTS.formatToParts(now);
  const part = (type: string) => parts.find((value) => value.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Limousine Credits as typed → whole number, '' → null (none). */
export function parseCreditsInput(value: string): number | null {
  const digits = value.replace(/\D/g, '').slice(0, String(MASTER_CREDITS_MAX).length);
  return digits ? Math.min(Number(digits), MASTER_CREDITS_MAX) : null;
}

interface LabelledAccount { account_code?: string | null; company_name: string; first_name: string; last_name: string }

/** An account in the Master contract picker: code, company, person, else "Unnamed account". */
export function masterAccountLabel(account: LabelledAccount): string {
  return account.account_code || account.company_name || `${account.first_name} ${account.last_name}`.trim() || 'Unnamed account';
}

/** "01-11-2026 – 30-11-2026" / "01-11-2026 – Ongoing" for the period picker. */
export function masterPeriodOptionLabel(period: { effectiveFrom: string; effectiveTo: string | null }): string {
  return `${formatJobDate(period.effectiveFrom)} – ${period.effectiveTo ? formatJobDate(period.effectiveTo) : 'Ongoing'}`;
}
