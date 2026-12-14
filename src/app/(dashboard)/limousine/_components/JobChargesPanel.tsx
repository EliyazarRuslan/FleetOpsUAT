'use client';

import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import { isChargeLineReady, MAX_CHARGE_LINES, type CancellationPercent, type ChargeLine } from '@/lib/limousineCharges';
import { fetchEnvelope, jsonInit } from '../_lib/limoFetch';
import { MX_INVOICE_PREVIEW_KEY, MX_INVOICES_QUERY_KEY } from '../_lib/mxInvoices';
import {
  chargeRateNeeds, priceJobCharges, rateSourceText,
  type ChargeQueries, type ChargeRateNeeds, type ChauffeurFareFacts, type JobFareFacts,
} from '../_lib/jobChargePricing';
import {
  billedCalculation, cancellationState, chargesSaveBody, editorLines, filledLines, newDraft, plainLines, recalculatedLines,
  type ChargeDraft,
} from '../_lib/chargeDrafts';
import { useJobChargeRates } from './useJobChargeRates';
import { CalculationBar, CancellationControls, ChargeLineList, ChargeTotals } from './ChargeEditorParts';

export type { ChauffeurFareFacts, JobFareFacts } from '../_lib/jobChargePricing';

interface SavedCharges { lines: ChargeLine[]; cancellation: CancellationPercent | null; credit?: { refunded: boolean } | null }
interface ChargesResponse { success: boolean; data: SavedCharges }

interface JobChargesPanelProps {
  jobId: string;
  /** A Limousine job (priced from the vehicle matrices); null in chauffeur mode. */
  fare: JobFareFacts;
  /** A Chauffeur job — priced from Rates → Chauffeur instead. */
  chauffeur?: ChauffeurFareFacts;
  /** Where the charges load / save (default: the Limousine booking's). */
  chargesUrl?: string;
  /** Rendered right after the panel with the charge lines as currently edited
   *  (saved or not; null while they load) — e.g. the Farm-Out margin. */
  trailing?: (liveLines: ChargeLine[] | null) => ReactNode;
}

/** Job charges panel — opened under a Jobs list row. The base fare, extra
 *  locations and midnight surcharge are calculated from the Rates matrix; other
 *  charges (parking, ERP…) are added by hand. Saved with Save charges. */
export default function JobChargesPanel({ jobId, fare, chauffeur, chargesUrl, trailing }: JobChargesPanelProps) {
  // Keyed by job so opening another job starts from that job's saved lines.
  return <ChargeLinesEditor key={jobId} jobId={jobId} fare={fare} chauffeur={chauffeur} chargesUrl={chargesUrl ?? `/api/bookings/${jobId}/charges`} trailing={trailing} />;
}

function ChargesSection({ jobId, children }: { jobId: string; children: ReactNode }) {
  const headingId = `lj-charges-heading-${jobId}`;
  return (
    <section className="mt-2 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-cream)] p-3" aria-labelledby={headingId}>
      <h3 id={headingId} className="text-sm font-bold uppercase tracking-[var(--tracking-label)] text-ink">Job charges</h3>
      {children}
    </section>
  );
}

interface EditorProps {
  jobId: string; fare: JobFareFacts; chauffeur?: ChauffeurFareFacts; chargesUrl: string;
  trailing?: (liveLines: ChargeLine[] | null) => ReactNode;
}

function ChargeLinesEditor({ jobId, fare, chauffeur, chargesUrl, trailing }: EditorProps) {
  const needs = chargeRateNeeds(fare, chauffeur);
  // The rate tables load alongside the saved charges.
  const queries = useJobChargeRates(needs, { limousine: Boolean(fare), chauffeur: Boolean(chauffeur) });
  const charges = useQuery<ChargesResponse>({
    queryKey: ['limousine-job-charges', jobId],
    queryFn: () => fetchEnvelope<ChargesResponse>(chargesUrl, 'Unable to load charges'),
  });

  if (charges.data && !charges.isError) {
    return <ChargesForm jobId={jobId} fare={fare} chauffeur={chauffeur} chargesUrl={chargesUrl} trailing={trailing} saved={charges.data.data} queries={queries} needs={needs} />;
  }
  return (
    <>
      <ChargesSection jobId={jobId}>
        {charges.isError
          ? <p className="mt-4 text-sm text-[var(--status-danger-fg)]">{charges.error.message}</p>
          : <p className="mt-4 text-sm text-neutral-500">Loading charges...</p>}
      </ChargesSection>
      {trailing?.(null)}
    </>
  );
}

/** Save charges, then refresh what the save changes. */
function useSaveCharges(jobId: string, chargesUrl: string, hasCredit: boolean, onSaved: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: ReturnType<typeof chargesSaveBody>) => {
      await fetchEnvelope(chargesUrl, 'Unable to save charges', jsonInit('PUT', body));
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['limousine-job-charges', jobId] });
      // An open Maximo invoice panel shows these charges: it must not keep the old total.
      await queryClient.invalidateQueries({ queryKey: [MX_INVOICE_PREVIEW_KEY] });
      await queryClient.invalidateQueries({ queryKey: MX_INVOICES_QUERY_KEY });
      if (hasCredit) {
        // A refund changes the Master contract's credit balance.
        await queryClient.invalidateQueries({ queryKey: ['limousine-account-master-rates-effective'] });
        await queryClient.invalidateQueries({ queryKey: ['limousine-account-master-rate-period'] });
      }
      onSaved();
    },
  });
}

