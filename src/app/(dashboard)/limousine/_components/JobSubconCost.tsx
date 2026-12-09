'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import JobChargesPanel, { type JobFareFacts } from './JobChargesPanel';
import { CHARGE_TYPE_LABEL, formatSgd, totalCents, type ChargeLine } from '@/lib/limousineCharges';
import { compareCosts, type CostLine } from '@/lib/limousineCostComparison';
import CostComparisonList from './CostComparisonList';
import { SUBCON_COST_TEXT } from '../_lib/statusStyle';

interface SubconCostResponse { success: boolean; data: { subconId: string | null; subconName: string; lines: ChargeLine[] } | null }
interface ChargesResponse { success: boolean; data: { lines: ChargeLine[] } }

async function readJson<T>(url: string, fallback: string): Promise<T> {
  const response = await fetch(url);
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) throw new Error(result.error || fallback);
  return result as T;
}

const costLines = (lines: readonly ChargeLine[]): CostLine[] =>
  lines.map((line) => ({ chargeType: line.chargeType, description: line.description || CHARGE_TYPE_LABEL[line.chargeType], cents: totalCents([line]) }));

/** Edit Charges on a Farm-Out job: the charges editor with the subcon comparison
 *  under it, following the charges as they are edited (before Save charges). */
export function FarmOutJobCharges({ jobId, fare }: { jobId: string; fare: JobFareFacts }) {
  const [liveLines, setLiveLines] = useState<ChargeLine[] | null>(null);
  return (
    <>
      <JobChargesPanel jobId={jobId} fare={fare} onLinesChange={setLiveLines} />
      <JobSubconCost jobId={jobId} liveLines={liveLines} />
    </>
  );
}

/** Under Edit Charges on a Farm-Out job: the job's charges with the subcon cost
 *  (saved when the job was created) in brackets, then Total, Subcon total, Margin
 *  and Margin percentage. liveLines: the charges as being edited; else the saved ones. */
export default function JobSubconCost({ jobId, liveLines = null }: { jobId: string; liveLines?: ChargeLine[] | null }) {
  const cost = useQuery<SubconCostResponse>({
    queryKey: ['limousine-job-subcon-cost', jobId],
    queryFn: () => readJson(`/api/bookings/${jobId}/subcon-cost`, 'Unable to load subcon cost'),
  });
  // Same key as Edit Charges, so the margin follows saved charge edits.
  const charges = useQuery<ChargesResponse>({
    queryKey: ['limousine-job-charges', jobId],
    queryFn: () => readJson(`/api/bookings/${jobId}/charges`, 'Unable to load charges'),
  });

  if (cost.isLoading) return <p className="mt-2 text-xs text-neutral-500">Loading subcon cost...</p>;
  if (cost.isError) return <p role="alert" className="mt-2 text-xs text-[var(--status-danger-fg)]">{cost.error.message}</p>;
  const saved = cost.data?.data;
  if (!saved) return <p className="mt-2 text-xs text-neutral-500">No subcon cost saved for this job.</p>;
  const chargeLines = liveLines ?? charges.data?.data.lines ?? [];
  return (
    <section aria-label="Subcon cost" className="mt-2 rounded-lg border border-[var(--color-warm-border)] p-3 text-sm">
      <h3 className="mb-2 text-sm font-bold uppercase tracking-[var(--tracking-label)] text-ink">Charges vs subcon cost — {saved.subconName}</h3>
      {charges.isLoading && !liveLines ? <p className="text-xs text-neutral-500">Loading charges...</p>
        : chargeLines.length
          ? <CostComparisonList comparison={compareCosts(costLines(chargeLines), costLines(saved.lines))} subconName={saved.subconName} />
          : (
            <>
              <p className="text-xs text-neutral-500">No charges yet — add charges above to see the margin.</p>
              <p className={`mt-1 flex justify-between text-sm font-semibold ${SUBCON_COST_TEXT}`}>
                <span>Subcon total</span><span className="tabular-nums">{formatSgd(totalCents(saved.lines))}</span>
              </p>
            </>
          )}
    </section>
  );
}
