'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import Select from '@/components/ui/Select';
import {
  amountToCents, CANCELLATION_PERCENTS, cancellationCents, type CancellationPercent,
  CHARGE_DESCRIPTION_MAX, CHARGE_TYPE_LABEL, CHARGE_TYPES, formatSgd, isChargeLineReady,
  lineCents, MAX_CHARGE_LINES, totalCents, type ChargeLine, type ChargeType,
} from '@/lib/limousineCharges';
import {
  CALCULATED_CHARGE_TYPES, centsToAmount,
  type FareInput, type FareLine, type FareResult, type MalaysiaRates, type RateSet, type RateValues,
  type AdditionalCharge, calculateChauffeurFare, type ChauffeurRates, ADDITIONAL_CHARGE_CODES, waiveBaseFare,
} from '@/lib/limousineRates';
import { mergeAccountMasterAdditionalCharges, mergeAccountMasterChauffeurRates, type AccountMasterRatePeriod } from '@/lib/limousineAccountRates';
import { priceLimousineFare } from '@/lib/limousinePricing';
import { noAdditionalItems } from '@/lib/limousineTrip';
import { ADDITIONAL_CHARGES_QUERY_KEY } from './AdditionalChargesTable';
import { GENERAL_RATES_QUERY_KEY } from './GeneralRatesPanel';

interface ChargeDraft extends ChargeLine { key: string }
interface ChargesResponse { success: boolean; data: { lines: ChargeLine[]; cancellation: CancellationPercent | null; credit?: { refunded: boolean } | null } }

const CHARGE_TYPE_OPTIONS = CHARGE_TYPES.map((t) => ({ value: t, label: CHARGE_TYPE_LABEL[t] }));
/** A hand-added line may only take a type the calculation doesn't own (Additional
 *  hours, Waiting time, Parking, ERP/Toll, Other) — so Recalculate, which replaces
 *  the calculated types, never overwrites a manual entry. A calculated type is
 *  offered only on a line that already has it. */
const chargeTypeOptionsFor = (current: ChargeType) =>
  CHARGE_TYPE_OPTIONS.filter((o) => !CALCULATED_CHARGE_TYPES.includes(o.value) || o.value === current);
const newDraft = (chargeType: ChargeType = 'BASE_FARE'): ChargeDraft => ({
  key: `charge-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, chargeType, description: '', amount: '',
});

/** What the fare calculation needs from the job (vehicle type + trip facts); null
 *  for a booking without a service type. */
export type JobFareFacts = (FareInput & { vehicleType: string; accountId?: string }) | null;

interface RatesResponse { data: { vehicleType: string; values: RateValues }[] }
interface MasterRatesResponse { success: boolean; data: AccountMasterRatePeriod | null }

/** Job charges panel — opened under an Existing jobs row. The base fare, extra 
 *  locations and midnight surcharge are calculated from the Rates matrix; other
 *  charges (parking, ERP…) are added by hand. Saved with Save charges. */
/** A chauffeur job's pricing facts: its start → end and the Entering Malaysia Yes/No. */
export interface ChauffeurFareFacts { input: FareInput; enteringMalaysia: boolean; accountId?: string }

interface JobChargesPanelProps {
  jobId: string;
  /** A Limousine job (priced from the vehicle matrices); null in chauffeur mode. */
  fare: JobFareFacts;
  /** A Chauffeur job — priced from Rates → Chauffeur instead. */
  chauffeur?: ChauffeurFareFacts;
  /** Where the charges load / save (default: the Limousine booking's). */
  chargesUrl?: string;
  /** The charge lines as currently edited (saved or not) — e.g. for the Farm-Out margin. */
  onLinesChange?: (lines: ChargeLine[]) => void;
}

export default function JobChargesPanel({ jobId, fare, chauffeur, chargesUrl, onLinesChange }: JobChargesPanelProps) {
  const headingId = `lj-charges-heading-${jobId}`;
  return (
    <section className="mt-2 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-cream)] p-3" aria-labelledby={headingId}>
      <h3 id={headingId} className="text-sm font-bold uppercase tracking-[var(--tracking-label)] text-[var(--color-charcoal)]">Job charges</h3>
      {/* Keyed by job so opening another job starts from that job's saved lines. */}
      <ChargeLinesEditor key={jobId} jobId={jobId} fare={fare} chauffeur={chauffeur} chargesUrl={chargesUrl ?? `/api/bookings/${jobId}/charges`} onLinesChange={onLinesChange} />
    </section>
  );
}

/** The saved base-fare / extra-location / midnight lines equal the calculation's
 *  (same types, same amounts, same order); hand-added lines are ignored. */
function matchesCalculation(saved: ChargeLine[], calculated: FareLine[]): boolean {
  const ownSaved = saved.filter((l) => CALCULATED_CHARGE_TYPES.includes(l.chargeType));
  return ownSaved.length === calculated.length
    && ownSaved.every((l, i) => l.chargeType === calculated[i].chargeType && lineCents(l) === calculated[i].cents);
}

const contractDate = (ymd: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`));
/** "1 Nov 2026 – 30 Nov 2026" (or "– Ongoing") — a Master contract is identified by its period. */
export const contractPeriodText = (from: string, to: string | null) => `${contractDate(from)} – ${to ? contractDate(to) : 'Ongoing'}`;

