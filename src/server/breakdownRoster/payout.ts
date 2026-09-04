import type { PayoutReport } from '@/lib/breakdownRoster/types';
import { monthRange } from '@/lib/breakdownRoster/rotation';
import { computePayout } from '@/lib/breakdownRoster/payout';
import { listDays } from './days';
import { listRates } from './rates';
import { loadHolidaySet } from './holidays';
import { listAdjustments } from './adjustments';
import { loadCrew } from './crew';

/** Monthly payout: roster days × rate in force × day type, plus adjustments. */
export async function buildPayout(month: string): Promise<PayoutReport> {
  const { from, to } = monthRange(month);
  const [days, rates, holidays, adjustments, crew] = await Promise.all([
    listDays(from, to),
    listRates(),
    loadHolidaySet(from, to),
    listAdjustments(month),
    loadCrew(),
  ]);
  return computePayout({ month, from, to, days, rates, holidays, adjustments, crew });
}
