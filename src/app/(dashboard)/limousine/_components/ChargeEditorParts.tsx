'use client';

import { formatCharge } from '../_lib/formatCharge';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import Select from '@/components/ui/Select';
import {
  amountToCents, CANCELLATION_PERCENTS, cancellationCents, CHARGE_DESCRIPTION_MAX, totalCents,
  type CancellationPercent, type ChargeLine, type ChargeType,
} from '@/lib/limousineCharges';
import type { FareResult } from '@/lib/limousineRates';
import type { AccountMasterRatePeriod } from '@/lib/limousineAccountRates';
import { chargeTypeOptionsFor, type ChargeDraft } from '../_lib/chargeDrafts';
import { contractPeriodText } from '../_lib/contractText';
import ChoiceRadioGroup from './ChoiceRadioGroup';

const PERCENT_OPTIONS = CANCELLATION_PERCENTS.map((p) => ({ value: p, label: `${p}%` }));
const YES_NO = [{ value: true, label: 'Yes' }, { value: false, label: 'No' }];
const SEGMENTED = 'inline-flex h-8 rounded-md [&>button:first-child]:rounded-l-md [&>button:last-child]:rounded-r-md border border-[var(--color-warm-border)] bg-surface-raised';

/** Job cancellation: a switch, then the share of the charges still billed (and the credit refund). */
export function CancellationControls({ cancellation, hasCredit, refund, onCancellation, onRefund }: {
  cancellation: CancellationPercent | null; hasCredit: boolean; refund: boolean;
  onCancellation: (next: CancellationPercent | null) => void; onRefund: (next: boolean) => void;
}) {
  const cancelled = cancellation !== null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-3 py-2">
      <button type="button" role="switch" aria-checked={cancelled} aria-labelledby="lj-cancel-label"
        onClick={() => onCancellation(cancelled ? null : 100)}
        className="interactive dashboard-touch group/switch inline-flex w-11 shrink-0 items-center rounded-full disabled:cursor-not-allowed"
      >
        <span aria-hidden className={`inline-flex h-6 w-11 items-center rounded-full border transition-colors ${cancelled ? 'border-[var(--color-danger)] bg-[var(--color-danger)]' : 'border-[var(--color-warm-border)] bg-neutral-200'}`}>
          <span aria-hidden="true" className={`inline-block size-5 rounded-full bg-[var(--color-white)] shadow transition-transform ${cancelled ? 'translate-x-5' : 'translate-x-0.5'}`} />
        </span>
      </button>
      <span id="lj-cancel-label" className="text-sm font-semibold text-ink">Job cancellation</span>
      {cancelled && <ChoiceRadioGroup label="Cancellation charge" className={SEGMENTED} buttonPadding="px-3" options={PERCENT_OPTIONS} value={cancellation} onChange={onCancellation} />}
      {cancelled && <span className="text-xs text-neutral-500">of the charges below is billed</span>}
      {hasCredit && cancelled && (
        <div className="flex w-full flex-wrap items-center gap-3 border-t border-[var(--color-warm-border)] pt-2">
          <span id="lj-refund-credit-label" className="text-sm font-semibold text-ink">Refund Limousine credit</span>
          <ChoiceRadioGroup labelledBy="lj-refund-credit-label" className={SEGMENTED} buttonPadding="px-3" options={YES_NO} value={refund} onChange={onRefund} />
          <span className="text-xs text-neutral-500">
            {refund
              ? 'The credit goes back to the Master contract; the base fare is billed — Recalculate to add it.'
              : 'The credit counts as used; the base fare stays waived.'}
          </span>
        </div>
      )}
    </div>
  );
}

function CalculationStatus({ calc, stale, showingCalculated, rateSource }: {
  calc: FareResult | null; stale: boolean; showingCalculated: boolean; rateSource: string;
}) {
  if (calc === null) return <>Loading rates…</>;
  if (!calc.ok) return <span className="text-[var(--status-danger-fg)]">Can’t calculate: {calc.error}</span>;
  if (stale) return <span className="font-medium text-[var(--status-warning-fg)]">The saved charges don’t match the current calculation from the {rateSource} ({formatCharge(calc.totalCents)}). Recalculate to update them.</span>;
  return <>Calculated from the <span className="font-semibold text-ink">{rateSource}</span>: {formatCharge(calc.totalCents)}{showingCalculated ? ' — not saved yet.' : '.'}</>;
}