// A Discount line is calculated as negative cents but stored as a positive amount.
const toDrafts = (lines: FareLine[]): ChargeDraft[] =>
  lines.map((l) => ({ ...newDraft(l.chargeType), description: l.description, amount: centsToAmount(Math.abs(l.cents)) }));

function ChargeLinesEditor({ jobId, fare, chauffeur, chargesUrl, onLinesChange }: {
  jobId: string; fare: JobFareFacts; chauffeur?: ChauffeurFareFacts; chargesUrl: string; onLinesChange?: (lines: ChargeLine[]) => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<ChargeDraft[] | null>(null);
  const [message, setMessage] = useState('');
  // Job cancellation, as edited: undefined = as saved; null = not cancelled; 0/50/100 = % still charged.
  const [cancelDraft, setCancelDraft] = useState<CancellationPercent | null | undefined>(undefined);
  // A cancelled job's Limousine credit, as edited: undefined = as saved; true = refund it.
  const [refundDraft, setRefundDraft] = useState<boolean | undefined>(undefined);

  // A Peak Event Period job is priced from the Peak Event rates matrix.
  const rateSet: RateSet = fare?.peakEvent ? 'peak' : 'standard';
  const accountId = fare?.accountId ?? chauffeur?.accountId;
  const masterAccountId = accountId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(accountId)
    ? accountId
    : undefined;
  const serviceDate = fare?.pickupDate ?? chauffeur?.input.pickupDate;
  const hasMasterRateLookup = Boolean(masterAccountId && serviceDate);
  const masterRates = useQuery<MasterRatesResponse>({
    queryKey: ['limousine-account-master-rates-effective', masterAccountId, serviceDate],
    queryFn: async () => {
      const response = await fetch(`/api/limousine/accounts/${encodeURIComponent(masterAccountId!)}/master-rates?date=${encodeURIComponent(serviceDate!)}`);
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.error || 'Unable to load Master contract rates');
      return result;
    },
    enabled: hasMasterRateLookup,
  });
  const rates = useQuery<RatesResponse>({
    queryKey: ['limousine-rates', rateSet],
    queryFn: async () => {
      const res = await fetch(`/api/limousine/rates?set=${rateSet}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Unable to load rates');
      return json;
    },
    enabled: Boolean(fare),
  });

  // Malaysia Disposal: base fare from the General rates Malaysia table.
  const malaysia = Boolean(fare?.malaysiaDestination && fare.serviceType === 'DISPOSAL');
  const generalRates = useQuery<{ data: { malaysia: MalaysiaRates; chauffeur: ChauffeurRates } }>({
    queryKey: GENERAL_RATES_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch('/api/limousine/general-rates');
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Unable to load general rates');
      return json;
    },
    enabled: malaysia || Boolean(chauffeur) || Boolean(accountId),
  });
  // Chauffeur jobs: weekends + public holidays (Admin → Public Holidays) are their own band all day.
  const holidays = useQuery<{ data: { date: string }[] }>({
    queryKey: ['public-holidays'],
    queryFn: async () => {
      const res = await fetch('/api/public-holidays');
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Unable to load public holidays');
      return json;
    },
    enabled: Boolean(chauffeur),
  });
  // Additional items (child seats, outside city area) — priced from Additional charges.
  const items = fare?.items ?? noAdditionalItems;
  const hasItems = Boolean(items.boosterSeats || items.babySeats || items.outsideCity);
  const additional = useQuery<{ data: AdditionalCharge[] }>({
    queryKey: ADDITIONAL_CHARGES_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch('/api/limousine/additional-charges');
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Unable to load additional charges');
      return json;
    },
    enabled: hasItems || Boolean(chauffeur?.enteringMalaysia) || Boolean(accountId),
  });

  // The account's Master contract covering the job date, if any.
  const activeMaster = masterRates.data?.data ?? null;
  const peakTag = fare?.peakEvent ? ' Peak Event' : '';
  const rateSource = chauffeur ? 'chauffeur rates' : malaysia ? `${fare?.vehicleType ?? ''}${peakTag} and Malaysia Disposal rates` : `${fare?.vehicleType ?? ''}${peakTag} rates`;

  const charges = useQuery<ChargesResponse>({
    queryKey: ['limousine-job-charges', jobId],
    queryFn: async () => {
      const res = await fetch(chargesUrl);
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Unable to load charges');
      return json;
    },
  });
  // The job's Limousine credit claim (null = none). Cancelled, it may be refunded.
  const credit = charges.data?.data.credit ?? null;
  const savedCancellation = charges.data?.data.cancellation ?? null;
  const cancellation = cancelDraft === undefined ? savedCancellation : cancelDraft;
  const savedRefund = savedCancellation !== null && Boolean(credit?.refunded);
  const refund = cancellation !== null && (refundDraft ?? savedRefund);
  const creditWaivesFare = Boolean(credit) && !refund;

  // The job priced from its rates (or why it can't be). A Transfer that claimed a
  // Limousine credit has its base fare waived — unless the credit was refunded.
  const priced: FareResult | null = (() => {
    // A Chauffeur job: hourly bands from Rates → Chauffeur (+ Entering Malaysia).
    if (chauffeur) {
      if (masterRates.isError) return { ok: false, error: masterRates.error.message };
      if (generalRates.isError) return { ok: false, error: generalRates.error.message };
      if (holidays.isError) return { ok: false, error: holidays.error.message };
      if (chauffeur.enteringMalaysia && additional.isError) return { ok: false, error: additional.error.message };
      if (!generalRates.data || !holidays.data || (hasMasterRateLookup && !masterRates.data) || (chauffeur.enteringMalaysia && !additional.data)) return null;
      const master = masterRates.data?.data ?? null;
      const charges = mergeAccountMasterAdditionalCharges(additional.data?.data ?? [], master?.additionalCharges);
      const entering = charges.find((c) => c.code === ADDITIONAL_CHARGE_CODES.CHAUFFEUR_ENTERING_MALAYSIA);
      const chauffeurRates = mergeAccountMasterChauffeurRates(generalRates.data.data.chauffeur, master?.chauffeur);
      return calculateChauffeurFare(chauffeur.input, chauffeurRates, new Set(holidays.data.data.map((h) => h.date)), {
        enteringMalaysia: chauffeur.enteringMalaysia, enteringMalaysiaCents: entering ? amountToCents(entering.charge) : null,
      });
    }
    // A Limousine job: base fare, additional items, discount — see priceLimousineFare.
    if (!fare) return null;
    if (!fare.vehicleType.trim()) return { ok: false, error: 'No vehicle type on this job — set it in Edit Details → Job type.' };
    const failed = [masterRates, rates, ...(malaysia ? [generalRates] : []), ...(hasItems ? [additional] : [])].find((q) => q.isError);
    if (failed?.error) return { ok: false, error: failed.error.message };
    if (!rates.data || (hasMasterRateLookup && !masterRates.data) || (malaysia && !generalRates.data) || (hasItems && !additional.data)) return null;
    return priceLimousineFare(fare, {
      rates: rates.data.data, master: masterRates.data?.data ?? null,
      malaysia: generalRates.data?.data.malaysia, additional: additional.data?.data,
    });
  })();
  const calc: FareResult | null = priced && creditWaivesFare && !chauffeur ? waiveBaseFare(priced) : priced;

  // Until edited: the saved lines; with none saved yet, the calculated fare
  // (unsaved — Save charges stores it); failing that, one empty line.
  const saved = charges.data?.data.lines;
  const showingCalculated = !draft && !saved?.length && calc?.ok === true;
  const lines: ChargeDraft[] = draft
    ?? (saved?.length ? saved.map((l) => ({ ...newDraft(), ...l })) : calc?.ok ? toDrafts(calc.lines) : [newDraft()]);
  const cancellationChanged = cancelDraft !== undefined && cancelDraft !== savedCancellation;
  const refundChanged = Boolean(credit) && refund !== savedRefund;
  const dirty = draft !== null || showingCalculated || cancellationChanged || refundChanged;
  // Saved charges priced differently from today's calculation (job edited since,
  // or saved under an older rule, e.g. Disposal hours from times only).
  const stale = Boolean(!draft && saved?.length && calc?.ok && !matchesCalculation(saved, calc.lines));
  const edit = (next: ChargeDraft[]) => { setDraft(next); setMessage(''); };

  /** Re-price from the matrix: replaces the calculated lines, keeps hand-added ones. */
  function recalculate() {
    if (!calc?.ok) return;
    edit([...toDrafts(calc.lines), ...lines.filter((l) => !CALCULATED_CHARGE_TYPES.includes(l.chargeType) && (l.amount.trim() || l.description.trim()))]);
    setMessage(`Recalculated from the ${rateSource} — manual charges kept. Review, then Save charges.`);
  }
  const patch = (key: string, p: Partial<ChargeLine>) => edit(lines.map((l) => (l.key === key ? { ...l, ...p } : l)));

  // Blank lines (no amount, no description) are dropped on save.
  const filled = lines.filter((l) => l.amount.trim() || l.description.trim());
  const ready = filled.every(isChargeLineReady);

  // Report the lines as edited. Keyed by content (lines is rebuilt every render)
  // so the parent hears only real changes; nothing while the saved lines load.
  const reportKey = charges.data ? JSON.stringify(filled.map(({ chargeType, description, amount }) => ({ chargeType, description, amount }))) : null;
  useEffect(() => {
    if (reportKey !== null) onLinesChange?.(JSON.parse(reportKey) as ChargeLine[]);
  }, [onLinesChange, reportKey]);

  const save = useMutation({
    mutationFn: async () => {
      const res = await fetch(chargesUrl, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lines: filled.map(({ chargeType, description, amount }) => ({ chargeType, description: description.trim(), amount: amount.trim() })), cancellation, ...(credit && cancellation !== null ? { refundCredit: refund } : {}) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Unable to save charges');
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['limousine-job-charges', jobId] });
      if (credit) {
        // A refund changes the Master contract's credit balance.
        await queryClient.invalidateQueries({ queryKey: ['limousine-account-master-rates-effective'] });
        await queryClient.invalidateQueries({ queryKey: ['limousine-account-master-rate-period'] });
      }
      setDraft(null);
      setCancelDraft(undefined);
      setRefundDraft(undefined);
      setMessage('Charges saved.');
    },
  });

  if (charges.isLoading) return <p className="mt-4 text-sm text-neutral-500">Loading charges...</p>;
  if (charges.isError) return <p className="mt-4 text-sm text-[var(--color-danger)]">{charges.error.message}</p>;

  return (
    <form className="mt-0.5 space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      {cancellation !== null
        ? <p className="text-xs font-semibold text-[var(--color-danger)]">Job Cancelled — {cancellation}% of the charges billed.</p>
        : <p className="text-xs text-neutral-500">What the ride is charged.</p>}

      {/* Job cancellation: a switch, then the share of the charges still billed. */}
      <div className="flex flex-wrap items-center gap-3 rounded-md border border-[var(--color-warm-border)] bg-white px-3 py-2">
        <button type="button" role="switch" aria-checked={cancellation !== null} aria-labelledby="lj-cancel-label"
          onClick={() => { setCancelDraft(cancellation === null ? 100 : null); setMessage(''); }}
          className={`interactive relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${cancellation !== null ? 'border-[var(--color-danger)] bg-[var(--color-danger)]' : 'border-[var(--color-warm-border)] bg-neutral-200'}`}>
          <span aria-hidden="true" className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${cancellation !== null ? 'translate-x-5' : 'translate-x-0.5'}`} />
        </button>
        <span id="lj-cancel-label" className="text-sm font-semibold text-charcoal">Job cancellation</span>
        {cancellation !== null && (
          <div role="radiogroup" aria-label="Cancellation charge" className="inline-flex h-8 overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-white">
            {CANCELLATION_PERCENTS.map((p, i) => (
              <button key={p} type="button" role="radio" aria-checked={cancellation === p} onClick={() => { setCancelDraft(p); setMessage(''); }}
                className={`interactive inline-flex items-center px-3 text-sm font-semibold ${i > 0 ? 'border-l border-[var(--color-warm-border)]' : ''} ${cancellation === p ? 'bg-[var(--color-primary)] text-[var(--color-charcoal)]' : 'text-neutral-700 hover:bg-neutral-50'}`}>
                {p}%
              </button>
            ))}
          </div>
        )}
        {cancellation !== null && <span className="text-xs text-neutral-500">of the charges below is billed</span>}
        {credit && cancellation !== null && (
          <div className="flex w-full flex-wrap items-center gap-3 border-t border-[var(--color-warm-border)] pt-2">
            <span id="lj-refund-credit-label" className="text-sm font-semibold text-charcoal">Refund Limousine credit</span>
            <div role="radiogroup" aria-labelledby="lj-refund-credit-label" className="inline-flex h-8 overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-white">
              {[true, false].map((opt, i) => (
                <button key={String(opt)} type="button" role="radio" aria-checked={refund === opt} onClick={() => { setRefundDraft(opt); setMessage(''); }}
                  className={`interactive inline-flex items-center px-3 text-sm font-semibold ${i > 0 ? 'border-l border-[var(--color-warm-border)]' : ''} ${refund === opt ? 'bg-[var(--color-primary)] text-[var(--color-charcoal)]' : 'text-neutral-700 hover:bg-neutral-50'}`}>
                  {opt ? 'Yes' : 'No'}
                </button>
              ))}
            </div>
            <span className="text-xs text-neutral-500">
              {refund
                ? 'The credit goes back to the Master contract; the base fare is billed — Recalculate to add it.'
                : 'The credit counts as used; the base fare stays waived.'}
            </span>
          </div>
        )}
      </div>
      {/* Every job — Limousine or Chauffeur, Existing or Completed — can Recalculate. */}
      {(fare || chauffeur) && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-[var(--color-warm-border)] bg-white px-3 py-2">
          <div className="min-w-0 flex-1 space-y-0.5 text-xs text-neutral-600">
            <p>
              {calc === null ? 'Loading rates…'
                : calc.ok && stale ? <span className="font-medium text-[var(--color-warning)]">The saved charges don’t match the current calculation from the {rateSource} ({formatSgd(calc.totalCents)}). Recalculate to update them.</span>
                : calc.ok ? <>Calculated from the <span className="font-semibold text-charcoal">{rateSource}</span>: {formatSgd(calc.totalCents)}{showingCalculated ? ' — not saved yet.' : '.'}</>
                : <span className="text-[var(--color-danger)]">Can’t calculate: {calc.error}</span>}
            </p>
            {/* Which price list applies: the account's Master contract for the job date, or the general rates. */}
            {calc !== null && !masterRates.isError && (
              <p data-testid="lj-master-contract-line">
                {activeMaster
                  ? <>Master contract in use: <span className="font-semibold text-charcoal">{contractPeriodText(activeMaster.effectiveFrom, activeMaster.effectiveTo)}</span></>
                  : <>No Master contract — {fare?.peakEvent ? 'Peak Event' : 'standard'} rates applied.</>}
              </p>
            )}
          </div>
          {calc?.ok && <Button type="button" variant={stale ? 'primary' : 'outline'} size="sm" onClick={recalculate} title="Replace the calculated lines (base fare, chauffeur hours, extra locations, midnight, additional items) with a fresh calculation; manual charges are kept">Recalculate</Button>}
        </div>
      )}
      <div className="space-y-2">
        {lines.map((line, i) => {
          const badAmount = line.amount.trim() !== '' && amountToCents(line.amount) === null;
          return (
            <fieldset key={line.key} className="grid min-w-0 gap-2 rounded-lg border border-[var(--color-warm-border)] bg-white p-3 sm:grid-cols-[12rem_minmax(0,1fr)_9rem_auto] sm:items-start">
              <legend className="sr-only">Charge {i + 1}</legend>
              <Select id={`${line.key}-type`} label="Charge" options={chargeTypeOptionsFor(line.chargeType)} value={line.chargeType} onChange={(e) => patch(line.key, { chargeType: e.target.value as ChargeType })} />
              {/* Multi-line: Enter adds a new line (it doesn't save); rows grow with the text. */}
              <Textarea id={`${line.key}-desc`} label="Description" required={line.chargeType === 'OTHER'} maxLength={CHARGE_DESCRIPTION_MAX} rows={Math.max(1, line.description.split('\n').length)} value={line.description} onChange={(e) => patch(line.key, { description: e.target.value })} placeholder={line.chargeType === 'OTHER' ? 'What is this charge for?' : 'Optional (e.g. 2 extra hours)'} />
              <Input id={`${line.key}-amount`} label={line.chargeType === 'DISCOUNT' ? 'Amount deducted (S$)' : 'Amount (S$)'} inputMode="decimal" autoComplete="off" value={line.amount} onChange={(e) => patch(line.key, { amount: e.target.value.replace(/[^\d.]/g, '') })} placeholder="0.00" error={badAmount ? 'e.g. 80 or 12.50' : undefined} />
              <div className="flex sm:pt-6">
                <Button type="button" variant="outline" size="sm" disabled={lines.length === 1} aria-label={`Remove charge ${i + 1}`} onClick={() => edit(lines.filter((l) => l.key !== line.key))}>Remove</Button>
              </div>
            </fieldset>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="outline" size="sm" disabled={lines.length >= MAX_CHARGE_LINES} onClick={() => edit([...lines, newDraft('OTHER')])}>+ Add charge</Button>
        {cancellation !== null ? (
          <div className="text-right text-sm text-neutral-600">
            <p>Charges <span className="ml-2 text-neutral-500 line-through">{formatSgd(totalCents(filled))}</span></p>
            <p>Job Cancelled ({cancellation}%) <span className="ml-2 text-lg font-bold text-charcoal">{formatSgd(cancellationCents(totalCents(filled), cancellation))}</span></p>
          </div>
        ) : (
          <p className="text-sm text-neutral-600">Total <span className="ml-2 text-lg font-bold text-charcoal">{formatSgd(totalCents(filled))}</span></p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-warm-border)] pt-3">
        <p role="status" className={`text-xs ${save.isError ? 'text-red-600' : 'text-emerald-700'}`}>{save.isError ? save.error.message : message || (dirty ? 'Unsaved changes' : '')}</p>
        <div className="flex gap-2">
          {(draft || cancellationChanged) && <Button type="button" variant="outline" onClick={() => { setDraft(null); setCancelDraft(undefined); setMessage(''); save.reset(); }}>Discard changes</Button>}
          <Button type="submit" disabled={!dirty || !ready || save.isPending}>{save.isPending ? 'Saving...' : 'Save charges'}</Button>
        </div>
      </div>
    </form>
  );
}
