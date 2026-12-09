import { formatJobDate } from '@/lib/limousineTrip';

/** "01-11-2026 – 30-11-2026" (or "– Ongoing") — a Master contract is identified by its period. */
export const contractPeriodText = (from: string, to: string | null) => `${formatJobDate(from)} – ${to ? formatJobDate(to) : 'Ongoing'}`;
