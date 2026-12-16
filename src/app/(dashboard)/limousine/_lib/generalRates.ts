import { fmtMoneyShort } from '@/lib/format/number';
import { amountToCents } from '@/lib/limousineCharges';
import { MALAYSIA_DESTINATIONS } from '@/lib/limousineTrip';
import { CHAUFFEUR_RATE_FIELDS, isRateValueValid, type ChauffeurRates, type MalaysiaRates } from '@/lib/limousineRates';

export interface GeneralRates { chauffeur: ChauffeurRates; malaysia: MalaysiaRates }
export type GeneralRatesPart = 'malaysia' | 'chauffeur';

/** "SGD 95 per hour" / "SGD 12.50 per hour" / "—". */
export function perHour(v: string): string {
  const cents = amountToCents(v);
  if (cents === null) return '—';
  return `${fmtMoneyShort(cents / 100)} per hour`;
}

const HOURS_RE = /^\d{1,3}(\.\d)?$/;
/** Malaysia minimum booking: blank, or hours with up to 1 decimal. */
export const hoursValid = (v: string) => v.trim() === '' || HOURS_RE.test(v.trim());

/** Every cell of the edited part is a valid amount (and, for Malaysia, hours). */
export function generalRatesValid(part: GeneralRatesPart, values: GeneralRates | null | undefined): boolean {
  if (!values) return false;
  if (part === 'chauffeur') return CHAUFFEUR_RATE_FIELDS.every((f) => isRateValueValid(values.chauffeur[f.key]));
  return MALAYSIA_DESTINATIONS.every((d) => isRateValueValid(values.malaysia[d].rate) && hoursValid(values.malaysia[d].minHours));
}

/** What Save sends: the saved rates with only the edited part replaced. */
export function generalRatesPayload(part: GeneralRatesPart, saved: GeneralRates | undefined, draft: GeneralRates) {
  return part === 'chauffeur' ? { ...saved, chauffeur: draft.chauffeur } : { ...saved, malaysia: draft.malaysia };
}
