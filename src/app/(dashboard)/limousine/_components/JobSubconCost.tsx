'use client';

import { useQuery } from '@tanstack/react-query';
import { formatSgd, totalCents, type ChargeLine } from '@/lib/limousineCharges';

interface SubconCostResponse { success: boolean; data: { subconId: string | null; subconName: string; lines: ChargeLine[] } | null }
interface ChargesResponse { success: boolean; data: { lines: ChargeLine[] } }

async function readJson<T>(url: string, fallback: string): Promise<T> {
  const response = await fetch(url);
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) throw new Error(result.error || fallback);
  return result as T;
}

/** Under Edit Charges on a Farm-Out job: the subcon cost saved when the job was
 *  created, and the margin against the job's saved charges. */
export default function JobSubconCost({ jobId }: { jobId: string }) {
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
  if (cost.isError) return <p role="alert" className="mt-2 text-xs text-[var(--color-danger)]">{cost.error.message}</p>;
  const saved = cost.data?.data;
  if (!saved) return <p className="mt-2 text-xs text-neutral-500">No subcon cost saved for this job.</p>;
  const costCents = totalCents(saved.lines);
  const chargeLines = charges.data?.data.lines ?? [];
  const margin = chargeLines.length ? totalCents(chargeLines) - costCents : null;
  return (
    <section aria-label="Subcon cost" className="mt-2 rounded-lg border border-[var(--color-warm-border)] p-3 text-sm">
      <h3 className="text-sm font-bold uppercase tracking-[var(--tracking-label)] text-[var(--color-charcoal)]">Subcon cost — {saved.subconName}</h3>
      <dl className="mt-2 grid gap-1 text-xs">
        {saved.lines.map((line, index) => (
          <div key={`${line.chargeType}-${index}`} className="flex items-start justify-between gap-3">
            <dt className="min-w-0 whitespace-pre-line text-neutral-700">{line.description}</dt>
            <dd className="shrink-0 tabular-nums">{formatSgd(totalCents([line]))}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-3 border-t border-[var(--color-warm-border)] pt-1 font-semibold">
          <dt>Total</dt><dd className="tabular-nums">{formatSgd(costCents)}</dd>
        </div>
      </dl>
      {margin !== null && (
        <p className={`mt-2 flex justify-between text-sm font-semibold ${margin < 0 ? 'text-[var(--color-danger)]' : 'text-[var(--color-success)]'}`}>
          <span>Margin (saved charges − subcon cost)</span><span className="tabular-nums">{formatSgd(margin)}</span>
        </p>
      )}
    </section>
  );
}
