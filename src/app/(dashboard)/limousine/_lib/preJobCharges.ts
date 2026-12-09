import { formatJobDate, MAX_CHILD_SEATS } from '@/lib/limousineTrip';
import type { CreditAvailability } from '../_components/useNewJobCosts';

/** A typed seat count: a whole number from 0 to MAX_CHILD_SEATS. */
export function seatCountOf(text: string): number {
  return Math.max(0, Math.min(MAX_CHILD_SEATS, Math.floor(Number(text) || 0)));
}

/** A typed discount: 0–100 to two decimals (0 when not a number). */
export function discountPercentOf(text: string): number {
  const n = Number(text);
  return Number.isFinite(n) ? Math.round(Math.min(100, Math.max(0, n)) * 100) / 100 : 0;
}

/** The line next to the Limousine credit switch. */
export function creditNoteOf(availability: CreditAvailability, pickupDate: string): string {
  switch (availability.state) {
    case 'no-date': return 'Set the PU Date (Route Information) to check this account’s Limousine credits.';
    case 'loading': return 'Checking the Master contract…';
    case 'error': return availability.message;
    case 'no-contract': return `No Master contract for this account on ${formatJobDate(pickupDate)} — no Limousine credits.`;
    default:
      if (availability.creditsLeft <= 0) return 'No Limousine credits left on the Master contract.';
      return `${availability.creditsLeft} Credit${availability.creditsLeft === 1 ? '' : 's'} left`;
  }
}
