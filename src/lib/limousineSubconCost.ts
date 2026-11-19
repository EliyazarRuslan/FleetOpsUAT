/** What a Farm-Out job costs us: the job priced against its subcon's rate sheet
 *  (Rates → Subcon Rates) with the same rules as the customer fare. A blank
 *  subcon cell is "not quoted" — it never falls back to General Rates.
 *  Transfer base: Arrival when the first pickup is an airport, else Departure
 *  when the last dropoff is an airport, else Transfer. Disposal bills at least
 *  the row's Minimum Disposal Hours (blank: 3h, Peak 4h). Outside City is the
 *  vehicle row's surcharge (one per job). */
import {
  ADDITIONAL_CHARGE_CODES, calculateFare, emptyRateValues, withAdditionalItems,
  type AdditionalCharge, type FareInput, type FareResult, type RateSet, type RateValues,
} from './limousineRates';
import { additionalChargeKey, SUBCON_MATRIX_CHARGE_CODES, type SubconRateValues, type SubconRowValues } from './limousineSubconRates';
import { noAdditionalItems } from './limousineTrip';

const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();

type TransferKind = 'arrival' | 'departure' | 'transfer';

const TRANSFER_LABEL: Record<TransferKind, { rate: string; line: string }> = {
  arrival: { rate: 'Arrival', line: 'Arrival — pickup at airport' },
  departure: { rate: 'Departure', line: 'Departure — dropoff at airport' },
  transfer: { rate: 'Transfer', line: 'Transfer' },
};

function transferKind(job: FareInput): TransferKind {
  if (job.pickups[0]?.locationType === 'AIRPORT') return 'arrival';
  if (job.dropoffs.at(-1)?.locationType === 'AIRPORT') return 'departure';
  return 'transfer';
}

/** The subcon row in the shape calculateFare reads. The Transfer base is
 *  pre-picked, so both of calculateFare's Transfer cells carry it. */
function fareRate(values: SubconRowValues, kind: TransferKind): RateValues {
  const transfer = values[kind === 'arrival' ? 'arrivalRate' : kind === 'departure' ? 'departureRate' : 'transferRate'];
  return {
    ...emptyRateValues(),
    transferAirportRate: transfer,
    transferRate: transfer,
    disposalHourlyRate: values.disposalHourlyRate,
    minDisposalHours: values.minDisposalHours,
    midnightSurcharge: values.midnightSurcharge,
    extraStopRate: values.stopoverCharge,
  };
}

export function calculateSubconCost(
  job: FareInput & { vehicleType: string },
  subcon: { name: string; rates: SubconRateValues },
  /** General Rates → Additional charges: what a subcon charges for seats etc. */
  generalCharges: readonly AdditionalCharge[],
): FareResult {
  if (!job.vehicleType.trim()) return { ok: false, error: 'Set a Vehicle Type to price the subcon cost.' };
  const set: RateSet = job.peakEvent ? 'peak' : 'standard';
  const period = job.peakEvent ? 'Peak Period' : 'Normal Period';
  const row = subcon.rates[set].find((r) => normalize(r.vehicleType) === normalize(job.vehicleType));
  if (!row) return { ok: false, error: `${subcon.name} has no ${period} rates for ${job.vehicleType.trim()}.` };
  const missing = (label: string): FareResult => ({ ok: false, error: `No "${label}" rate in ${subcon.name}'s ${period} rates for this vehicle type.` });
  const where = (error: string) => error
    .replace(/in the (Peak Event rates matrix|matrix)/, `in ${subcon.name}'s ${period} rates`)
    .replace(/in General rates( → Additional charges)?/, `in ${subcon.name}'s Subcon Rates$1`);

  const kind = job.serviceType === 'TRANSFER' ? transferKind(job) : 'transfer';
  // The subcon's own Minimum Disposal Hours; blank keeps the 3h / 4h (Peak) default.
  const minHours = row.values.minDisposalHours.trim();
  const fare = calculateFare(job, fareRate(row.values, kind), {
    malaysiaRates: job.peakEvent ? subcon.rates.peakMalaysia : subcon.rates.malaysia,
    disposalMinHours: minHours ? Number(minHours) : undefined,
  });
  if (!fare.ok) {
    if (job.serviceType === 'TRANSFER' && /"Transfer (Standard|Pickup at airport)"/.test(fare.error)) return missing(TRANSFER_LABEL[kind].rate);
    return { ok: false, error: where(fare.error.replace('"Extra pickup/dropoff location"', '"Stopover charge"')) };
  }
  const base = job.serviceType === 'TRANSFER'
    ? { ...fare, lines: fare.lines.map((line) => line.chargeType === 'BASE_FARE'
      ? { ...line, description: line.description.replace(/Transfer — (standard|pickup at airport)/, TRANSFER_LABEL[kind].line) }
      : line) }
    : fare;

  const items = job.items ?? noAdditionalItems;
  const outsideCity = row.values.outsideCitySurcharge.trim();
  if (items.outsideCity && !outsideCity) return missing('Outside City surcharge');
  // Seats etc. cost the General Rates price (subcons charge the same); Outside
  // City reads the vehicle row's single surcharge for both General rows.
  const charges = generalCharges.map((c) => ({
    ...c,
    charge: SUBCON_MATRIX_CHARGE_CODES.includes(additionalChargeKey(c)) ? outsideCity : c.charge,
    description: '',
  }));
  // A subcon may quote Outside City although General Rates lacks the row.
  for (const code of [ADDITIONAL_CHARGE_CODES.OUTSIDE_CITY_LARGE, ADDITIONAL_CHARGE_CODES.OUTSIDE_CITY_STANDARD]) {
    if (!charges.some((c) => c.code === code)) charges.push({ id: code, code, item: 'Outside city area', charge: outsideCity, description: '' });
  }
  return withAdditionalItems(base, items, job.vehicleType, charges);
}
