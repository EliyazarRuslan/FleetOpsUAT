/** What a Farm-Out job costs us: the job priced against its subcon's rate sheet
 *  (Rates → Subcon Rates) with the same rules as the customer fare. A blank
 *  subcon cell is "not quoted" — it never falls back to General Rates. */
import { calculateFare, withAdditionalItems, type AdditionalCharge, type FareInput, type FareResult, type RateSet } from './limousineRates';
import { additionalChargeKey, type SubconRateValues } from './limousineSubconRates';
import { noAdditionalItems } from './limousineTrip';

const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();

export function calculateSubconCost(
  job: FareInput & { vehicleType: string },
  subcon: { name: string; rates: SubconRateValues },
  /** General Rates → Additional charges: the item list the subcon's prices key onto. */
  generalCharges: readonly AdditionalCharge[],
): FareResult {
  if (!job.vehicleType.trim()) return { ok: false, error: 'Set a Vehicle Type to price the subcon cost.' };
  const set: RateSet = job.peakEvent ? 'peak' : 'standard';
  const row = subcon.rates[set].find((r) => normalize(r.vehicleType) === normalize(job.vehicleType));
  if (!row) return { ok: false, error: `${subcon.name} has no ${job.peakEvent ? 'Peak Period' : 'Normal Period'} rates for ${job.vehicleType.trim()}.` };
  const where = (error: string) => error
    .replace(/in the (Peak Event rates matrix|matrix)/, `in ${subcon.name}'s ${job.peakEvent ? 'Peak Period' : 'Normal Period'} rates`)
    .replace(/in General rates( → Additional charges)?/, `in ${subcon.name}'s Subcon Rates$1`);
  const base = calculateFare(job, row.values, { malaysiaRates: subcon.rates.malaysia });
  if (!base.ok) return { ok: false, error: where(base.error) };
  const charges = generalCharges.map((c) => ({
    ...c,
    charge: subcon.rates.additionalCharges.find((s) => s.code === additionalChargeKey(c))?.charge ?? '',
    description: '',
  }));
  const priced = withAdditionalItems(base, job.items ?? noAdditionalItems, job.vehicleType, charges);
  return priced.ok ? priced : { ok: false, error: where(priced.error) };
}