/** The calculation from the rates, which price list applies, and Recalculate. */
export function CalculationBar({ calc, stale, showingCalculated, rateSource, masterRatesError, activeMaster, peakEvent, onRecalculate }: {
  calc: FareResult | null; stale: boolean; showingCalculated: boolean; rateSource: string;
  masterRatesError: boolean; activeMaster: AccountMasterRatePeriod | null; peakEvent: boolean; onRecalculate: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-3 py-2">
      <div className="min-w-0 flex-1 space-y-0.5 text-xs text-neutral-600">
        <p><CalculationStatus calc={calc} stale={stale} showingCalculated={showingCalculated} rateSource={rateSource} /></p>
        {/* Which price list applies: the account's Master contract for the job date, or the general rates. */}
        {calc !== null && !masterRatesError && (
          <p data-testid="lj-master-contract-line">
            {activeMaster
              ? <>Master contract in use: <span className="font-semibold text-ink">{contractPeriodText(activeMaster.effectiveFrom, activeMaster.effectiveTo)}</span></>
              : <>No Master contract — {peakEvent ? 'Peak Event' : 'standard'} rates applied.</>}
          </p>
        )}
      </div>
      {calc?.ok && <Button type="button" variant={stale ? 'primary' : 'outline'} size="sm" onClick={onRecalculate} title="Replace the calculated lines (base fare, chauffeur hours, extra locations, midnight, additional items) with a fresh calculation; manual charges are kept">Recalculate</Button>}
    </div>
  );
}

function ChargeLineFields({ line, index, onlyLine, onPatch, onRemove }: {
  line: ChargeDraft; index: number; onlyLine: boolean; onPatch: (p: Partial<ChargeLine>) => void; onRemove: () => void;
}) {
  const badAmount = line.amount.trim() !== '' && amountToCents(line.amount) === null;
  const other = line.chargeType === 'OTHER';
  return (
    <fieldset className="grid min-w-0 gap-2 rounded-lg border border-[var(--color-warm-border)] bg-surface-raised p-3 sm:grid-cols-[12rem_minmax(0,1fr)_9rem_auto] sm:items-start">
      <legend className="sr-only">Charge {index + 1}</legend>
      <Select id={`${line.key}-type`} label="Charge" options={chargeTypeOptionsFor(line.chargeType)} value={line.chargeType} onChange={(e) => onPatch({ chargeType: e.target.value as ChargeType })} />
      {/* Multi-line: Enter adds a new line (it doesn't save); rows grow with the text. */}
      <Textarea id={`${line.key}-desc`} label="Description" required={other} maxLength={CHARGE_DESCRIPTION_MAX} rows={Math.max(1, line.description.split('\n').length)} value={line.description} onChange={(e) => onPatch({ description: e.target.value })} placeholder={other ? 'What is this charge for?' : 'Optional (e.g. 2 extra hours)'} />
      <Input id={`${line.key}-amount`} label={line.chargeType === 'DISCOUNT' ? 'Amount deducted (SGD)' : 'Amount (SGD)'} inputMode="decimal" autoComplete="off" value={line.amount} onChange={(e) => onPatch({ amount: e.target.value.replace(/[^\d.]/g, '') })} placeholder="0.00" error={badAmount ? 'e.g. 80 or 12.50' : undefined} />
      <div className="flex sm:pt-6">
        <Button type="button" variant="outline" size="sm" disabled={onlyLine} aria-label={`Remove charge ${index + 1}`} onClick={onRemove}>Remove</Button>
      </div>
    </fieldset>
  );
}

/** The charge lines being edited. */
export function ChargeLineList({ lines, onPatch, onRemove }: {
  lines: readonly ChargeDraft[]; onPatch: (key: string, p: Partial<ChargeLine>) => void; onRemove: (key: string) => void;
}) {
  return (
    <div className="space-y-2">
      {lines.map((line, i) => (
        <ChargeLineFields key={line.key} line={line} index={i} onlyLine={lines.length === 1} onPatch={(p) => onPatch(line.key, p)} onRemove={() => onRemove(line.key)} />
      ))}
    </div>
  );
}

/** Total — or, cancelled, the charges struck through and the share billed. */
export function ChargeTotals({ filled, cancellation }: { filled: readonly ChargeLine[]; cancellation: CancellationPercent | null }) {
  if (cancellation === null) {
    return <p className="text-sm text-neutral-600">Total <span className="ml-2 text-lg font-bold text-ink">{formatCharge(totalCents(filled))}</span></p>;
  }
  return (
    <div className="text-right text-sm text-neutral-600">
      <p>Charges <span className="ml-2 text-neutral-500 line-through">{formatCharge(totalCents(filled))}</span></p>
      <p>Job Cancelled ({cancellation}%) <span className="ml-2 text-lg font-bold text-ink">{formatCharge(cancellationCents(totalCents(filled), cancellation))}</span></p>
    </div>
  );
}
