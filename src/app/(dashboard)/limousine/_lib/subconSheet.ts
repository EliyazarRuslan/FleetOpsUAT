import { CHAUFFEUR_RATE_FIELDS, isRateFieldValueValid, type ChauffeurRateKey, type ChauffeurRates } from '@/lib/limousineRates';
import { MALAYSIA_DESTINATIONS, type MalaysiaDestination } from '@/lib/limousineTrip';
import {
  emptySubconRowValues, SUBCON_RATE_FIELDS,
  type SubconRateFieldKey, type SubconRateValues, type SubconRowValues,
} from '@/lib/limousineSubconRates';

export type SubconPeriod = 'standard' | 'peak';
export type SubconMalaysiaKey = 'malaysia' | 'peakMalaysia';
export interface SubconPeriodTab { id: SubconPeriod; label: string; malaysia: SubconMalaysiaKey }

export const SUBCON_PERIODS: readonly SubconPeriodTab[] = [
  { id: 'standard', label: 'Normal Period', malaysia: 'malaysia' },
  { id: 'peak', label: 'Peak Period', malaysia: 'peakMalaysia' },
];
export const SUBCON_MONEY = { kind: 'money' } as const;
/** Malaysia minimum booking: hours with up to 1 decimal ("5", "4.5"). */
const MALAYSIA_HOURS_RE = /^\d{1,3}(\.\d)?$/;
export const malaysiaHoursValid = (v: string) => !v.trim() || MALAYSIA_HOURS_RE.test(v.trim());
export const malaysiaHoursText = (v: string) => (v.trim() ? `${v.trim()} hr${v.trim() === '1' ? '' : 's'}` : '—');
const BLANK_CHAUFFEUR = Object.fromEntries(CHAUFFEUR_RATE_FIELDS.map((f) => [f.key, ''])) as ChauffeurRates;

export const subconPeriodTab = (period: SubconPeriod): SubconPeriodTab =>
  SUBCON_PERIODS.find((p) => p.id === period) ?? SUBCON_PERIODS[0];

export const subconChauffeur = (rates: SubconRateValues): ChauffeurRates => rates.chauffeur ?? BLANK_CHAUFFEUR;

/** Every Vehicle type plus any model the sheet already prices, sorted by name. */
export function subconModels(vehicleTypes: readonly string[], rates: SubconRateValues): string[] {
  return Array.from(new Set([
    ...vehicleTypes,
    ...rates.standard.map((row) => row.vehicleType),
    ...rates.peak.map((row) => row.vehicleType),
  ])).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
}

/** One model's values in a period (blank when not priced yet). */
export function subconRowOf(rates: SubconRateValues, set: SubconPeriod, model: string): SubconRowValues {
  return rates[set].find((row) => row.vehicleType.toLowerCase() === model.toLowerCase())?.values ?? emptySubconRowValues();
}

/** The whole sheet is saveable: vehicle rows, Malaysia cells and chauffeur rates. */
export function subconSheetValid(rates: SubconRateValues): boolean {
  const rowsOk = SUBCON_PERIODS.every((p) => rates[p.id].every((row) => SUBCON_RATE_FIELDS.every((f) => isRateFieldValueValid(f, row.values[f.key]))));
  const malaysiaOk = SUBCON_PERIODS.every((p) => MALAYSIA_DESTINATIONS.every((d) => {
    const cell = rates[p.malaysia][d];
    return malaysiaHoursValid(cell.minHours) && isRateFieldValueValid(SUBCON_MONEY, cell.rate);
  }));
  const chauffeur = subconChauffeur(rates);
  return rowsOk && malaysiaOk && CHAUFFEUR_RATE_FIELDS.every((f) => isRateFieldValueValid(SUBCON_MONEY, chauffeur[f.key]));
}

/** The sheet with one vehicle cell changed (the model's row moves last, as before). */
export function withSubconCell(rates: SubconRateValues, period: SubconPeriod, model: string, key: SubconRateFieldKey, value: string): SubconRateValues {
  const values = { ...subconRowOf(rates, period, model), [key]: value };
  const others = rates[period].filter((row) => row.vehicleType.toLowerCase() !== model.toLowerCase());
  return { ...rates, [period]: [...others, { vehicleType: model, values }] };
}

export function withSubconMalaysia(
  rates: SubconRateValues, period: SubconPeriod, destination: MalaysiaDestination, field: 'minHours' | 'rate', value: string,
): SubconRateValues {
  const key = subconPeriodTab(period).malaysia;
  const malaysia = rates[key];
  return { ...rates, [key]: { ...malaysia, [destination]: { ...malaysia[destination], [field]: value } } };
}

export function withSubconChauffeur(rates: SubconRateValues, key: ChauffeurRateKey, value: string): SubconRateValues {
  return { ...rates, chauffeur: { ...subconChauffeur(rates), [key]: value } };
}