/** Editor state over the saved charges: drafts, cancellation, refund and the calculation. */
function useChargesEditor({ jobId, fare, chauffeur, chargesUrl, saved, queries, needs }: EditorProps & { saved: SavedCharges; queries: ChargeQueries; needs: ChargeRateNeeds }) {
  const [draft, setDraft] = useState<ChargeDraft[] | null>(null);
  const [message, setMessage] = useState('');
  // Job cancellation, as edited: undefined = as saved; null = not cancelled; 0/50/100 = % still charged.
  const [cancelDraft, setCancelDraft] = useState<CancellationPercent | null | undefined>(undefined);
  // A cancelled job's Limousine credit, as edited: undefined = as saved; true = refund it.
  const [refundDraft, setRefundDraft] = useState<boolean | undefined>(undefined);

  // The job's Limousine credit claim (null = none). Cancelled, it may be refunded.
  const credit = saved.credit ?? null;
  const cancel = cancellationState({ cancellation: saved.cancellation ?? null, credit }, cancelDraft, refundDraft);
  // The job priced from its rates (or why it can't be).
  const calc = billedCalculation(priceJobCharges(fare, chauffeur, queries, needs), cancel.creditWaivesFare, Boolean(chauffeur));
  const view = editorLines(draft, saved.lines, calc);
  const filled = filledLines(view.lines);
  const save = useSaveCharges(jobId, chargesUrl, Boolean(credit), () => {
    setDraft(null);
    setCancelDraft(undefined);
    setRefundDraft(undefined);
    setMessage('Charges saved.');
  });

  const edit = (next: ChargeDraft[]) => { setDraft(next); setMessage(''); };
  const rateSource = rateSourceText(fare, chauffeur, needs.malaysia);
  return {
    ...view, ...cancel, calc, filled, message, save, rateSource, hasCredit: Boolean(credit),
    hasDraft: draft !== null,
    dirty: draft !== null || view.showingCalculated || cancel.cancellationChanged || cancel.refundChanged,
    ready: filled.every(isChargeLineReady),
    edit,
    setCancellation: (next: CancellationPercent | null) => { setCancelDraft(next); setMessage(''); },
    setRefund: (next: boolean) => { setRefundDraft(next); setMessage(''); },
    recalculate: (calcLines: Parameters<typeof recalculatedLines>[0]) => {
      edit(recalculatedLines(calcLines, view.lines));
      setMessage(`Recalculated from the ${rateSource} — manual charges kept. Review, then Save charges.`);
    },
    discard: () => { setDraft(null); setCancelDraft(undefined); setMessage(''); save.reset(); },
    saveBody: chargesSaveBody(filled, cancel, Boolean(credit)),
  };
}

type ChargesEditor = ReturnType<typeof useChargesEditor>;

function ChargesFooter({ editor }: { editor: ChargesEditor }) {
  const { save } = editor;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-warm-border)] pt-3">
      <p role="status" className={`text-xs ${save.isError ? 'text-[var(--status-danger-fg)]' : 'text-[var(--status-success-fg)]'}`}>{save.isError ? save.error.message : editor.message || (editor.dirty ? 'Unsaved changes' : '')}</p>
      <div className="flex gap-2">
        {(editor.hasDraft || editor.cancellationChanged) && <Button type="button" variant="outline" onClick={editor.discard}>Discard changes</Button>}
        <Button type="submit" disabled={!editor.dirty || !editor.ready || save.isPending}>{save.isPending ? 'Saving...' : 'Save charges'}</Button>
      </div>
    </div>
  );
}

function ChargesForm({ saved, queries, needs, ...props }: EditorProps & { saved: SavedCharges; queries: ChargeQueries; needs: ChargeRateNeeds }) {
  const editor = useChargesEditor({ ...props, saved, queries, needs });
  const { calc, lines, cancellation } = editor;
  const patch = (key: string, p: Partial<ChargeLine>) => editor.edit(lines.map((l) => (l.key === key ? { ...l, ...p } : l)));
  return (
    <>
      <ChargesSection jobId={props.jobId}>
        {/* react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission; onSubmit keeps Enter-to-submit semantics */}
        <form className="mt-0.5 space-y-3" onSubmit={(e) => { e.preventDefault(); editor.save.mutate(editor.saveBody); }}>
          {cancellation !== null
            ? <p className="text-xs font-semibold text-[var(--status-danger-fg)]">Job Cancelled — {cancellation}% of the charges billed.</p>
            : <p className="text-xs text-neutral-500">What the ride is charged.</p>}
          <CancellationControls cancellation={cancellation} hasCredit={editor.hasCredit} refund={editor.refund} onCancellation={editor.setCancellation} onRefund={editor.setRefund} />
          {/* Every job — Limousine or Chauffeur, Existing or Completed — can Recalculate. */}
          {(props.fare || props.chauffeur) && (
            <CalculationBar calc={calc} stale={editor.stale} showingCalculated={editor.showingCalculated} rateSource={editor.rateSource}
              masterRatesError={queries.masterRates.isError} activeMaster={queries.masterRates.data?.data ?? null} peakEvent={Boolean(props.fare?.peakEvent)}
              onRecalculate={() => { if (calc?.ok) editor.recalculate(calc.lines); }} />
          )}
          <ChargeLineList lines={lines} onPatch={patch} onRemove={(key) => editor.edit(lines.filter((l) => l.key !== key))} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button type="button" variant="outline" size="sm" disabled={lines.length >= MAX_CHARGE_LINES} onClick={() => editor.edit([...lines, newDraft('OTHER')])}>+ Add charge</Button>
            <ChargeTotals filled={editor.filled} cancellation={cancellation} />
          </div>
          <ChargesFooter editor={editor} />
        </form>
      </ChargesSection>
      {props.trailing?.(plainLines(editor.filled))}
    </>
  );
}
